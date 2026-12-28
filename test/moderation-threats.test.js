const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isStandaloneGameRequest,classifyThreat,threatPrisonCommand}=require('../moderation-threats');
test('Rust combat requests, including the reported phrase, are not threats',async()=>{
 for(const text of ['kill me, freaking jackass.','kill me please','shoot me, bro','can you kill me','finish me off']) {
  assert.equal(isStandaloneGameRequest(text),true,text);
  assert.equal(await classifyThreat(text,()=>{throw Error('AI should not be called')}),'none');
 }
 for(const text of ['kill me, then I will kill you in real life','kill yourself','kill me and I will hurt your family'])assert.equal(isStandaloneGameRequest(text),false,text);
});
test('uncertain threat decisions require two positive classifications',async()=>{
 for(const [answers,expected] of [[['no'],'none'],[['yes','no'],'none'],[['yes','none'],'none'],[['yes','yes'],'yes']]){
  let calls=0;
  const result=await classifyThreat('I will hurt you outside the game',async()=>answers[calls++]);
  assert.equal(result,expected);
  assert.equal(calls,answers.length);
 }
});
test('automatic threats are never permanent and cannot inject console commands',()=>{
 assert.equal(threatPrisonCommand('76561198617402331'),'prison 76561198617402331 Threats --duration-minutes=2');
 assert.equal(threatPrisonCommand('76561198617402331;ban'),null);
});
