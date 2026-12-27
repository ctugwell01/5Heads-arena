'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrisonEmbeds } = require('../prison-logs');

test('Owner logs include the reason, VIP logs hide it', function() {
  const time = '2026-10-11T14:00:00.000Z';
  const messages = buildPrisonEmbeds('Player123', '76561199205214362', 'HateSpeech', 2, time);
  const owner = JSON.stringify(messages.owner);
  const vip = JSON.stringify(messages.vip);
  assert.match(owner, /HateSpeech/);
  assert.match(owner, /#2/);
  assert.doesNotMatch(vip, /HateSpeech|Reason|#2/);
  assert.match(vip, /Player123/);
  assert.match(vip, /76561199205214362/);
  assert.match(vip, /2026-10-11T14:00:00.000Z/);
});

test('VIP notification never contains a custom prison reason', function() {
  const secret = 'PrivateSecretReason_98765';
  const messages = buildPrisonEmbeds('VIPPlayer', '76561199205214362', secret, null);
  assert.equal(JSON.stringify(messages.vip).includes(secret), false);
  assert.equal(JSON.stringify(messages.owner).includes(secret), true);
  assert.equal(messages.owner.fields.some(field => field.name === 'Offence'), false);
});

test('Player names are sanitized and empty offence counts stay accurate', function() {
  const messages = buildPrisonEmbeds('Name\nInjected', '76561199205214362', 'Spamming', 0);
  const player = messages.vip.fields.find(field => field.name === 'Player');
  const offence = messages.owner.fields.find(field => field.name === 'Offence');
  assert.equal(player.value, 'Name Injected');
  assert.equal(offence.value, '#0');
});

test('Both Discord feeds show the actual sentence duration', function() {
  const embeds = buildPrisonEmbeds('Tester', '76561199205214362', 'Spamming', 1, '2026-10-14T12:00:00Z', 1200);
  assert.equal(embeds.vip.fields.find(field => field.name === 'Sentence').value, '20 minutes');
  assert.equal(embeds.owner.fields.find(field => field.name === 'Sentence').value, '20 minutes');
  assert.equal(JSON.stringify(embeds.vip).includes('Spamming'), false);
});

test('Permanent punishments show the sentence without leaking a reason', function() {
  const embeds = buildPrisonEmbeds('Player', '76561199205214362', 'SomeSecretOffence', null, undefined, 0);
  assert.equal(embeds.vip.fields.find(field => field.name === 'Sentence').value, 'Life Without Parole');
  assert.equal(JSON.stringify(embeds.vip).includes('SomeSecretOffence'), false);
});

test('automatic and manual jail embeds distinguish type without leaking staff details', () => {
  const automatic = buildPrisonEmbeds('Player', '76561199205214362', 'PrivateReason', 1, undefined, 300, {automatic:true});
  const manual = buildPrisonEmbeds('Player', '76561199205214362', 'PrivateReason', null, undefined, 300, {judge:'PrivateAdmin'});
  assert.equal(automatic.owner.title, '🔒 Auto-Lockup');
  assert.equal(manual.owner.title, '🔒 Player Locked Up');
  assert.match(JSON.stringify(manual.owner), /PrivateAdmin/);
  assert.doesNotMatch(JSON.stringify(manual.vip), /PrivateAdmin|PrivateReason/);
  assert.equal(manual.owner.footer.text, '5Heads Arena | Prison System');
});

test('confirmed release events and sentence completions get green embeds', () => {
  const { buildReleaseEmbeds } = require('../prison-logs');
  const event = {type:'release',username:'Player',userId:'76561199205214362',judge:'PrivateAdmin',durationSeconds:300};
  const manual = buildReleaseEmbeds(event);
  const auto = buildReleaseEmbeds({...event,type:'sentence_completed'});
  assert.equal(manual.owner.title, '🔓 Player Released');
  assert.equal(auto.owner.title, '🔓 Sentence Completed');
  assert.equal(manual.vip.color, 0x2ECC71);
  assert.doesNotMatch(JSON.stringify(manual.vip), /PrivateAdmin/);
  assert.match(JSON.stringify(manual.owner), /PrivateAdmin/);
  assert.match(JSON.stringify(auto.owner), /Prison System/);
});


test('only matching sent automatic requests get confirmed by the server', () => {
  const { findPendingAutoRecord } = require('../prison-logs');
  const now = Date.now();
  const record = {source:'automated',requestStatus:'sent',reason:'Spamming',time:new Date(now-1000).toISOString()};
  assert.equal(findPendingAutoRecord([record], {reason:'Spamming',judge:'Server Console / Railway Bot'},now), record);
  assert.equal(findPendingAutoRecord([record], {reason:'Spamming',judge:'Manual staff'},now), null);
  assert.equal(findPendingAutoRecord([{...record,requestStatus:'not_sent'}], {reason:'Spamming'},now), null);
  assert.equal(findPendingAutoRecord([{...record,confirmedAt:record.time}], {reason:'Spamming'},now), null);
  assert.equal(findPendingAutoRecord([record], {reason:'Other'},now), null);
});

test('legacy voice slur reason gets a neutral toxicity label without changing the input', () => {
  const reason = 'Voice chat slur detected';
  const embeds = buildPrisonEmbeds('Test', '76561190000000001', reason, 1, undefined, 120, {automatic:true});
  assert.equal(embeds.owner.fields.find(f=>f.name==='Reason').value, 'Voice Chat Toxicity');
  assert.equal(embeds.owner.fields.find(f=>f.name==='Sentence').value, '2 minutes');
  assert.doesNotMatch(JSON.stringify(embeds.vip), /Toxicity|slur detected/i);
});
