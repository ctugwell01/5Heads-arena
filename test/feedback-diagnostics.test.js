const test=require('node:test');
const assert=require('node:assert/strict');
const {readTelemetry,fields,hypotheses,staffDetails}=require('../feedback-diagnostics');
const at=1000000;
test('old plugin response remains valid, missing telemetry is not zero',()=>{
  const d=readTelemetry({observed_at:at,events:[{kind:'death',at:at-1000}]});
  assert.equal(d.telemetry.ping5,null);
  assert.equal(d.events[0].ping,null);
  assert.match(fields(d)[0].value,/Unavailable/);
});
test('history, state, flags, peer statistics and samples are bounded',()=>{
  const d=readTelemetry({observed_at:at,events:[{kind:'respawn',at:at-1000,ping_ms:45},{kind:'untrusted',at:at-1},{kind:'death',at:at+1}],diagnostics:{
    ping_5m:{count:12,min:30,avg:45,max:90},peer_ping:{count:2,min:20,avg:30,max:40},
    ping_10m:{count:0,min:0,avg:0,max:0},state:{at,alive:true,health:100,ping_ms:45},active_flags:{movement_lock:at-45000,untrusted:1},last_respawn_at:at-1000,
    replay:[{at:at-5000,ping_ms:45},{at:at+1,ping_ms:500}]
  }});
  assert.equal(d.events.length,1);
  assert.equal(d.telemetry.ping5.avg,45);
  assert.equal(d.telemetry.ping10,null);
  assert.equal(d.telemetry.peers.count,2);
  assert.equal(d.telemetry.state.alive,true);
  assert.deepEqual(d.telemetry.flags,{movement_lock:45});
  assert.equal(d.telemetry.replay.length,1);
  assert.match(hypotheses({...d,observedAt:at}),/movement lock/);
  assert.ok(staffDetails({diagnostics:d}).length<=1900);
});
test('malformed or future samples cannot manufacture evidence',()=>{
  const d=readTelemetry({observed_at:at,diagnostics:{ping_5m:{count:10,min:100,avg:20,max:50},state:{at:at+1},active_flags:{movement_lock:at+1},replay:[{at:at-65000}]}});
  assert.equal(d.telemetry.ping5,null);
  assert.equal(d.telemetry.state,null);
  assert.equal(d.telemetry.replay.length,0);
  assert.deepEqual(d.telemetry.flags,{});
  assert.match(hypotheses(d),/No strong/);
});
