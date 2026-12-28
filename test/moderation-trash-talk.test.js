const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isStandaloneTrashTalk}=require('../moderation-trash-talk');
test('ordinary standalone insults do not trigger automatic prison',()=>{
  for(const s of ["your a bitch", "You're a bitch!", "you bitch", "said a bitch.", "you are a noob", "idiot", "you are a cunt", "fuck you", "you are shit at Rust"]) assert.equal(isStandaloneTrashTalk(s),true,s);
});
test('the exemption cannot swallow a separate threat or discriminatory abuse',()=>{
  for(const s of ["your mum's a bitch", "your dad is a cunt", "you're a bitch, kill yourself", "you're a bitch and I will kill you in real life", "you bitch, I hate all Muslims", "your a bitch, kys", "I hate women, you're a bitch"]) assert.equal(isStandaloneTrashTalk(s),false,s);
});
