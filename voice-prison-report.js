'use strict';

const REASON='Voice chat slur detected';
const WINDOW=15000;
function recordVoiceRequest(history, {steamId,username,transcript,now=Date.now(),sent,evidence}) {
  if (!/^7656119\d{10}$/.test(String(steamId))) return null;
  const records=history[steamId] ||= [];
  const previous=records.findLast(r=>r.source==='voice-request' && now-Date.parse(r.time)>=0 && now-Date.parse(r.time)<WINDOW && !r.confirmedAt);
  if(previous){if(sent)previous.requestStatus='sent';return {record:previous,created:false};}
  const time=new Date(now).toISOString();
  const messages=Array.isArray(evidence?.messages)?evidence.messages.slice(-11):[];
  if(transcript)messages.push({at:time,player:username,steamId,text:transcript,channel:'voice transcript (unverified)',phase:'before_or_trigger'});
  const record={reason:REASON,time,username,source:'voice-request',requestStatus:sent?'sent':'not_sent',evidence:{...evidence,source:'voice-request',expiresAt:new Date(now+30*86400000).toISOString(),messages}};
  records.push(record);
  return {record,created:true};
}
function confirmVoiceRequest(history,event,now=Date.now()){
  if(event.reason.toLowerCase()!==REASON.toLowerCase())return null;
  const r=history[event.userId]?.findLast(r=>r.source==='voice-request'&&r.requestStatus==='sent'&&!r.confirmedAt&&now-Date.parse(r.time)>=0&&now-Date.parse(r.time)<60000);
  if(!r)return null;
  r.confirmedAt=new Date(now).toISOString();
  if(Number.isSafeInteger(event.durationSeconds))r.durationSeconds=event.durationSeconds;
  return r;
}
function discordMessageUrl(body) {
  const valid=v=>typeof v==='string'&&/^\d{17,20}$/.test(v);
  return body&&valid(body.guild_id)&&valid(body.channel_id)&&valid(body.id)?'https://discord.com/channels/'+body.guild_id+'/'+body.channel_id+'/'+body.id:'';
}
module.exports={recordVoiceRequest,confirmVoiceRequest,discordMessageUrl};
