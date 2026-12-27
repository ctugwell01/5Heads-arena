'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {makeVoiceEvidenceReporter}=require('../voice-evidence');
const webhook='https://discord.com/api/webhooks/123/token';
const event={steamId:'76561190000000001',username:'Test',transcript:'test evidence'};
const logger={log(){},warn(){}};
test('recording channel receives a transcript even without audio, without duplicates or mentions',async()=>{
  const calls=[];
  const reporter=makeVoiceEvidenceReporter({recordingWebhook:webhook,transcriptWebhook:webhook,logger,fetchImpl:async(url,opts)=>{calls.push(JSON.parse(opts.body));return {ok:true};}});
  await reporter.report(event);await reporter.report(event);
  assert.equal(calls.length,1);
  assert.equal(calls[0].embeds[0].fields[2].value,event.transcript);
  assert.deepEqual(calls[0].allowed_mentions.parse,[]);
});
test('clip delivered when it becomes locally available after transcript, never deleting source',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'voice-evidence-'));
  try{
    await fs.writeFile(path.join(dir,'clip.ogg'),'test audio bytes');
    const calls=[];
    const reporter=makeVoiceEvidenceReporter({recordingWebhook:webhook,clipDir:dir,logger,fetchImpl:async(url,opts)=>{calls.push(opts.body);return {ok:true};}});
    await reporter.report(event);
    await reporter.registerClip(event.steamId,'clip.ogg');
    assert.equal(calls.length,2);
    assert.equal(calls[1].get('files[0]').name,'voice-'+event.steamId+'.ogg');
    assert.equal(await fs.readFile(path.join(dir,'clip.ogg'),'utf8'),'test audio bytes');
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('unavailable remote path cannot prevent transcript or upload arbitrary files',async()=>{
  const calls=[];
  const reporter=makeVoiceEvidenceReporter({recordingWebhook:webhook,clipDir:'/no-such-directory',logger,fetchImpl:async(url,o)=>{calls.push(o.body);return {ok:true};}});
  await reporter.registerClip(event.steamId,'/etc/passwd');
  await reporter.report(event);
  assert.equal(calls.length,1);
});
test('failed webhook is not treated as delivered and can be retried',async()=>{
  let count=0;
  const reporter=makeVoiceEvidenceReporter({recordingWebhook:webhook,logger,fetchImpl:async()=>({ok:++count>1,status:500})});
  assert.equal(await reporter.report(event),false);
  assert.equal(await reporter.report(event),true);
  assert.equal(count,2);
});
