'use strict';
const EVENT_KINDS = new Set(['death','respawn','mode_join','mode_leave','movement_lock_on','movement_lock_off','spawn_protection_on','spawn_protection_off','teleport','teleport_failed','round_start','round_end','weapon_issued','weapon_missing','plugin_error','mode_transition_failed']);
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
const bool=v=>typeof v==='boolean'?v:null;
function stats(v,max){
  if(!v||typeof v!=='object')return null;
  const count=num(v.count,1,10000),min=num(v.min,0,max),avg=num(v.avg,0,max),peak=num(v.max,0,max);
  return Number.isInteger(count)&&min!==null&&avg!==null&&peak!==null&&min<=avg&&avg<=peak?{count,min,avg,max:peak}:null;
}
function sample(v,at){
  if(!v||typeof v!=='object'||!Number.isFinite(v.at)||v.at>at||at-v.at>600000)return null;
  return {at:v.at,ping:num(v.ping_ms,0,100000),fps:num(v.fps,0,10000),alive:bool(v.alive),sleeping:bool(v.sleeping),spectating:bool(v.spectating),health:num(v.health,0,100000),x:num(v.cell_x,-100000,100000),z:num(v.cell_z,-100000,100000)};
}
function readTelemetry(data){
  const at=data.observed_at, d=data.diagnostics||{},flags={};
  for(const key of ['movement_lock','spawn_protection']){
    const val=d.active_flags?.[key];
    if(Number.isFinite(val)&&val<=at&&val>=0)flags[key]=Math.round((at-val)/1000);
  }
  const events=Array.isArray(data.events)?data.events.filter(e=>e&&EVENT_KINDS.has(e.kind)&&Number.isFinite(e.at)&&e.at<=at&&at-e.at<=600000).slice(-40).map(e=>({kind:e.kind,at:e.at,ping:num(e.ping_ms,0,100000)})):[];
  const replay=Array.isArray(d.replay)?d.replay.slice(-12).map(v=>sample(v,at)).filter(v=>v&&at-v.at<=60000):[];
  const respawn=Number.isFinite(d.last_respawn_at)&&d.last_respawn_at<=at&&at-d.last_respawn_at<=600000?Math.round((at-d.last_respawn_at)/1000):null;
  return {events,telemetry:{ping5:stats(d.ping_5m,100000),ping10:stats(d.ping_10m,100000),peers:stats(d.peer_ping,100000),fps5:stats(d.fps_5m,10000),state:sample(d.state,at),flags,respawn,replay}};
}
const fmt=(v,unit='')=>Number.isFinite(v)?v+unit:'Unavailable';
const summary=(s,unit)=>s?'avg '+fmt(s.avg,unit)+' | min '+fmt(s.min,unit)+' | max '+fmt(s.max,unit)+' | n='+s.count:'Unavailable';
function hypotheses(d){
  const t=d?.telemetry||{},events=d?.events||[],at=d?.observedAt;
  const findings=[];
  if(t.flags?.movement_lock>=30)findings.push('Explicit movement lock active for '+t.flags.movement_lock+'s; verify mode timer and release hook.');
  if(t.flags?.spawn_protection>=30)findings.push('Spawn protection active for '+t.flags.spawn_protection+'s; check configured duration.');
  if(events.filter(e=>e.kind==='respawn'&&at-e.at<=30000).length>=4)findings.push('Rapid respawns observed; check spawn/round transitions and legitimate combat.');
  if(events.some(e=>['teleport_failed','weapon_missing','mode_transition_failed','plugin_error'].includes(e.kind)))findings.push('Trusted plugin failure signal recorded; inspect corresponding server hook.');
  if(t.ping5?.max>=250)findings.push('High sampled ping; compare peer latency and server FPS. No packet loss measurement.');
  if(!findings.length)findings.push('No strong diagnostic signal; reproduce the complaint and inspect the relevant mode handler.');
  return findings.join(' ');
}
function fields(d){
  const t=d.telemetry||{},s=t.state;
  const state=s?'Alive: '+(s.alive??'Unknown')+' | Sleeping: '+(s.sleeping??'Unknown')+' | Spectating: '+(s.spectating??'Unknown')+' | HP: '+fmt(s.health)+' | Last respawn: '+fmt(t.respawn,'s'):'Unavailable';
  const flags=Object.entries(t.flags||{}).map(([k,v])=>k.replaceAll('_',' ')+': active '+v+'s').join(' | ')||'Unknown / no active signal observed';
  return [
    {name:'Network history (5s samples)',value:'5m: '+summary(t.ping5,' ms')+'\n10m: '+summary(t.ping10,' ms')+'\nOther players: '+summary(t.peers,' ms')+'\nPacket loss / true jitter: unavailable'},
    {name:'Server FPS history (estimated)',value:summary(t.fps5,' FPS')},
    {name:'Player state / explicit flags',value:state+'\n'+flags},
    {name:'Evidence-based checks (not confirmed causes)',value:hypotheses(d).slice(0,1024)}
  ];
}
function staffDetails(report){
  const d=report?.diagnostics||{},t=d.telemetry||{};
  const lines=[...fields(d).map(f=>f.name+': '+f.value),'Recent events: '+(d.events||[]).slice(-12).map(e=>e.kind+' '+fmt(e.ping,' ms')).join('; '),'Nearby incidents: '+(report?.incidents||[]).map(e=>e.kind).join('; '),'Replay samples before/after: '+(t.replay||[]).length+'/'+(t.postReplay||[]).length];
  for(const v of [...(t.replay||[]).slice(-6),...(t.postReplay||[]).slice(0,6)])lines.push(new Date(v.at).toISOString()+' | '+fmt(v.ping,' ms')+' | '+fmt(v.fps,' FPS')+' | HP '+fmt(v.health)+' | cell '+fmt(v.x)+','+fmt(v.z));
  return lines.join('\n').slice(0,1900);
}
module.exports={readTelemetry,fields,hypotheses,staffDetails};
