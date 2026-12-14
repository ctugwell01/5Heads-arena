# Feedback diagnostics v2
This branch extends the existing feedback register; it does not reset historical issues, change gameplay, or grant moderation authority.

## Installation / validation
1. Run `npm test` and `node --check index.js`. Review the branch before deploying.
2. Install `server-plugin/FiveHeadsFeedbackMode.cs` v1.3.0 in the Carbon server and check the live compile log. The Node bot is backwards compatible with v1.2.
3. Wait at least one minute; run `fiveheads.feedbackmode <SteamID64>` from trusted server console/RCON. Verify current and historical ping, peer summary, event timestamps and sample counts. Never share the output publicly.
4. Trigger a real test report in the private staff channel. Verify Discord fields and administrator-only controls, including assignment, details and review evidence. Recheck after 35 seconds for post-report samples in details. Confirm existing issue grouping, digests and status buttons still work.
5. Test a legitimate rapid-respawn round; signals are advisory, not confirmed faults. Optional `ARENA_FEEDBACK_AUTO_DIAGNOSTICS=1` sends rate-limited alerts only to the verified private feedback destination. Signals otherwise enrich reports silently.

## Telemetry
Five-second samples, up to 120 per connected player in memory; discard on disconnect. 5/10-minute ping min/avg/max/count, peer aggregate (no peer identifiers), estimated FPS, health, alive/sleeping/spectating where supported, 25m position cells, up to 40 recent events and pre/post incident sample windows (post capture best effort). Only actionable reports schedule follow-up; max 20 pending. Existing report pruning is 30 days; keep register and channel private. No exact position trace, input capture, or player audio added.

## Integration needed for mode-specific flags
A trusted Carbon plugin can call the hook `Interface.CallHook("OnFiveHeadsFeedbackSignal", (ulong)player.userID, "movement_lock_on")` (verify hook dispatch on the live server). Send matching off signal on every release path and use:
- movement_lock_on/off, spawn_protection_on/off
- round_start, round_end, teleport, teleport_failed
- weapon_issued, weapon_missing, plugin_error, mode_transition_failed

An absent flag is UNKNOWN, not false. Wire these calls into the actual game mode handlers; the repo does not contain the Gun Game or CoreLobby sources. The plugin does not attempt to infer locks from inactivity. Packet loss, true jitter, input restrictions, CPU/RAM, exact weapon/arena identity and tick processing latency need verified APIs or additional instrumentation. Existing log correlations are generic signals, not full logs. This patch does not implement arbitrary manual duplicate merging, direct developer assignment to another user or AI rerun; it provides existing automatic grouping, self-assignment, deterministic evidence review and diagnostic history instead.

## Live acceptance
Verify compile with installed Carbon/Rust version, RCON reply size and parse, Discord embeds, bounded memory at peak population, and absence of public diagnostics. No production deployment or plugin compile is implied by passing Node tests.
