using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Oxide.Core;
using Oxide.Core.Libraries;
using Oxide.Core.Plugins;
using UnityEngine;

namespace Oxide.Plugins
{
    [Info("FiveHeadsSecurityBridge", "5Heads", "1.1.0")]
    [Description("Monitoring-only native anti-hack upload and separately authorised Prison management")]
    public class FiveHeadsSecurityBridge : RustPlugin
    {
        [PluginReference] private Plugin Prison;
        private class Settings
        {
            public string BaseUrl = "https://5ha-security-web-staging.up.railway.app";
            public string AntiCheatToken = "";
            public string PrisonToken = "";
            public bool EnableMonitoring = true;
            public bool AllowManualPrisonActions = false;
        }
        private class Detection
        {
            public string eventId, steamId, signal, scope;
            public long occurredAt;
            public Dictionary<string,string> detail;
        }
        private class ActionResult { public string id, status; }
        private Settings settings;
        private List<Detection> queue = new List<Detection>();
        private Dictionary<string,long> lastSignal = new Dictionary<string,long>();
        private const int MaxQueue = 2000;
        private bool ingestBusy, syncBusy, dirty;
        private long nextIngest, nextSync;
        private int ingestFailures, syncFailures;
        private ActionResult pendingResult;
        private string root;
        private bool active;
        private HashSet<string> knownJailed = new HashSet<string>();

        protected override void LoadDefaultConfig() => Config.WriteObject(new Settings(), true);
        private void Init()
        {
            try {
                settings = Config.ReadObject<Settings>();
                if (settings == null) throw new Exception();
                Config.WriteObject(settings, true);
                Uri u;
                if (!Uri.TryCreate(settings.BaseUrl, UriKind.Absolute, out u) || u.Scheme != "https" ||
                    !string.IsNullOrEmpty(u.UserInfo) || u.AbsolutePath != "/" || u.Query != "" || u.Fragment != "" ||
                    !(u.Host == "5ha-security-web-staging.up.railway.app" || u.Host == "5ha.io"))
                    throw new Exception();
                root = u.GetLeftPart(UriPartial.Authority);
                queue = Interface.Oxide.DataFileSystem.ReadObject<List<Detection>>(Name + "_queue") ?? new List<Detection>();
                pendingResult = Interface.Oxide.DataFileSystem.ReadObject<ActionResult>(Name + "_result");
                if (pendingResult != null && !Guid.TryParse(pendingResult.id, out Guid savedId)) pendingResult = null;
                if (queue.Count > MaxQueue) queue = queue.Skip(queue.Count - MaxQueue).ToList();
                active = true;
            } catch { PrintError("Invalid security bridge config or data; bridge disabled. No moderation actions performed."); }
        }
        private void OnServerInitialized()
        {
            if (active) { timer.Every(5f, Tick); Tick(); }
        }
        private void Unload() { if (active) SaveQueue(); }
        private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private static string Limit(string value, int max)
        {
            value = value ?? "";
            return value.Length > max ? value.Substring(0,max) : value;
        }
        private static bool Token(string s) => !string.IsNullOrWhiteSpace(s) && s.Length >= 32 && s.Length <= 500 && !s.Any(char.IsControl);
        private bool PrisonTokenReady() => Token(settings.PrisonToken) && settings.PrisonToken != settings.AntiCheatToken;
        private Dictionary<string,string> Headers(string token) => new Dictionary<string,string> {
            ["Authorization"] = "Bearer " + token, ["Content-Type"] = "application/json"
        };
        private bool SaveQueue()
        {
            if (!dirty) return true;
            try { Interface.Oxide.DataFileSystem.WriteObject(Name + "_queue", queue); dirty = false; return true; }
            catch { PrintError("Could not persist monitoring queue; uploads paused."); return false; }
        }
        // Observe Rust's own native violations. Returning void never suppresses a native check.
        // This method never issues a ban, kick, jail, console command or plugin punishment call.
        private void OnPlayerViolation(BasePlayer player, AntiHackType type, float amount, GameObject gameObject)
        {
            if (!active || !settings.EnableMonitoring || player == null || !player.IsConnected || !Token(settings.AntiCheatToken)) return;
            if (knownJailed.Contains(player.UserIDString) || (Prison != null && object.Equals(Prison.Call("ApiWebsitePrisonIsJailed", player.userID), true))) return;
            string signal;
            switch(type.ToString().ToLowerInvariant())
            {
                case "flyhack": case "fly": signal="fly"; break;
                case "speedhack": case "speed": signal="speed"; break;
                case "noclip": signal="noclip"; break;
                case "eye": case "eyehack": signal="eye"; break;
                case "insideterrain": signal="inside_terrain"; break;
                case "insidegeometry": signal="inside_geometry"; break;
                case "projectile": case "projectilehack": case "projectilevalidation": signal="projectile_validation"; break;
                default: return;
            }
            long now=Now();
            string key=player.UserIDString + ":" + signal;
            if (lastSignal.TryGetValue(key,out long last) && now-last<10000) return;
            if (lastSignal.Count>=4096) {
                foreach (var stale in lastSignal.Where(x=>now-x.Value>60000).Select(x=>x.Key).ToList()) lastSignal.Remove(stale);
                if (lastSignal.Count>=4096 && !lastSignal.ContainsKey(key)) return;
            }
            if (queue.Count >= MaxQueue) return; // bounded memory; preserve unacknowledged events
            lastSignal[key]=now;
            queue.Add(new Detection {
                eventId="native_"+Guid.NewGuid().ToString("N"), steamId=player.UserIDString, signal=signal,
                scope="native", occurredAt=now,
                detail=new Dictionary<string,string> {["name"]=Limit(player.displayName,80),["reason"]="Rust native validation: "+type+"; review only"}
            });
            dirty=true;
        }
        private void Tick()
        {
            if (!active) return;
            long now=Now();
            if (queue.RemoveAll(x=>x==null || x.occurredAt<now-29L*86400000L)>0) dirty=true;
            if (dirty && !SaveQueue()) return;
            if (settings.EnableMonitoring && Token(settings.AntiCheatToken) && queue.Count>0 && !ingestBusy && now>=nextIngest) Ingest();
            if (PrisonTokenReady() && Prison!=null && !syncBusy && now>=nextSync) Sync();
        }
        private void Ingest()
        {
            var batch=new List<Detection>();
            foreach(var item in queue.Take(20)) {
                batch.Add(item);
                if(Encoding.UTF8.GetByteCount(JsonConvert.SerializeObject(batch))>15000) {batch.RemoveAt(batch.Count-1);break;}
            }
            if(batch.Count==0) return;
            ingestBusy=true;
            webrequest.Enqueue(root+"/api/anticheat/ingest",JsonConvert.SerializeObject(batch),(code,response)=>{
                ingestBusy=false;
                if(!active)return;
                if(code==200) {
                    var ids=new HashSet<string>(batch.Select(x=>x.eventId));
                    queue.RemoveAll(x=>ids.Contains(x.eventId));dirty=true;SaveQueue();ingestFailures=0;
                }else {ingestFailures=Math.Min(7,ingestFailures+1); nextIngest=Now()+Math.Min(300000,5000*(1L<<ingestFailures)); PrintWarning("Monitoring upload failed (HTTP "+code+"); will retry.");}
            },this,RequestMethod.POST,Headers(settings.AntiCheatToken),15f);
        }
        // Read-only compatibility path for the saved data layout in Prison 3.4.6.
        // Never upload positions, stored inventories, or names of non-prisoners.
        // Unknown/missing data layout must fail closed, not show a false empty roster.
        private JObject ReadPrisonFile(string name, bool required = false)
        {
            if (!Interface.Oxide.DataFileSystem.ExistsDatafile(name))
            {
                if (required) throw new Exception("Required prison file missing");
                return new JObject();
            }
            return Interface.Oxide.DataFileSystem.ReadObject<JObject>(name) ?? throw new Exception("Invalid prison data");
        }
        private JArray ReadLegacySnapshot()
        {
            var jailed=ReadPrisonFile("PrisonData",true);
            var pending=ReadPrisonFile("PrisonPending");
            var names=ReadPrisonFile("PrisonNames");
            var reasons=ReadPrisonFile("PrisonReasons");
            var times=ReadPrisonFile("PrisonJailTimes");
            var durations=ReadPrisonFile("PrisonSentences");
            var pendingDurations=ReadPrisonFile("PrisonPendingDurations");
            var rows=new JArray();
            foreach(string id in jailed.Properties().Select(x=>x.Name).Concat(pending.Properties().Select(x=>x.Name)).Distinct())
            {
                if (!System.Text.RegularExpressions.Regex.IsMatch(id,@"^7656119\d{10}$")) throw new Exception("Unknown prison ID format");
                bool isJailed=jailed[id]!=null;
                rows.Add(JObject.FromObject(new {steamId=id,name=Limit((string)names[id]??id,80),
                    reason=Limit((string)(isJailed?reasons[id]:pending[id]),250),state=isJailed?"jailed":"pending",
                    startedAt=isJailed?checked((long?)times[id]*1000L??0L):0L,
                    durationSeconds=Math.Max(0L,(long?)(isJailed?durations[id]:pendingDurations[id])??0L)}));
            }
            return rows;
        }
        // All connected players, plus exact in-game Prison permissions for staff.
        // No group names, unrelated permission grants, IP addresses or private notes are uploaded.
        private JArray StaffPermissions()
        {
            var candidates=new HashSet<string>();
            foreach(string grant in permission.GetPermissionUsers("prison.use").Concat(permission.GetPermissionUsers("prison.unjail")))
            {
                var m=System.Text.RegularExpressions.Regex.Match(grant??"",@"^7656119\d{10}(?=\s|$)");
                if(m.Success)candidates.Add(m.Value);
            }
            foreach(string group in permission.GetGroups())
            {
                if(!permission.GroupHasPermission(group,"prison.use")&&!permission.GroupHasPermission(group,"prison.unjail"))continue;
                foreach(string member in permission.GetUsersInGroup(group))
                {
                    var m=System.Text.RegularExpressions.Regex.Match(member??"",@"^7656119\d{10}(?=\s|$)");
                    if(m.Success)candidates.Add(m.Value);
                }
            }
            var rows=new JArray();
            foreach(string id in candidates)
            {
                bool jail=permission.UserHasPermission(id,"prison.use"), release=permission.UserHasPermission(id,"prison.unjail");
                if(jail||release)rows.Add(JObject.FromObject(new {steamId=id,jail=jail,release=release}));
            }
            if(rows.Count>500)throw new Exception("Staff permission list exceeds safe limit");
            return rows;
        }
        private void Sync()
        {
            var snapshot=Prison.Call("ApiWebsitePrisonSnapshot") as string;
            bool adapterAvailable=!string.IsNullOrEmpty(snapshot);
            JArray players;
            try {
                players=adapterAvailable?JArray.Parse(snapshot):ReadLegacySnapshot();
                knownJailed=new HashSet<string>(players.Where(x=>(string)x["state"]=="jailed").Select(x=>(string)x["steamId"]));
            } catch {knownJailed.Clear();nextSync=Now()+60000;PrintWarning("Prison data layout unavailable; read-only snapshot paused.");return;}
            if(players.Count>500) {nextSync=Now()+60000;PrintWarning("Prison snapshot exceeds bridge limit; not uploading incomplete state.");return;}
            JArray roster,staff;
            try {
                roster=new JArray(BasePlayer.activePlayerList.Where(p=>p!=null&&p.IsConnected).Select(p=>JObject.FromObject(new {steamId=p.UserIDString,name=Limit(p.displayName,80)})));
                if(roster.Count>1500)throw new Exception("Roster limit");
                staff=StaffPermissions();
            } catch {nextSync=Now()+60000;PrintWarning("Roster or staff permissions unavailable; snapshot paused.");return;}
            string body=JsonConvert.SerializeObject(new {players=players,actions=adapterAvailable&&settings.AllowManualPrisonActions,result=pendingResult,roster=roster,staff=staff});
            if(Encoding.UTF8.GetByteCount(body)>240000) {nextSync=Now()+60000;return;}
            syncBusy=true;
            webrequest.Enqueue(root+"/api/prison/sync",body,(code,response)=>{
                syncBusy=false;
                if(!active)return;
                if(code!=200){syncFailures=Math.Min(7,syncFailures+1);nextSync=Now()+Math.Min(300000,5000*(1L<<syncFailures));PrintWarning("Prison sync failed (HTTP "+code+").");return;}
                syncFailures=0;nextSync=Now()+15000;
                try {
                    var envelope=JObject.Parse(response);
                    pendingResult=null;Interface.Oxide.DataFileSystem.WriteObject(Name+"_result",pendingResult);
                    var command=envelope["command"] as JObject;
                    if(command==null)return;
                    string id=(string)command["id"], action=(string)command["action"], steamId=(string)command["steamId"], reason=(string)command["reason"];
                    if(!Guid.TryParse(id,out Guid commandId))return;
                    // Native evidence cannot reach this branch. Only an explicit authenticated
                    // owner's separate queue can supply this command and manual actions are opt-in.
                    string status="rejected";
                    string actor=(string)command["actor"];
                    bool ownerOverride=(bool?)command["ownerOverride"]??false;
                    bool actorAllowed=ownerOverride || (!string.IsNullOrEmpty(actor)&&permission.UserHasPermission(actor,action=="jail"?"prison.use":"prison.unjail"));
                    if(adapterAvailable && settings.AllowManualPrisonActions && Prison!=null && actorAllowed && (action=="jail"||action=="release")) {
                        // Claim is at-most-once on the website. If interrupted, do not retry.
                        status="unknown";
                        pendingResult=new ActionResult{id=id,status=status};
                        Interface.Oxide.DataFileSystem.WriteObject(Name+"_result",pendingResult);
                        status=object.Equals(Prison.Call("ApiWebsitePrisonAction",action,steamId,reason),true)?"applied":"rejected";
                    }
                    pendingResult=new ActionResult{id=id,status=status};
                    Interface.Oxide.DataFileSystem.WriteObject(Name+"_result",pendingResult);
                    nextSync=Now();
                } catch {PrintWarning("Prison action/sync result uncertain; check server state before repeating.");}
            },this,RequestMethod.POST,Headers(settings.PrisonToken),15f);
        }
    }
}
