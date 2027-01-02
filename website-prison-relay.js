'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const route='/v1/staff/website-prison-log';
const day=86400000;
const json=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const text=(v,n)=>typeof v==='string'&&v.length<=n;
function validEvent(b,now=Date.now()){
 if(!exact(b,['actionId','destination','event'])||!(/^[a-f0-9-]{36}$/i.test(b.actionId))||!['owner','vip'].includes(b.destination))return false;
 const e=b.event;
 if(!exact(e,['steamId','actor','name','reason','state','durationSeconds','time'])||!/^7656119\d{10}$/.test(e.steamId)||!/^7656119\d{10}$/.test(e.actor)||!text(e.name,128)||!text(e.reason,250)||!['jailed','pending','unknown'].includes(e.state))return false;
 const time=Date.parse(e.time);
 return typeof e.time==='string'&&Number.isFinite(time)&&time<=now+300000&&time>=now-day&&(e.durationSeconds===null||Number.isSafeInteger(e.durationSeconds)&&e.durationSeconds>=0&&e.durationSeconds<=31536000);
}
function duration(n){
 if(n===null)return 'Automatic (server rules)';
 if(n===0)return 'Life Without Parole';
 const out=[];for(const [seconds,label] of [[86400,'day'],[3600,'hour'],[60,'minute'],[1,'second']]){
  const count=Math.floor(n/seconds);n%=seconds;if(count)out.push(count+' '+label+(count===1?'':'s'));
 }return out.join(' ');
}
const safe=(v,n)=>String(v||'Unknown').replace(/[\r\n]/g,' ').slice(0,n);
function buildEmbed(e,destination){
 const jailed=e.state==='jailed',pending=e.state==='pending';
 const fields=[{name:'Player',value:safe(e.name,128),inline:true},{name:'Steam ID',value:e.steamId,inline:true},{name:jailed?'Sentence':'Requested sentence',value:duration(e.durationSeconds),inline:false}];
 if(destination==='owner')fields.push({name:'Reason',value:safe(e.reason,250),inline:false},{name:'Judge',value:'Website staff · '+e.actor,inline:false});
 return {title:pending?'🟠 Prison queued — manual':jailed?'🔒 Player Locked Up':'🔒 Manual jail action confirmed',color:pending?0xF39C12:0xE67E22,fields,footer:{text:'5Heads Arena | Website Prison'},timestamp:new Date(e.time).toISOString()};
}
function makeWebsitePrisonRelay({secret,file,deliver,logger=console}){
 let delivered={};try{delivered=JSON.parse(fs.readFileSync(file,'utf8'));if(!delivered||typeof delivered!=='object'||Array.isArray(delivered))delivered={};}catch(e){if(e.code!=='ENOENT')logger.warn('[WEBSITE PRISON RELAY] Could not read delivery state');}
 const active=new Set();
 function save(){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(delivered),{mode:0o600});fs.renameSync(temp,file);}
 return async(req,res)=>{
  if(new URL(req.url||'/','http://localhost').pathname!==route)return false;
  const auth=Buffer.from(String(req.headers.authorization||'')),expected=Buffer.from('Bearer '+String(secret||''));
  if(typeof secret!=='string'||secret.length<40||auth.length!==expected.length||!crypto.timingSafeEqual(auth,expected)){json(res,401,{error:'Unauthorized'});return true;}
  if(req.method!=='POST'){json(res,405,{error:'POST only'});return true;}
  if(req.headers['content-type']?.split(';')[0]!=='application/json'){json(res,415,{error:'JSON required'});return true;}
  let raw='';try{for await(const chunk of req){raw+=chunk.toString();if(Buffer.byteLength(raw)>4096)throw Error('size');}}catch{json(res,413,{error:'Request too large'});return true;}
  let body;try{body=JSON.parse(raw);}catch{json(res,400,{error:'Invalid JSON'});return true;}
  if(!validEvent(body)){json(res,400,{error:'Invalid prison log'});return true;}
  const now=Date.now();for(const [key,at] of Object.entries(delivered))if(now-at>day*2)delete delivered[key];
  const key=body.actionId+':'+body.destination;
  if(delivered[key]){json(res,200,{ok:true,duplicate:true});return true;}
  if(active.has(key)||active.size>=8){json(res,503,{error:'Delivery busy'});return true;}
  active.add(key);
  try{
   if(!await deliver(body.destination,buildEmbed(body.event,body.destination))){json(res,503,{error:'Discord delivery failed'});return true;}
   delivered[key]=now;
   try{save();}catch{logger.warn('[WEBSITE PRISON RELAY] Delivery state could not be saved');}
   logger.info('[WEBSITE PRISON RELAY] '+body.destination+' delivered action '+body.actionId);
   json(res,200,{ok:true});return true;
  }catch{json(res,503,{error:'Discord delivery failed'});return true;}finally{active.delete(key);}
 };
}
module.exports={makeWebsitePrisonRelay,buildEmbed,validEvent};
