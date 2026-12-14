using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using UnityEngine;
using Newtonsoft.Json;
using Oxide.Core.Plugins;

namespace Carbon.Plugins;

[Info("FiveHeadsFeedbackMode", "5HeadNN", "1.3.0")]
[Description("Read-only server console lookup of a connected player's CoreLobby mode.")]
public class FiveHeadsFeedbackMode : CarbonPlugin
{
    [PluginReference] private Plugin CoreLobby;

    private void OnServerInitialized()
    {
        timer.Every(5f, SampleConnectedPlayers);
        Puts("Feedback mode lookup ready. Console command: fiveheads.feedbackmode <SteamID64>");
    }

    // Only observe suspicious deaths; never change player state or call Kill().
    private readonly Dictionary<ulong, long> lastTerrainEvent = new();
    private readonly Dictionary<ulong, string> lastKnownMode = new();
    private readonly Dictionary<ulong, List<GameEvent>> history = new();
    // Bounded in-memory samples: 120 per connected player, 5-second cadence.
    private readonly Dictionary<ulong, List<Sample>> samples = new();
    private readonly Dictionary<ulong, Dictionary<string, long>> activeFlags = new();
    private readonly Dictionary<ulong, long> lastAnomaly = new();
    private long lastAnomalyGlobal;
    private class Sample
    {
        public long at;
        public int? ping_ms;
        public double? fps;
        public bool? alive, sleeping, spectating;
        public float? health;
        public int? cell_x, cell_z;
    }
    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private int? ReadPing(BasePlayer player)
    {
        try { var c = player?.net?.connection; return c == null ? (int?)null : Network.Net.sv.GetAveragePing(c); }
        catch { return null; }
    }
    private bool? ReadBool(BasePlayer player, string method)
    {
        try { return player.GetType().GetMethod(method, Type.EmptyTypes)?.Invoke(player, null) is bool b ? b : (bool?)null; }
        catch { return null; }
    }
    private double? ReadFps()
    {
        var dt = UnityEngine.Time.smoothDeltaTime;
        return dt > 0 && !float.IsInfinity(dt) ? Math.Round(1.0 / dt, 1) : (double?)null;
    }
    private Sample Capture(BasePlayer player, long at, double? fps)
    {
        var dead = ReadBool(player, "IsDead");
        var sample = new Sample { at = at, ping_ms = ReadPing(player), fps = fps,
            alive = dead.HasValue ? !dead.Value : (bool?)null,
            sleeping = ReadBool(player, "IsSleeping"), spectating = ReadBool(player, "IsSpectating") };
        try {
            var pos = player.transform.position;
            if (!float.IsNaN(pos.x) && !float.IsInfinity(pos.x) && !float.IsNaN(pos.z) && !float.IsInfinity(pos.z)) {
                sample.cell_x = (int)Math.Floor(pos.x / 25.0) * 25;
                sample.cell_z = (int)Math.Floor(pos.z / 25.0) * 25;
            }
            if (!float.IsNaN(player.health) && !float.IsInfinity(player.health)) sample.health = player.health;
        } catch { }
        return sample;
    }
    private void SampleConnectedPlayers()
    {
        var now = Now();
        var fps = ReadFps();
        var connected = new HashSet<ulong>();
        foreach (var player in BasePlayer.activePlayerList)
        {
            if (player == null || !player.IsConnected) continue;
            try {
                var id = (ulong)player.userID;
                connected.Add(id);
                if (!samples.TryGetValue(id, out var list)) samples[id] = list = new List<Sample>();
                var sample = Capture(player, now, fps);
                list.RemoveAll(x => now - x.at > 600000);
                list.Add(sample);
                if (list.Count > 120) list.RemoveRange(0, list.Count - 120);
                CheckAnomaly(id, now, list);
            } catch { }
        }
        foreach (var id in samples.Keys.Where(id => !connected.Contains(id)).ToArray()) {
            samples.Remove(id); activeFlags.Remove(id); lastAnomaly.Remove(id); history.Remove(id);
        }
    }
    private object Stats(IEnumerable<double> values)
    {
        var v = values.ToArray();
        return v.Length == 0 ? null : new { count = v.Length, min = Math.Round(v.Min(), 1), max = Math.Round(v.Max(), 1), avg = Math.Round(v.Average(), 1) };
    }
    private void CheckAnomaly(ulong id, long now, List<Sample> list)
    {
        if (now - lastAnomalyGlobal < 60000 || (lastAnomaly.TryGetValue(id, out long last) && now - last < 300000)) return;
        string kind = null;
        if (activeFlags.TryGetValue(id, out var flags) && flags.TryGetValue("movement_lock", out long start) && now - start > 30000)
            kind = "prolonged_movement_lock";
        else if (history.TryGetValue(id, out var events) && events.Count(e => e.kind == "respawn" && now - e.at <= 30000) >= 4)
            kind = "rapid_respawns";
        else if (list.Count >= 3 && list.Skip(list.Count - 3).All(x => x.ping_ms.HasValue && x.ping_ms.Value >= 250))
            kind = "sustained_high_ping";
        if (kind == null) return;
        lastAnomaly[id] = lastAnomalyGlobal = now;
        // Advisory only: legitimate round rules or normal play can cause these signals.
        Puts("[5HEADS_DIAGNOSTIC] " + JsonConvert.SerializeObject(new { kind, at = now }));
    }
    // Optional trusted server-plugin integration. No commands or player state changes.
    private void OnFiveHeadsFeedbackSignal(ulong id, string kind)
    {
        if (kind == null || !new[] { "movement_lock_on", "movement_lock_off", "spawn_protection_on", "spawn_protection_off", "teleport", "teleport_failed", "round_start", "round_end", "weapon_issued", "weapon_missing", "plugin_error", "mode_transition_failed" }.Contains(kind)) return;
        if (!samples.ContainsKey(id) && !BasePlayer.activePlayerList.Any(p => p != null && p.IsConnected && (ulong)p.userID == id)) return;
        if (kind.StartsWith("movement_lock_") || kind.StartsWith("spawn_protection_")) {
            if (!activeFlags.TryGetValue(id, out var flags)) activeFlags[id] = flags = new Dictionary<string, long>();
            var key = kind.StartsWith("movement_lock_") ? "movement_lock" : "spawn_protection";
            if (kind.EndsWith("_on")) { if (!flags.ContainsKey(key)) flags[key] = Now(); }
            else flags.Remove(key);
        }
        Record(id, kind);
    }
    private object Diagnostics(ulong id, long now, BasePlayer player)
    {
        var list = samples.TryGetValue(id, out var values) ? values.Where(x => now - x.at <= 600000).ToArray() : Array.Empty<Sample>();
        var recent = list.Where(x => now - x.at <= 300000).ToArray();
        var peerPings = samples.Where(p => p.Key != id && p.Value.Count > 0)
            .Select(p => p.Value[p.Value.Count-1]).Where(x => now - x.at <= 15000 && x.ping_ms.HasValue).Select(x => (double)x.ping_ms.Value);
        var current = player == null ? null : Capture(player, now, ReadFps());
        var flags = activeFlags.TryGetValue(id, out var f) ? f : null;
        var lastRespawn = history.TryGetValue(id, out var h) ? h.LastOrDefault(e => e.kind == "respawn") : null;
        // Packet loss and true network jitter are not available from the verified ping API.
        return new {
            ping_5m = Stats(recent.Where(x => x.ping_ms.HasValue).Select(x => (double)x.ping_ms.Value)),
            ping_10m = Stats(list.Where(x => x.ping_ms.HasValue).Select(x => (double)x.ping_ms.Value)),
            peer_ping = Stats(peerPings), fps_5m = Stats(recent.Where(x => x.fps.HasValue).Select(x => x.fps.Value)),
            state = current, active_flags = flags, last_respawn_at = lastRespawn?.at,
            replay = list.Where(x => now - x.at <= 60000).Reverse().Take(12).Reverse().ToArray()
        };
    }
    private class GameEvent
    {
        public string kind;
        public long at;
        public int? ping_ms;
    }
    private void Record(ulong id, string kind, BasePlayer player = null)
    {
        if (!history.TryGetValue(id, out var list)) history[id] = list = new List<GameEvent>();
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        list.RemoveAll(e => now - e.at > 600000);
        list.Add(new GameEvent { kind = kind, at = now, ping_ms = player != null ? ReadPing(player) : samples.TryGetValue(id, out var observed) && observed.Count > 0 && now - observed[observed.Count-1].at <= 10000 ? observed[observed.Count-1].ping_ms : null });
        if (list.Count > 40) list.RemoveAt(0);
    }
    private string CurrentPlayerMode(ulong id)
    {
        try
        {
            var core = CoreLobby ?? plugins.Find("CoreLobby");
            if (core == null) return null;
            var flags = BindingFlags.Public | BindingFlags.Instance;
            var method = core.GetType().GetMethod("GetPlayerGamemode", flags, null, new[] { typeof(ulong) }, null);
            var direct = method != null ? method.Invoke(core, new object[] { id }) as string : core.Call("GetPlayerGamemode", id) as string;
            if (!string.IsNullOrWhiteSpace(direct)) return direct;
            var allMethod = core.GetType().GetMethod("GetAllGamemodePlayers", flags, null, Type.EmptyTypes, null);
            var modes = (allMethod != null ? allMethod.Invoke(core, null) : core.Call("GetAllGamemodePlayers")) as IDictionary<ulong,string>;
            if (modes != null && modes.TryGetValue(id, out string tracked) && !string.IsNullOrWhiteSpace(tracked)) return tracked;
        }
        catch { }
        return null;
    }
    private void OnPlayerDeath(BasePlayer player, HitInfo info)
    {
        if (player == null) return;
        ulong id = (ulong)player.userID;
        Record(id, "death", player);
        try
        {
            var position = player.transform.position;
            if (float.IsNaN(position.x) || float.IsInfinity(position.x) || float.IsNaN(position.y) || float.IsInfinity(position.y) || float.IsNaN(position.z) || float.IsInfinity(position.z)) return;
            var heightMap = TerrainMeta.HeightMap;
            if (heightMap == null) return;
            float terrainHeight = heightMap.GetHeight(position);
            if (float.IsNaN(terrainHeight) || float.IsInfinity(terrainHeight) || terrainHeight - position.y < 15f) return;
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (lastTerrainEvent.TryGetValue(id, out long prior) && now-prior < 5000) return;
            lastTerrainEvent[id] = now;
            string mode = CurrentPlayerMode(id);
            if (!string.IsNullOrWhiteSpace(mode)) lastKnownMode[id] = mode;
            else lastKnownMode.TryGetValue(id, out mode);
            string map = !string.IsNullOrWhiteSpace(mode) ? ReadSingleArenaName(mode) : null;
            Puts("[5HEADS_TERRAIN] " + JsonConvert.SerializeObject(new {
                event_type = "terrain_death", steam_id = id.ToString(),
                player = player.displayName, mode = mode,
                mode_verified = !string.IsNullOrWhiteSpace(mode),
                map = map, x = Math.Round(position.x,2), y = Math.Round(position.y,2),
                z = Math.Round(position.z,2), terrain_y = Math.Round(terrainHeight,2),
                at = now
            }));
        }
        catch (Exception e) { PrintWarning("Terrain event capture failed: " + e.GetType().Name); }
    }
    private void OnPlayerRespawned(BasePlayer player) { if (player != null) Record((ulong)player.userID, "respawn", player); }
    private void OnCoreLobbyGamemodeStateChanged(ulong id, bool inGamemode)
    {
        Record(id, inGamemode ? "mode_join" : "mode_leave");
        if (inGamemode) {
            var mode = CurrentPlayerMode(id);
            if (!string.IsNullOrWhiteSpace(mode)) lastKnownMode[id] = mode;
        } else lastKnownMode.Remove(id);
    }
    private void OnPlayerDisconnected(BasePlayer player, string reason)
    {
        if (player == null) return;
        var id = (ulong)player.userID;
        history.Remove(id);
        samples.Remove(id); activeFlags.Remove(id); lastAnomaly.Remove(id);
        lastKnownMode.Remove(id);
        lastTerrainEvent.Remove(id);
    }
    private string ReadSingleArenaName(string mode)
    {
        // CoreLobby 2.3.85 confirms these two modes use a single Arena config.
        if (mode != "AKFFA" && mode != "PrimitiveFFA") return null;
        try
        {
            var plugin = plugins.Find(mode);
            var config = plugin?.GetType().GetField("_config", BindingFlags.Instance | BindingFlags.NonPublic)?.GetValue(plugin);
            var arena = config?.GetType().GetField("Arena")?.GetValue(config);
            return arena?.GetType().GetField("Name")?.GetValue(arena) as string;
        }
        catch { return null; }
    }

    [ConsoleCommand("fiveheads.feedbackmode")]
    private void FeedbackMode(ConsoleSystem.Arg arg)
    {
        if (arg == null) return;
        if (arg.Connection != null) return;
        if (arg.Args == null || arg.Args.Length != 1 || !ulong.TryParse(arg.Args[0], out ulong id))
        {
            arg.ReplyWith("Usage: fiveheads.feedbackmode <SteamID64>");
            return;
        }
        string mode = null;
        string status = "unknown";
        int? online = null, modePlayers = null, ping = null;
        double? fps = null;
        string map = null;
        int? cellX = null, cellZ = null;
        BasePlayer player = null;
        try
        {
            player = BasePlayer.activePlayerList.FirstOrDefault(p => p != null && p.IsConnected && (ulong)p.userID == id);
            var core = CoreLobby ?? plugins.Find("CoreLobby");
            if (core == null) status = "corelobby_not_loaded";
            else if (player == null) status = "player_not_online";
            else
            {
                // CoreLobby 2.3.85 exposes public methods, not registered hooks.
                var flags = BindingFlags.Public | BindingFlags.Instance;
                var getMode = core.GetType().GetMethod("GetPlayerGamemode", flags, null, new[] { typeof(ulong) }, null);
                var getAll = core.GetType().GetMethod("GetAllGamemodePlayers", flags, null, Type.EmptyTypes, null);
                var direct = getMode != null ? getMode.Invoke(core, new object[] { id }) as string : core.Call("GetPlayerGamemode", id) as string;
                if (!string.IsNullOrWhiteSpace(direct))
                {
                    mode = direct;
                    status = getMode != null ? "reflection_direct" : "hook_direct";
                }
                else
                {
                    var all = (getAll != null ? getAll.Invoke(core, null) : core.Call("GetAllGamemodePlayers")) as IDictionary<ulong, string>;
                    if (all == null) status = "mode_api_unavailable";
                    else if (all.TryGetValue(id, out string tracked))
                    {
                        if (!string.IsNullOrWhiteSpace(tracked)) { mode = tracked; status = "tracked"; }
                        else status = "empty_mode";
                    }
                    else
                    {
                        var inMode = core.GetType().GetMethod("IsPlayerInGamemode", flags, null, new[] { typeof(ulong) }, null);
                        if (inMode != null && inMode.Invoke(core, new object[] { id }) is bool active && !active)
                        { mode = "Lobby"; status = "not_in_tracked_mode"; }
                        else status = "mode_not_tracked";
                    }
                }
            }
            if (player != null)
            {
                online = BasePlayer.activePlayerList.Count(p => p != null && p.IsConnected);
                if (!string.IsNullOrWhiteSpace(mode) && core != null)
                {
                    try
                    {
                        var count = core.GetType().GetMethod("GetGamemodePlayerCount", new[] { typeof(string) });
                        if (count?.Invoke(core, new object[] { mode }) is int n) modePlayers = n;
                    }
                    catch { }
                    map = ReadSingleArenaName(mode);
                }
                try
                {
                    var connection = player.net?.connection;
                    if (connection != null) ping = Network.Net.sv.GetAveragePing(connection);
                }
                catch { }
                try
                {
                    if (UnityEngine.Time.smoothDeltaTime > 0) fps = Math.Round(1.0 / UnityEngine.Time.smoothDeltaTime, 1);
                    var pos = player.transform.position;
                    cellX = (int)Math.Floor(pos.x / 25.0) * 25;
                    cellZ = (int)Math.Floor(pos.z / 25.0) * 25;
                }
                catch { }
            }
        }
        catch (Exception ex) { status = "lookup_error:" + ex.GetType().Name; mode = null; }
        long observed = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var events = history.TryGetValue(id, out var list) ? list.Where(e => observed - e.at <= 600000).ToArray() : Array.Empty<GameEvent>();
        var result = JsonConvert.SerializeObject(new { steam_id = id.ToString(), mode, status, observed_at = observed, map, online, mode_players = modePlayers, ping_ms = ping, estimated_fps = fps, cell_x = cellX, cell_z = cellZ, events, diagnostics = Diagnostics(id, observed, player), telemetry_version = "1.3.0" });
        arg.ReplyWith(result);
    }
}
