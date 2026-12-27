'use strict';

const VALID_STEAM = /^7656119\d{10}$/;
const VALID_CLIP = /^[a-f0-9]{32}$/;
function parseVoiceTranscript(message) {
  const marker = '[VOICETRANSCRIPT] ';
  if(typeof message !== 'string' || !message.includes(marker)) return null;
  const line = message.slice(message.indexOf(marker)+marker.length).trim();
  if(line.startsWith('{')) {
    try {
      const entry = JSON.parse(line);
      if(!VALID_STEAM.test(entry.steamId) || typeof entry.username !== 'string' || typeof entry.transcript !== 'string') return null;
      return {steamId:entry.steamId,username:entry.username,transcript:entry.transcript,clipId:VALID_CLIP.test(entry.clipId)?entry.clipId:null};
    } catch (_) { return null; }
  }
  const [steamId,username,...words] = line.split(/\s+/);
  if(!VALID_STEAM.test(steamId) || !username) return null;
  return {steamId,username,transcript:words.join(' '),clipId:null};
}
function voiceEvidenceCommand(steamId,clipId) {
  return VALID_STEAM.test(steamId) && VALID_CLIP.test(clipId) ? 'voicemonitor.evidence '+steamId+' '+clipId : null;
}
module.exports={parseVoiceTranscript,voiceEvidenceCommand};
