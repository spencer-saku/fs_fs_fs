// The voice: loads Phonon once, synthesizes sentences ahead of time, plays one on request.
import { PhononTTS } from './vendor/phonon-tts/index.js';

const ctx = new AudioContext();
const clips = new Map(); // "voice|id" -> { chunks, done, listeners, stream }
const voicesAdded = new Map(); // voice name -> Promise (catalog voices are fetched once)
let loading = null, sampleRate = 24000;
let gen = 0, current = null;
const voiceState = { state: 'idle', files: {}, message: '' }; // so the menu can show download progress when it opens

const tell = msg => chrome.runtime.sendMessage({ ...msg, to: 'tab' }).catch(() => {});
const errText = e => String(e?.message || e);

function load() {
  if (!loading) Object.assign(voiceState, { state: 'loading', message: '' });
  loading ??= PhononTTS.load({
    lang: 'en',
    onProgress: p => {
      voiceState.files[p.file] = { loaded: p.loaded, total: p.total, cached: p.cached };
      tell({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total, cached: p.cached });
    },
  }).then(tts => {
    sampleRate = tts.sampleRate || 24000;
    voiceState.state = 'ready';
    tell({ type: 'ready', device: tts.device, threads: tts.threads, voices: tts.voices });
    return tts;
  }, e => {
    loading = null; // a later message retries
    Object.assign(voiceState, { state: 'error', message: errText(e) });
    tell({ type: 'error', message: errText(e) });
    throw e;
  });
  return loading;
}

// Makes sure a catalog voice is loaded into the model before it's used.
async function useVoice(tts, voice, url, custom) {
  if (!voice || tts.voices.includes(voice) && !voicesAdded.has(voice)) return voice || undefined;
  if (!voicesAdded.has(voice)) {
    if (!url && !custom) return undefined;
    // (one that comes with the extension is read here: the voice engine can only cache files from the web)
    const source = custom ? customVoiceBytes(voice) : url.startsWith('chrome-extension:') ? fetch(url).then(r => r.arrayBuffer()) : Promise.resolve(url);
    voicesAdded.set(voice, source.then(src => tts.addVoice(voice, src)).catch(e => { voicesAdded.delete(voice); throw e; }));
  }
  await voicesAdded.get(voice);
  return voice;
}

// A voice file you added lives in the extension's storage; the service worker reads it for us.
async function customVoiceBytes(name) {
  const reply = await chrome.runtime.sendMessage({ to: 'sw', type: 'voiceData', name });
  if (!reply?.b64) throw new Error(`voice file "${name}" not found`);
  const bin = atob(reply.b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Starts generating a sentence (once per voice) and keeps its audio for replays.
function synth(id, text, voice, voiceUrl, custom) {
  const key = `${voice || ''}|${id}`;
  let clip = clips.get(key);
  if (clip) return clip;
  clip = { chunks: [], done: false, listeners: new Set(), stream: null, cancelled: false };
  clips.set(key, clip);
  if (clips.size > 70) for (const k of clips.keys()) if (!k.includes('|lead-')) { clips.delete(k); break; } // (her little lead-ins are kept)
  (async () => {
    try {
      const tts = await load();
      const v = await useVoice(tts, voice, voiceUrl, custom);
      if (clip.cancelled) throw null; // dropped before it started
      clip.stream = tts.stream(text, v ? { voice: v } : {});
      for await (const chunk of clip.stream) {
        clip.chunks.push(chunk);
        clip.listeners.forEach(f => f(chunk));
      }
    } catch (e) {
      if (e !== null && !clip.cancelled) tell({ type: 'error', message: errText(e) });
    }
    clip.done = true;
    clip.listeners.forEach(f => f(null));
  })();
  return clip;
}

// ---------- Focus music (loaded the first time the menu or the shortcut asks for it) ----------
let music = null, musicReady = null;
function getMusic() {
  musicReady ??= import('./music.js').then(m => {
    music = globalThis.saviMusic = new m.Music(ctx, msg => chrome.runtime.sendMessage({ ...msg, to: 'menu' }).catch(() => {}));
    if (speakingNow) music.talking('savi', true);
    return music;
  }).catch(e => { musicReady = null; throw e; });
  return musicReady;
}
// Whose turn it is. This page hears you first, so it handles Savi's side itself:
//   a sound       she dips while the words are checked, and carries on if there weren't any
//   real words    she stops, and the Spawn tab is told where, so she can pick up from there later
let yourTurn = false, dipped = false, overAt = 0; // overAt: when the sound over her began
function takeTurns(msg) {
  if (msg.type === 'sound') { overAt = msg.on ? ctx.currentTime : msg.still ? overAt : 0; dip(msg.on); }
  if (msg.type === 'user-speaking') { yourTurn = true; msg.cut = cutIn(); }
  if (msg.type === 'dictation') yourTurn = ['listening', 'waiting', 'transcribing'].includes(msg.state);
}
// Your side of "Dim while talking": from when your voice is heard until your words are being written down.
function youTalking(msg) {
  if (!music) return;
  if (msg.type === 'user-speaking' || (msg.type === 'dictation' && msg.state === 'listening')) music.talking('you', true);
  else if (msg.type === 'dictation' || msg.type === 'dictated' || msg.type === 'discarded') music.talking('you', false);
}

let speakingNow = false, spokeAt = -1e9;
function speaking(on) { if (on !== speakingNow) { speakingNow = on; spokeAt = performance.now(); music?.talking('savi', on); tell({ type: 'speaking', on }); } }
const saviTalking = () => speakingNow || performance.now() - spokeAt < 800; // (the gap between two sentences counts)
const said = []; // her last two sentences, to tell her voice in your speakers from yours

function stopAudio() {
  gen++;
  speaking(false);
  const c = current;
  current = null;
  if (!c) return;
  c.clip.listeners.delete(c.onChunk);
  clearTimeout(c.endTimer); clearTimeout(c.leadTimer);
  const t = ctx.currentTime; // a very short fade, so it doesn't click
  c.gain.gain.cancelScheduledValues(t);
  c.gain.gain.setTargetAtTime(0, t, 0.02);
  c.sources.forEach(s => { try { s.stop(t + 0.1); } catch {} });
}

// ---------- Talking over her ----------
const DIPPED = 0.28;
function dip(on) {
  dipped = on;
  current?.gain.gain.setTargetAtTime(on ? DIPPED : 1, ctx.currentTime, on ? 0.05 : 0.2);
}
/** Stops her where she is. Returns { id, at }: which sentence, and how many seconds in to pick it up from. */
function cutIn() {
  const c = current, when = overAt ? Math.max(overAt, ctx.currentTime - 4) : ctx.currentTime;
  overAt = 0; dipped = false;
  if (!c) return null;
  stopAudio();
  if (String(c.id).startsWith('preview-')) return null;
  if (!c.parts.length || c.parts[0].t > when) return { id: c.id, at: c.from, fresh: !c.sources.length }; // she hadn't got to it yet
  const part = c.parts.findLast(p => p.t <= when) || c.parts[0];
  const at = Math.max(c.from, part.at + Math.min(part.dur, Math.max(0, when - part.t)));
  const pcm = joined(c.clip.chunks), done = c.clip.done && pcm.length / sampleRate - at < 0.35;
  return { id: c.id, at: done ? 0 : lastBreath(pcm, at), done };
}
function joined(chunks) {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let i = 0;
  for (const c of chunks) { out.set(c, i); i += c.length; }
  return out;
}
/** The end of the last small gap in her speech before `at`, so she starts again on a whole word. */
function lastBreath(pcm, at) {
  const n = Math.round(sampleRate * 0.02), end = Math.min(Math.floor((at * sampleRate) / n), Math.floor(pcm.length / n));
  const loud = i => { let sum = 0; for (let j = i * n; j < (i + 1) * n; j++) sum += pcm[j] * pcm[j]; return sum / n > 6e-5; }; // about -42 dB
  let quiet = 0;
  for (let i = end - 1; i >= 0 && end - i < 200; i--) { // up to 4 s back
    if (!loud(i)) quiet++;
    else { if (quiet >= 3) return Math.max(0, ((i + 1 + quiet) * n) / sampleRate - 0.03); quiet = 0; }
  }
  return end < 200 ? 0 : at - 0.5; // no gap: from the top if it's close, otherwise a little before
}
/** Cuts the silence off both ends of a lead-in, so "um," runs into what follows. */
function trimmed(pcm) {
  let a = 0, b = pcm.length;
  while (a < b && Math.abs(pcm[a]) < 0.01) a++;
  while (b > a && Math.abs(pcm[b - 1]) < 0.01) b--;
  const pad = Math.round(sampleRate * 0.03);
  return pcm.slice(Math.max(0, a - pad), Math.min(pcm.length, b + pad));
}

// How loud each 50 ms of her speech is, 0..1, so the toolbar orb can move with her voice.
const HOP_MS = 50;
function loudness(pcm) {
  const n = Math.round((sampleRate * HOP_MS) / 1000), out = [];
  for (let i = 0; i < pcm.length; i += n) {
    let sum = 0;
    const end = Math.min(pcm.length, i + n);
    for (let j = i; j < end; j++) sum += pcm[j] * pcm[j];
    const db = 10 * Math.log10(sum / (end - i) + 1e-12); // about -45 in the gaps, -15 on a strong vowel
    out.push(Math.round(Math.max(0, Math.min(1, (db + 42) / 27)) * 100) / 100);
  }
  return out;
}
const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
if (calm) {
  const say = () => tell({ type: 'motion', reduce: calm.matches });
  say();
  calm.addEventListener('change', say);
}

/** `from`: start this many seconds in. `lead`: { id, text }, a little word to say first ("um,"). */
function play({ id, text, voice, voiceUrl, custom, from = 0, lead }) {
  stopAudio();
  if (yourTurn && !String(id).startsWith('preview-')) return tell({ type: 'held', id }); // (a preview you clicked is fine)
  const my = gen, clip = synth(id, text, voice, voiceUrl, custom);
  const gain = ctx.createGain();
  gain.gain.value = dipped ? DIPPED : 1;
  gain.connect(ctx.destination);
  const cur = current = { id, clip, gain, from, sources: [], parts: [], at: 0, endTimer: 0, leadTimer: 0, onChunk: null };
  if (said.at(-1) !== text) said.push(text);
  if (said.length > 2) said.shift();
  if (ctx.state !== 'running') ctx.resume();
  function sound(pcm) {
    if (!cur.sources.length) { tell({ type: 'started', id }); speaking(true); }
    const buf = ctx.createBuffer(1, pcm.length, sampleRate);
    buf.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    cur.at = Math.max(cur.at, ctx.currentTime + 0.02);
    const t = cur.at;
    src.start(t); // chunks play back to back
    tell({ type: 'savi-voice', at: Date.now() + (t - ctx.currentTime) * 1000, hop: HOP_MS, v: loudness(pcm) });
    cur.at += buf.duration;
    cur.sources.push(src);
    return { t, dur: buf.duration };
  }
  let read = 0; // samples of this sentence gone by, played or skipped
  cur.onChunk = chunk => {
    if (my !== gen) return;
    if (chunk === null) { // generation finished: report when the last chunk has played
      const left = Math.max(0, cur.at - ctx.currentTime);
      cur.endTimer = setTimeout(() => {
        if (my === gen) { current = null; speaking(false); tell({ type: 'ended', id }); }
      }, left * 1000 + 30);
      return;
    }
    const skip = Math.min(chunk.length, Math.max(0, Math.round(from * sampleRate) - read)), at = (read + skip) / sampleRate;
    read += chunk.length;
    if (skip < chunk.length) cur.parts.push({ at, ...sound(skip ? chunk.slice(skip) : chunk) });
  };
  const begin = () => {
    if (my !== gen) return;
    clip.chunks.forEach(cur.onChunk);
    if (clip.done) cur.onChunk(null);
    else clip.listeners.add(cur.onChunk);
  };
  if (!lead) return begin();
  const word = synth(lead.id, lead.text, voice, voiceUrl, custom);
  let gone = false;
  const go = () => {
    if (gone || my !== gen) return;
    gone = true;
    clearTimeout(cur.leadTimer);
    const pcm = word.done ? trimmed(joined(word.chunks)) : [];
    if (pcm.length) { sound(pcm); cur.at += 0.12 + Math.random() * 0.16; } // a beat, never quite the same
    begin();
  };
  if (word.done) go();
  else { word.listeners.add(c => { if (c === null) go(); }); cur.leadTimer = setTimeout(go, 900); } // not ready in time: just carry on
}

// Two soft notes when the voice finishes downloading.
function chime() {
  if (ctx.state !== 'running') ctx.resume();
  [660, 990].forEach((hz, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.12;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.3);
  });
}

// ---------- Dictation (loaded only when you turn it on in the menu) ----------
let dictationReady = null;
const sttState = { engines: {}, mic: null };
function tellStt(msg) { // remember dictation status so the menu can ask for it, then pass it on
  if (msg.type === 'mic-live' || msg.type === 'mic-room') return void chrome.runtime.sendMessage({ ...msg, to: 'menu' }).catch(() => {});
  if (msg.type === 'stt-progress') sttState.engines[msg.engine] = { state: 'loading', loaded: msg.loaded, total: msg.total, file: msg.file };
  if (msg.type === 'stt-ready') sttState.engines[msg.engine] = { state: 'ready' };
  if (msg.type === 'stt-error') sttState.engines[msg.engine] = { state: 'error', message: msg.message };
  if (msg.type === 'dictation') sttState.mic = { state: msg.state, message: msg.message };
  takeTurns(msg);
  if (msg.type === 'sound') return;
  youTalking(msg);
  tell(msg);
}
function getDictation() {
  dictationReady ??= import('./stt.bundle.js').then(m => {
    const d = globalThis.saviDictation = new m.Dictation(tellStt);
    d.saviTalking = saviTalking;
    d.saying = () => (saviTalking() ? said.join(' ') : '');
    d.onCapture = what => tell({ type: 'capture', what }); // "grab this", "stop filming"…
    Object.assign(d.taker, capturing);
    return d;
  })
    .catch(e => { dictationReady = null; tell({ type: 'stt-error', message: errText(e) }); throw e; });
  return dictationReady;
}

// ---------- Momentos: filming and recording the Spawn tab (loaded the first time) ----------
let recorder = null, micId = '';
const capturing = { capture: null, waiting: 0 }; // what dictation needs to know: is something running, is something waiting to be sent?
const toHub = msg => chrome.runtime.sendMessage({ ...msg, to: 'sw' }).catch(() => {});
function getRecorder() {
  recorder ??= import('./capture.js').then(m => new m.Capture(ctx, { tell: toHub, level: l => toHub({ type: 'momentos-level', ...l }), mic: () => micId }))
    .catch(e => { recorder = null; throw e; });
  return recorder;
}
async function capture(msg) {
  try {
    const r = await getRecorder();
    switch (msg.do) {
      case 'pick': return await r.pick(msg);
      case 'sound': return await r.sound(msg);
      case 'film': return await r.film(msg);
      case 'stop': return await r.stop(msg.cutAt);
      case 'cancel': return r.cancel();
      case 'export': { // a copy for your Downloads folder
        const [item, file] = await Promise.all([MOMENTOS.get(msg.id), MOMENTOS.file(msg.id)]);
        if (!item || !file) return;
        const url = URL.createObjectURL(file);
        setTimeout(() => URL.revokeObjectURL(url), 120e3);
        return void toHub({ type: 'momentos-export', url, name: item.name });
      }
    }
  } catch (e) {
    (await recorder)?.cancel();
    toHub({ type: 'momentos-failed', message: e?.name === 'NotAllowedError' ? 'the microphone isn\'t allowed yet' : errText(e) });
  }
}

async function applySettings(settings) {
  const d = settings?.dictation;
  micId = d?.mic?.id || '';
  if (!d || (d.mode === 'off' && !dictationReady)) return;
  (await getDictation()).configure({ ...d, momentos: settings.momentos }, { active: settings.active !== false, models: settings.models || {} });
}
chrome.runtime.sendMessage({ to: 'sw', type: 'getSettings' }).then(r => applySettings(r?.settings)).catch(() => {});

chrome.runtime.onMessage.addListener(msg => {
  if (msg?.to !== 'offscreen') return;
  switch (msg.type) {
    case 'settings': applySettings(msg.settings); break;
    case 'ptt': dictationReady?.then(d => (msg.down ? d.pttDown() : d.pttUp())); break;
    case 'stt-load': getDictation().then(d => d.loadEngine(msg.engine)).catch(() => {}); break;
    case 'stt-status': tell({ type: 'stt-state', ...sttState }); break;
    case 'mic-watch': // the menu is showing the live level (it asks every second)
      getDictation().then(d => d.watch()).catch(() => {}); break;
    case 'mic-measure': getDictation().then(d => d.measure()).catch(() => {}); break;
    case 'voice-status': tell({ type: 'voice-state', ...voiceState }); break;
    case 'warm': load().catch(() => {}); break;
    case 'prepare': synth(msg.id, msg.text, msg.voice, msg.voiceUrl, msg.custom); break;
    case 'play': play(msg); break;
    case 'stop': stopAudio(); break;
    case 'drop': // stop, and throw away sentences that haven't finished generating
      stopAudio();
      for (const [key, clip] of clips) if (!clip.done) { clip.cancelled = true; clip.stream?.cancel(); clips.delete(key); }
      break;
    case 'chime': chime(); break;
    case 'capture': capture(msg); break;
    case 'capture-state': {
      const c = msg.capture, phase = c && ['aim', 'pick', 'film', 'sound'].includes(c.phase) ? c.phase : null;
      Object.assign(capturing, { capture: phase && { phase, mic: !!c.mic }, waiting: msg.waiting });
      dictationReady?.then(t => Object.assign(t.taker, capturing));
      break;
    }
    case 'music': getMusic().then(m => m.handle(msg)).catch(e => console.warn('[fs_fs_fs] music', e)); break;
  }
});
