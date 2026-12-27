const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseVoiceTranscript,voiceEvidenceCommand}=require('../voice-transcript');
const steamId='76561198617402331',clipId='0123456789abcdef0123456789abcdef';
test('new exact clip transcript preserves player name and words',()=>{
  const obj={steamId,username:'Player with spaces',transcript:'Hello there',clipId};
  assert.deepEqual(parseVoiceTranscript('prefix [VOICETRANSCRIPT] '+JSON.stringify(obj)),obj);
  assert.equal(voiceEvidenceCommand(steamId,clipId),'voicemonitor.evidence '+steamId+' '+clipId);
});
test('legacy transcripts still work without requesting audio',()=>{
  const event=parseVoiceTranscript('[VOICETRANSCRIPT] '+steamId+' Player hello there');
  assert.equal(event.transcript,'hello there');assert.equal(event.clipId,null);
  assert.equal(voiceEvidenceCommand(steamId,event.clipId),null);
});
test('invalid ids and malformed payloads cannot become RCON commands',()=>{
  assert.equal(parseVoiceTranscript('[VOICETRANSCRIPT] {bad'),null);
  assert.equal(voiceEvidenceCommand(steamId,clipId+';say bad'),null);
  assert.equal(voiceEvidenceCommand('bad',clipId),null);
});
