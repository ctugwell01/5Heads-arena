'use strict';

// Limited whole-utterance exemption; never skip a longer message containing
// a separate threat, discriminatory abuse, or an attempt to evade moderation.
function isStandaloneTrashTalk(text) {
  const normalized = String(text || '').toLowerCase().replace(/[’‘]/g,"'").trim()
    .replace(/[.!?,;:]+$/g,'').replace(/\s+/g,' ');
  return /^(?:(?:you(?:'re| are|r|re)?|your|u(?: r| are)?|ur|said) (?:a )?)?(?:(?:fucking|freaking|bloody) )?(?:bitch|cunt|idiot|moron|loser|noob|bot|clown|dickhead|asshole|jackass|prick|twat|wanker|shit(?: at rust)?)$/.test(normalized)||/^(?:fuck you|fuck off|go fuck yourself|you suck|you suck at rust)$/.test(normalized);
}
const ORDINARY_TRASH_TALK_RULE = 'Ordinary insults and profanity (including "you are a bitch", "your a bitch", and "you are a noob") are not grounds for prison by themselves. Do not classify them as hate speech or threats unless the current message independently contains clear protected-class abuse, a serious real-world threat or a directive to self-harm or direct family abuse. Do not infer discriminatory intent from generic profanity.';
module.exports = {isStandaloneTrashTalk,ORDINARY_TRASH_TALK_RULE};
