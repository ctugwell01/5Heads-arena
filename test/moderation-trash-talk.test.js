const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isStandaloneTrashTalk}=require('../moderation-trash-talk');
test('ordinary standalone insults do not trigger automatic prison',()=>{
  for(const s of ["your a bitch", "You're a bitch!", "you bitch", "your mum's a bitch.", "said a bitch.", "your nun's a bitch.", "you are a noob", "idiot"]) assert.equal(isStandaloneTrashTalk(s),true,s);
});
test('the exemption cannot swallow a separate threat or discriminatory abuse',()=>{
  for(const s of ["you're a bitch, kill yourself", "you're a bitch and I will kill you in real life", "you bitch, I hate all Muslims", "your a bitch, kys", "I hate women, you're a bitch"]) assert.equal(isStandaloneTrashTalk(s),false,s);
});
