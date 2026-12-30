'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMenuReminder } = require('./menu-reminder');

function setup() {
  let at = 10000;
  const sent = [];
  const remind = createMenuReminder(command => { sent.push(command); return true; }, () => at);
  const run = (message, overrides = {}) => remind({ userId: '76561190000000001', channel: 0, message, ...overrides });
  return { sent, run, advance: ms => { at += ms; } };
}

test('menu aliases, including the reported typo, send verified /ui instructions', () => {
  for (const message of ['!mune', '!nume', '!menu', '!meun', ' !MENUE ']) {
    const { run, sent } = setup();
    assert.equal(run(message), true);
    assert.deepEqual(sent, ['say [5Heads Arena] Type /ui to open the menu.']);
  }
});
test('ordinary chat, other commands and injected text are not handled', () => {
  const { run, sent } = setup();
  for (const text of ['menu', 'try !mune', '!mune now', '!history', '/ui', '!mune; quit', 'hello: !mune']) {
    assert.equal(run(text), false);
  }
  assert.deepEqual(sent, []);
});
test('only verified global player chat is eligible', () => {
  const { run, sent } = setup();
  for (const overrides of [{channel:1}, {channel:undefined}, {userId:'0'}, {userId:'bad'}]) {
    assert.equal(run('!mune', overrides), false);
  }
  assert.equal(run('!mune', {channel:'0'}), true);
  assert.equal(sent.length, 1);
});
test('global and per-player cooldowns prevent spam', () => {
  const { run, advance, sent } = setup();
  assert.equal(run('!mune'), true);
  run('!nume');
  const second = {userId:'76561190000000002'};
  run('!mune', second);
  assert.equal(sent.length, 1);
  advance(5000);
  run('!menu', second);
  run('!mune');
  assert.equal(sent.length, 2);
  advance(25000);
  run('!mune');
  assert.equal(sent.length, 3);
});
test('FAQ disable switch suppresses the reply', () => {
  const { run, sent } = setup();
  assert.equal(run('!mune', {enabled:false}), true);
  assert.equal(sent.length, 0);
});
test('failed send does not consume the cooldown', () => {
  let attempts = 0;
  const remind = createMenuReminder(() => ++attempts === 2, () => 10000);
  const event = { userId:'76561190000000001', channel:0, message:'!mune' };
  remind(event); remind(event); remind(event);
  assert.equal(attempts, 2);
});
