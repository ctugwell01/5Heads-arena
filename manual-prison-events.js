'use strict';

const EVENT_MARKER = '[5HEADS_PRISON]';
const RELEASE_MARKER = '[5HEADS_PRISON_RELEASE]';

// Only consume server plugin console messages. Player chat must be rejected by
// the caller before parsing to prevent forged punishment logs.
function parseManualPrisonEvent(line) {
  if (typeof line !== 'string' || line.length > 3000) return null;
  if (/\[(?:CHAT|VIPCHAT)\]/i.test(line)) return null;
  const match = line.match(/(?:^|\]\s*)\[(5HEADS_PRISON(?:_RELEASE)?)\]\s*(\{[^\r\n]+\})\s*$/);
  if (!match) return null;
  let parsed;
  try { parsed = JSON.parse(match[2]); } catch (_) { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const steamId = String(parsed.steamId || '').trim();
  if (!/^7656119\d{10}$/.test(steamId)) return null;
  const username = String(parsed.username || '').replace(/[\r\n]/g, ' ').trim().slice(0, 128) || 'Unknown';
  const reason = String(parsed.reason || '').replace(/[\r\n]/g, ' ').trim().slice(0, 256)
    || 'Not supplied by admin UI';
  // Old plugin events omitted type; retain compatibility with deployed versions.
  const type = parsed.type;
  if (type !== undefined && !['jail', 'release', 'sentence_completed'].includes(type)) return null;
  const release = match[1] === '5HEADS_PRISON_RELEASE';
  if (release !== (type === 'release' || type === 'sentence_completed')) return null;
  const event = { userId: steamId, username, reason };
  if (type !== undefined) event.type = type;
  if (typeof parsed.automatic === 'boolean') event.automatic = parsed.automatic;
  if (typeof parsed.judge === 'string') {
    const judge = parsed.judge.replace(/[\r\n]/g, ' ').trim().slice(0, 128);
    if (judge) event.judge = judge;
  }
  // An absent field means the emitting plugin did not provide a duration.
  if (Number.isSafeInteger(parsed.durationSeconds) && parsed.durationSeconds >= 0 &&
      parsed.durationSeconds <= 525600 * 60) {
    event.durationSeconds = parsed.durationSeconds;
  }
  return event;
}

module.exports = { parseManualPrisonEvent, EVENT_MARKER, RELEASE_MARKER };
