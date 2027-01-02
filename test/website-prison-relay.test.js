'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {Readable}=require('node:stream');
const {makeWebsitePrisonRelay,buildEmbed}=require('../website-prison-relay');
const event={steamId:'76561198000000001',actor:'76561198000000002',name:'Player',reason:'Test private reason',state:'jailed',durationSeconds:65,time:new Date().toISOString()};
test('relay only accepts authorized confirmed event payload and avoids repeat deliveries',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-test-')),file=path.join(dir,'delivered.json'),secret='a'.repeat(48),sent=[];
 const setup=()=>makeWebsitePrisonRelay({secret,file,deliver:async(d,e)=>{sent.push({d,e});return true},logger:{warn(){},info(){}}});
 const body={actionId:'12345678-1234-1234-1234-123456789abc',destination:'owner',event};
 const call=async(handler,auth,payload=body)=>{const req=Readable.from([JSON.stringify(payload)]);req.url='/v1/staff/website-prison-log';req.method='POST';req.headers={authorization:auth,'content-type':'application/json'};let status;const res={writeHead(s){status=s},end(){}};await handler(req,res);return status;};
 try{
  const h=setup();assert.equal(await call(h,'Bearer wrong'),401);assert.equal(await call(h,'Bearer '+secret,{...body,destination:'public'}),400);
  assert.equal(await call(h,'Bearer '+secret),200);assert.equal(await call(setup(),'Bearer '+secret),200);assert.equal(sent.length,1);
  assert.equal(await call(h,'Bearer '+secret,{...body,destination:'vip'}),200);assert.equal(sent.length,2);
  assert.match(JSON.stringify(sent[0].e),/Test private reason/);assert.doesNotMatch(JSON.stringify(sent[1].e),/Test private reason|Judge/);
  assert.equal(buildEmbed(event,'vip').fields[2].value,'1 minute 5 seconds');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
