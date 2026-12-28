'use strict';

// Keep discriminatory abuse and self-harm directives in the blocklist, while
// allowing everyday profanity, including common non-English swear words.
const ORDINARY_PROFANITY = new Set([
 'fuck','fucking','shit','bullshit','bitch','cunt','dick','cock','dickhead','asshole','jackass','prick','idiot','noob','moron','loser','twat','wanker',
 'porra','caralho','caralho porra','puta','hijo de puta','connard','salope','пиздец','хуй','блядь','сука','ублюдок','merde','putain','scheisse','cazzo','vaffanculo','yarrak','yarak'
]);
const FAMILY = "(?:mum|mom|mother|dad|father|sister|brother|wife|husband|son|daughter|family|parents)";
const FAMILY_INSULT = "(?:bitch|cunt|whore|slut|asshole|jackass|dickhead|prick|idiot|moron|wanker|loser|fat|ugly|stupid|trash|scum)";
function normalize(text) {
 return String(text||'').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/gu,' ').trim();
}
function isOrdinaryProfanity(word){return ORDINARY_PROFANITY.has(normalize(word));}
function hasFamilyAbuse(raw){
 const text=normalize(raw);
 const possessive="(?:your|ur|yo)\\s+"+FAMILY;
 return new RegExp("(?<![\\p{L}\\p{N}])(?:fuck(?:ed|ing)?\\s+(?:you(?:r)?|ur|yo)\\s*[, ]*"+FAMILY+"|"+possessive+"(?:'s|\\s+(?:is|are|was|were))\\s+(?:(?:a|an|the|fucking|freaking|bloody|stupid|fat|ugly)\\s+)*"+FAMILY_INSULT+")(?![\\p{L}\\p{N}])","u").test(text);
}
const familyRule='Direct personal abuse of another player’s family is prohibited, but neutral references to family, ordinary profanity, and normal game talk are allowed.';
function containsBlockedLanguage(raw, blockedWords) {
 if(hasFamilyAbuse(raw))return true;
 const text=normalize(raw);
 const leet=text.replace(/3/g,'e').replace(/4/g,'a').replace(/0/g,'o').replace(/1/g,'i').replace(/@/g,'a').replace(/\$/g,'s');
 // Reassemble explicitly spelled-out single-letter runs, not arbitrary normal words.
 const spelled=leet.replace(/(?<![\p{L}\p{N}])(?:[\p{L}][\s._/\\-]+){1,}[\p{L}](?![\p{L}\p{N}])/gu,part=>part.replace(/[\s._/\\-]+/gu,''));
 const candidates=[text,leet,spelled];
 for(const term of blockedWords) {
  const word=normalize(term);
  if(!word||isOrdinaryProfanity(word))continue;
  const escaped=word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
  const pattern=new RegExp('(?<![\\p{L}\\p{N}])'+escaped+(word.includes(' ')?'':'(?:s|es)?')+'(?![\\p{L}\\p{N}])','u');
  if(candidates.some(candidate=>pattern.test(candidate)))return true;
 }
 return false;
}
module.exports={containsBlockedLanguage,hasFamilyAbuse,isOrdinaryProfanity,familyRule};
