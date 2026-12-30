'use strict';

// Fixed instructions for legacy/misspelled menu commands, not AI-generated output.
const MENU_COMMAND = /^!(?:menu|mune|nume|meun|menue)$/i;
const MENU_REPLY = 'say [5Heads Arena] Type /ui to open the menu.';

function createMenuReminder(send, now = Date.now) {
  const cooldowns = new Map();
  let globalUntil = 0;
  return function remind({ userId, channel, message, enabled = true }) {
    const id = String(userId);
    if ((channel !== 0 && channel !== '0') || !/^\d{17}$/.test(id) ||
        typeof message !== 'string' || !MENU_COMMAND.test(message.trim())) return false;
    // Consume only recognized commands; disabled/suppressed reminders must not fall through to AI.
    if (!enabled) return true;
    const at = now();
    for (const [key, until] of cooldowns) if (until <= at) cooldowns.delete(key);
    if (at < globalUntil || cooldowns.has(id)) return true;
    if (send(MENU_REPLY)) {
      globalUntil = at + 5000;
      cooldowns.set(id, at + 30000);
    }
    return true;
  };
}

module.exports = { createMenuReminder };
