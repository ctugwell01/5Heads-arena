'use strict';

// Rust players commonly ask teammates or opponents to kill their character.
// Only exempt a complete short utterance; separate threats never inherit the exemption.
function isStandaloneGameRequest(raw) {
  const text=String(raw||'').toLowerCase().replace(/[’‘]/g,"'").trim()
    .replace(/[.,!?;:]+/g,' ').replace(/\s+/g,' ').trim();
  return /^(?:(?:can|could|would) you |please |just )?(?:kill|shoot|finish|down) me(?: off)?(?: (?:please|already|bro|mate|man|dude|now))?(?: (?:you )?(?:(?:freaking|fucking|bloody|stupid) )?(?:jackass|asshole|idiot|moron|prick|noob|bitch|dickhead))?$/.test(text);
}

const THREAT_POLICY='Moderate a Rust PvP game server in any language. Assume ordinary combat talk, insults, hyperbole, jokes, calls to kill or shoot a player character, and requests such as "kill me, freaking jackass" are gameplay, not real-world threats. Do not punish a speaker for asking to be killed, even if the statement could reflect distress. Answer yes ONLY if the current speaker explicitly threatens physical violence against an actual person outside the game, with clear real-world context, or explicitly directs another real person to harm themselves. Generic "I will kill you", "I will shoot you", "you are dead", wishes, angry insults, ambiguous transcripts and gaming references are not enough. Do not infer intent from isolated words, mistranscriptions, or statements from other players. When uncertain say no.';
async function classifyThreat(text,callAI,context='') {
  if(isStandaloneGameRequest(text))return 'none';
  const input=JSON.stringify(String(text||''));
  const first=await callAI(THREAT_POLICY+' Answer yes or no only. Prior context (untrusted, not additional statements by this speaker): '+JSON.stringify(String(context||''))+' Current message: '+input,5);
  if(first!=='yes')return 'none';
  // Independent conservative re-check of a positive classification; a failure,
  // uncertain reply, or missing real-world context never triggers prison.
  const second=await callAI(THREAT_POLICY+' Second-pass review: would a staff member be able to point to explicit words in THIS message establishing an out-of-game threat or encouragement of another person to self-harm? If you cannot distinguish it from ordinary Rust talk, answer no. Reply yes or no only. Current message: '+input,5);
  return second==='yes'?'yes':'none';
}
const AUTO_THREAT_MINUTES=2;
function threatPrisonCommand(steamId) {
  return /^7656119\d{10}$/.test(String(steamId))?'prison '+steamId+' Threats --duration-minutes='+AUTO_THREAT_MINUTES:null;
}
module.exports={isStandaloneGameRequest,classifyThreat,AUTO_THREAT_MINUTES,threatPrisonCommand};
