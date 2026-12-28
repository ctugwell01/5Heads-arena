const {test}=require('node:test');
const assert=require('node:assert/strict');
const {containsBlockedLanguage,hasFamilyAbuse,isOrdinaryProfanity}=require('../moderation-language');
const block=['fag','faggot','nigger','kys','kill yourself','retard','fuck your mom','cunt','porra','сука'];
test('ordinary profanity stays allowed, including old custom block entries',()=>{
  for(const text of ['you are a cunt','fuck you','porra','сука','your character is shit','scunthorpe','retardant'])assert.equal(containsBlockedLanguage(text,block),false,text);
  assert.equal(isOrdinaryProfanity('CUNT'),true);
});
test('direct family insults stay prohibited without punishing neutral references',()=>{
  for(const text of ["your mum's a bitch","your dad is a cunt","fuck your mother","fuck you, mom","your family is scum","ur sister is a stupid idiot"])assert.equal(hasFamilyAbuse(text),true,text);
  for(const text of ['your mum is nice','my dad is a cunt','your sister plays Rust','fuck you','your character is shit'])assert.equal(hasFamilyAbuse(text),false,text);
});
test('short slurs, explicit evasion, plurals and separate severe abuse still trigger',()=>{
  for(const text of ['fag','fags','f.a.g','f a g','f4g','kys','kill yourself','you are a cunt, faggot','your mum is a bitch'])assert.equal(containsBlockedLanguage(text,block),true,text);
  for(const text of ['fagan','safeguard','retardant','your brother is online'])assert.equal(containsBlockedLanguage(text,block),false,text);
});
