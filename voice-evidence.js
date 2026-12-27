'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_AGE = 120000;
const CLIP_MATCH_WINDOW = 15000;
const MAX_AUDIO = 8 * 1024 * 1024;
const VALID_ID = /^7656119\d{10}$/;
const AUDIO_TYPES = { '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'audio/webm', '.opus': 'audio/ogg' };

function validWebhook(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && ['discord.com','discordapp.com'].includes(url.hostname) &&
      !url.username && !url.password && !url.port && /^\/api(?:\/v\d+)?\/webhooks\/\d+\/[^/]+$/.test(url.pathname);
  } catch (_) { return false; }
}

function makeVoiceEvidenceReporter({ transcriptWebhook, recordingWebhook, clipDir, fetchImpl = fetch,
  logger = console, now = Date.now } = {}) {
  const destinations = [...new Set([transcriptWebhook, recordingWebhook].filter(validWebhook))];
  const audioDestination = validWebhook(recordingWebhook) ? recordingWebhook : null;
  const clips = new Map();
  const incidents = new Map();
  const latest = new Map();
  function prune() {
    const cutoff = now() - MAX_AGE;
    for (const [id, clip] of clips) if (clip.at < cutoff) clips.delete(id);
    for (const [key, incident] of incidents) if (incident.at < cutoff) incidents.delete(key);
    for (const [id, incident] of latest) if (incident.at < cutoff) latest.delete(id);
  }
  async function post(url, body, json, label) {
    try {
      const response = await fetchImpl(url, {
        method: 'POST', body: json ? JSON.stringify(body) : body,
        ...(json ? {headers:{'Content-Type':'application/json'}} : {}), redirect:'error',
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) { logger.warn('[VOICE EVIDENCE] ' + label + ' failed HTTP ' + response.status); return false; }
      logger.log('[VOICE EVIDENCE] ' + label + ' delivered');
      return true;
    } catch (_) { logger.warn('[VOICE EVIDENCE] ' + label + ' delivery failed'); return false; }
  }
  function payload(incident, recordingStatus) {
    return {
      allowed_mentions:{parse:[]},
      embeds:[{title:'🎙️ ' + incident.kind, color:0xE74C3C, fields:[
        {name:'Player',value:incident.username,inline:true},
        {name:'Steam ID',value:incident.steamId,inline:true},
        {name:'Transcript (automated, unverified)',value:incident.transcript.slice(0,1024),inline:false},
        {name:'Recording',value:recordingStatus,inline:false}
      ],footer:{text:'5Heads Arena | Voice Evidence'},timestamp:new Date(incident.at).toISOString()}]
    };
  }
  async function attach(incident, clip) {
    if (!audioDestination || incident.audioPending || incident.audioSent || !clip ||
        Math.abs(incident.at-clip.at) > CLIP_MATCH_WINDOW) return;
    // Legacy recording messages have no event ID. Never guess between multiple
    // nearby offences by the same player; the transcript is still delivered.
    const candidates = [...incidents.values()].filter(x=>x.steamId===incident.steamId && Math.abs(x.at-clip.at)<=CLIP_MATCH_WINDOW);
    if (candidates.length !== 1 || candidates[0] !== incident) {
      logger.warn('[VOICE EVIDENCE] Ambiguous recording reference; not attached');return;
    }
    if (!clipDir) {logger.warn('[VOICE EVIDENCE] Recording path received but no local clip directory configured');return;}
    incident.audioPending = true;
    try {
      // A path from the game server is not proof that its bytes exist on Railway.
      // Only open files within the explicitly configured clip directory.
      const root = await fs.realpath(clipDir);
      const candidate = await fs.realpath(path.resolve(root,clip.path));
      const rel = path.relative(root,candidate);
      const ext = path.extname(candidate).toLowerCase();
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !AUDIO_TYPES[ext]) throw Error('Outside clip directory or unsupported format');
      const stat = await fs.stat(candidate);
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_AUDIO) throw Error('Invalid clip size');
      const bytes = await fs.readFile(candidate);
      if (bytes.length > MAX_AUDIO) throw Error('Invalid clip size');
      const form = new FormData();
      form.append('payload_json',JSON.stringify(payload(incident,'Attached — matched by player and time; review against transcript.')));
      form.append('files[0]',new Blob([bytes],{type:AUDIO_TYPES[ext]}),'voice-'+incident.steamId+ext);
      if (await post(audioDestination,form,false,'Recording')) {
        incident.audioSent = true;
        if(clips.get(incident.steamId)===clip) clips.delete(incident.steamId);
      }
    } catch (_) {logger.warn('[VOICE EVIDENCE] Recording unavailable on Railway; file must be transferred from the game server');}
    finally {incident.audioPending = false;}
  }
  async function report({steamId,username,transcript,kind='Voice moderation flag'}) {
    steamId=String(steamId);
    if(!VALID_ID.test(steamId) || !String(transcript||'').trim()) return false;
    prune();
    const clean=String(transcript).trim().slice(0,1024);
    const key=steamId+'\n'+clean.toLowerCase();
    let incident=incidents.get(key);
    if(!incident) {
      incident={steamId,username:String(username||'Unknown').replace(/[\r\n]/g,' ').slice(0,128),transcript:clean,kind,at:now(),sent:new Set(),pending:false};
      incidents.set(key,incident);
    }
    latest.set(steamId,incident);
    if(!destinations.length){logger.warn('[VOICE EVIDENCE] No private Discord voice webhook configured');return false;}
    if(incident.pending)return false;
    incident.pending=true;
    try {
      const clip=clips.get(steamId);
      // Always deliver the transcript, even when the audio file is unavailable.
      for(const url of destinations) if(!incident.sent.has(url)) {
        const status=audioDestination?'Audio not attached to this message; a separate recording follows if available.':'Recording webhook not configured.';
        if(await post(url,payload(incident,status),true,'Transcript')) incident.sent.add(url);
      }
      await attach(incident,clip);
      return incident.sent.size>0;
    } finally {incident.pending=false;}
  }
  async function registerClip(steamId,clipPath) {
    steamId=String(steamId);
    if(!VALID_ID.test(steamId) || !clipPath || String(clipPath).length>1024)return;
    prune();
    const clip={path:String(clipPath),at:now()};
    clips.set(steamId,clip);
    const incident=latest.get(steamId);
    if(incident)await attach(incident,clip);
  }
  return {report,registerClip};
}
module.exports={makeVoiceEvidenceReporter,validWebhook};
