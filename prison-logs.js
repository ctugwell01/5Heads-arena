'use strict';

// Build distinct Discord messages for owner-only and VIP-facing prison channels.
// Never reuse owner fields in the VIP message: the reason must not leak.
function formatPrisonDuration(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds < 0) return null;
  if (seconds === 0) return 'Life Without Parole';
  if (seconds % 86400 === 0) {
    const days = seconds / 86400;
    return days + (days === 1 ? ' day' : ' days');
  }
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return hours + (hours === 1 ? ' hour' : ' hours');
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return minutes + (minutes === 1 ? ' minute' : ' minutes');
  }
  return seconds + (seconds === 1 ? ' second' : ' seconds');
}

const FOOTER = { text: '5Heads Arena | Prison System' };

// The server's legacy reason is used for escalation. Only the display label changes.
function displayPrisonReason(reason) {
  const raw = String(reason || 'Unknown');
  return raw.trim().toLowerCase() === 'voice chat slur detected' ? 'Voice Chat Toxicity' : raw;
}

// Separate payloads are an intentional privacy boundary. Only owner receives
// the reason, offence number and staff identity.
function playerFields(username, userId, durationSeconds) {
  const player = String(username || 'Unknown').replace(/[\r\n]/g, ' ').slice(0, 256);
  const steamId = String(userId || 'Unknown').replace(/[\r\n]/g, '').slice(0, 32);
  const fields = [
    { name: 'Player', value: player, inline: true },
    { name: 'Steam ID', value: /^\d{17}$/.test(steamId) ? '[' + steamId + '](https://steamcommunity.com/profiles/' + steamId + ')' : steamId, inline: true }
  ];
  const duration = formatPrisonDuration(durationSeconds);
  if (duration !== null) fields.push({ name: 'Sentence', value: duration, inline: false });
  return fields;
}

function buildPrisonEmbeds(username, userId, reason, offence, time, durationSeconds, meta = {}) {
  const auto = meta.automatic === true;
  const common = {
    title: auto ? '🔒 Auto-Lockup' : '🔒 Player Locked Up',
    color: auto ? 0xE74C3C : 0xE67E22,
    fields: playerFields(username, userId, durationSeconds),
    footer: { ...FOOTER },
    timestamp: time || new Date().toISOString()
  };
  const owner = {
    ...common,
    fields: [
      ...common.fields,
      { name: 'Reason', value: displayPrisonReason(reason).slice(0, 1024), inline: false },
      { name: 'Judge', value: String(meta.judge || (auto ? 'Auto Moderator' : 'Not reported')).slice(0, 256), inline: true },
      ...(offence == null ? [] : [{ name: 'Offence', value: '#' + offence, inline: true }])
    ]
  };
  return { vip: common, owner };
}

function buildReleaseEmbeds(event, time) {
  const completed = event.type === 'sentence_completed';
  const common = {
    title: completed ? '🔓 Sentence Completed' : '🔓 Player Released',
    color: 0x2ECC71,
    fields: playerFields(event.username, event.userId, event.durationSeconds),
    footer: { ...FOOTER },
    timestamp: time || new Date().toISOString()
  };
  return {
    vip: common,
    owner: {
      ...common,
      fields: [...common.fields, {
        name: 'Released By',
        value: completed ? 'Prison System' : String(event.judge || 'Not reported').slice(0, 256),
        inline: false
      }]
    }
  };
}

// Match a confirmed server event to an already recorded automatic request.
function findPendingAutoRecord(records, event, now = Date.now()) {
  if (event.judge && event.judge !== 'Server Console / Railway Bot') return null;
  const maxAge = event.judge ? 7 * 86400000 : 120000;
  return (records || []).findLast(record => {
    const age = now - Date.parse(record.time);
    return record.source === 'automated' && record.requestStatus === 'sent' &&
      !record.confirmedAt && age >= 0 && age <= maxAge &&
      String(record.reason).toLowerCase() === String(event.reason).toLowerCase();
  }) || null;
}

module.exports = { buildPrisonEmbeds, buildReleaseEmbeds, formatPrisonDuration, findPendingAutoRecord };

