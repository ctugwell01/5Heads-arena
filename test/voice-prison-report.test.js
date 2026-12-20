'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {recordVoiceRequest,confirmVoiceRequest,discordMessageUrl}=require('../voice-prison-report');
const steamId='76561198000000004', now=Date.now();
test('sent voice request retains trigger without asserting jail confirmation',()=>{
 const history={}; const {record}=recordVoiceRequest(history,{steamId,username:'Example',transcript:'Example transcript',sent:true,now});
 assert.equal(record.requestStatus,'sent');assert.equal(record.confirmedAt,undefined);assert.equal(record.evidence.messages[0].steamId,steamId); assert.match(record.evidence.messages[0].channel,/unverified/);
 assert.equal(Date.parse(record.evidence.expiresAt)-now,30*86400000);
 assert.equal(recordVoiceRequest(history,{steamId,username:'Example',sent:true,now:now+1000}).created,false);
 assert.equal(history[steamId].length,1);
 assert.equal(confirmVoiceRequest(history,{userId:steamId,reason:'Other reason'},now+2000),null);
 assert.equal(confirmVoiceRequest(history,{userId:steamId,reason:'Voice chat slur detected',durationSeconds:120},now+2000),record);
 assert.equal(record.durationSeconds,120);assert.equal(history[steamId].length,1);
});
test('disconnected request is not a confirmed punishment and invalid SteamID is ignored',()=>{
 const history={}; const {record}=recordVoiceRequest(history,{steamId,username:'Example',sent:false,now});
 assert.equal(record.requestStatus,'not_sent');assert.equal(confirmVoiceRequest(history,{userId:steamId,reason:'Voice chat slur detected'},now+1000),null);
 assert.equal(recordVoiceRequest(history,{steamId:'invalid',sent:true}),null);
});
test('only a genuine Discord message shape forms a private message URL',()=>{
 assert.equal(discordMessageUrl({guild_id:'123456789012345678',channel_id:'123456789012345679',id:'123456789012345680'}),'https://discord.com/channels/123456789012345678/123456789012345679/123456789012345680');
 assert.equal(discordMessageUrl({guild_id:'https://evil.test',channel_id:'123',id:'345'}),'');
});
