// Records films and sounds of the Spawn tab, in the hidden page. The service worker says when, and gives the key to the tab.
import { tidyWebm } from './webm.js';

const DB = globalThis.MOMENTOS;
const LONGEST = 30 * 60e3;       // it stops by itself after this
const SOUND_MAX = 45 * 1048576;  // Spawn takes sounds up to 50 MB
const FILM_SIDE = 1920;          // no bigger than this
const even = n => Math.round(n / 2) * 2; // (video comes in pairs of pixels)
const up = n => Math.ceil(n / 2 - 1e-6) * 2, down = n => Math.floor(n / 2 + 1e-6) * 2; // …and the film stays inside what you drew, never a pixel outside

export class Capture {
  /** tell(msg): to the service worker. level(msg): the live loudness, for the tab to draw. */
  constructor(ctx, { tell, level, mic }) { Object.assign(this, { ctx, tell, level, micOf: mic }); this.now = null; this.open = {}; }

  // ---------- Where the sound and picture come from ----------
  async tab(streamId, view) {
    const same = { chromeMediaSource: 'tab', chromeMediaSourceId: streamId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: same },
      ...(view ? { video: { mandatory: { ...same, minWidth: view.w, maxWidth: view.w, minHeight: view.h, maxHeight: view.h, maxFrameRate: 30 } } } : {}) });
    stream.getTracks()[0].addEventListener('ended', () => { if (this.open.tab === stream) this.stop(); }); // the tab closed: keep what there is
    this.open.tab = stream;
    this.open.game = this.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    this.open.game.connect(this.ctx.destination); // capturing a tab mutes it: play it on, so you still hear your game
    if (this.ctx.state !== 'running') this.ctx.resume();
    return stream;
  }
  async voice() {
    // as it is: noise suppression would throw away a whoosh or a hum. Echo cancelling keeps the game out of your mic.
    const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false }, id = this.micOf?.();
    this.open.mic = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio })
      .catch(e => { if (!id || e.name === 'NotAllowedError') throw e; return navigator.mediaDevices.getUserMedia({ audio }); });
    this.open.you = this.ctx.createMediaStreamSource(this.open.mic);
    if (this.ctx.state !== 'running') this.ctx.resume();
  }
  close() {
    clearInterval(this.meter); clearTimeout(this.limit);
    const { tab, mic, game, you } = this.open;
    this.open = {};
    game?.disconnect(); you?.disconnect();
    [tab, mic].forEach(s => s?.getTracks().forEach(t => t.stop()));
  }
  /** Tells the tab how loud things are, about 12 times a second. */
  watch() {
    clearInterval(this.meter);
    const tap = node => { if (!node) return null; const a = this.ctx.createAnalyser(); a.fftSize = 2048; node.connect(a); return a; };
    const game = tap(this.open.game), you = tap(this.open.you), buf = new Float32Array(2048);
    const loud = a => { if (!a) return null; a.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v; return Math.round(Math.max(0, Math.min(1, (10 * Math.log10(sum / buf.length + 1e-12) + 58) / 48)) * 100) / 100; };
    this.meter = setInterval(() => this.level({ mic: loud(you), game: loud(game) }), 80);
  }

  // ---------- "Record what?" ----------
  async pick({ streamId }) {
    this.close();
    this.now = { phase: 'pick' };
    await Promise.allSettled([this.voice(), streamId ? this.tab(streamId) : null]);
    if (this.now?.phase === 'pick') this.watch(); else if (!this.now) this.close(); // (you were quicker than the mic)
  }

  // ---------- Film ----------
  async film({ streamId, rect, view }) {
    this.close();
    // the tab is scaled so the part you picked comes out sharp, but no bigger than 1920 along its longer side
    const k = Math.min(view.dpr || 1, FILM_SIDE / Math.max(rect.w, rect.h)), size = { w: even(view.w * k), h: even(view.h * k) };
    const stream = await this.tab(streamId, size);
    const track = stream.getVideoTracks()[0], frames = new MediaStreamTrackProcessor({ track }), out = new MediaStreamTrackGenerator({ kind: 'video' });
    const now = this.now = { phase: 'film', parts: [], thumb: '', n: 0, w: Math.max(2, down((rect.x + rect.w) * k) - up(rect.x * k)), h: Math.max(2, down((rect.y + rect.h) * k) - up(rect.y * k)) };
    const crop = new TransformStream({ transform: (f, to) => {
      const s = f.displayWidth / view.w, w = Math.min(now.w, f.codedWidth & ~1), h = Math.min(now.h, f.codedHeight & ~1);
      const x = Math.min(up(rect.x * s), f.codedWidth - w) & ~1, y = Math.min(up(rect.y * s), f.codedHeight - h) & ~1;
      const part = new VideoFrame(f, { visibleRect: { x, y, width: w, height: h }, displayWidth: w, displayHeight: h });
      f.close();
      if (now.n === 0 || now.n === 20) now.thumb = createImageBitmap(part).then(p => DB.thumb(p, w, h)).catch(() => '');
      now.n++;
      to.enqueue(part);
    } });
    frames.readable.pipeThrough(crop).pipeTo(out.writable).catch(() => {});
    const rec = now.rec = new MediaRecorder(new MediaStream([out, ...stream.getAudioTracks()]), {
      mimeType: ['video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)),
      videoBitsPerSecond: Math.round(Math.min(9e6, Math.max(1.8e6, now.w * now.h * 30 * 0.13))), audioBitsPerSecond: 128e3 });
    rec.ondataavailable = e => { if (e.data.size) now.parts.push(e.data); };
    await new Promise((ok, no) => { rec.onstart = ok; rec.onerror = e => no(e.error || new Error('could not record')); rec.start(1000); });
    this.begun();
  }

  // ---------- Sound ----------
  async sound({ from, streamId }) {
    if (from !== 'mic' && !this.open.game) { if (!streamId) throw new Error('no sound from the game'); await this.tab(streamId); }
    if (from !== 'game' && !this.open.you) await this.voice();
    if (from === 'game') { this.open.you?.disconnect(); this.open.mic?.getTracks().forEach(t => t.stop()); this.open.you = this.open.mic = null; }
    if (from === 'mic') { this.open.game?.disconnect(); this.open.tab?.getTracks().forEach(t => t.stop()); this.open.game = this.open.tab = null; }
    this.loaded ??= this.ctx.audioWorklet.addModule('pcm-worklet.js');
    await this.loaded;
    const node = new AudioWorkletNode(this.ctx, 'fs-pcm', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
    const now = this.now = { phase: 'sound', from, node, blocks: [] };
    node.port.onmessage = e => now.blocks.push(e.data);
    this.open.game?.connect(node); this.open.you?.connect(node);
    this.watch();
    this.begun();
  }

  begun() {
    this.now.at = Date.now();
    this.limit = setTimeout(() => this.stop(), LONGEST);
    this.tell({ type: 'momentos-started', phase: this.now.phase, from: this.now.from, at: this.now.at });
  }

  /** Stops, cuts off the end from `cutAt` (when you began to say "stop filming"), and saves it. */
  async stop(cutAt) {
    const now = this.now;
    if (!now || now.phase === 'pick') return this.cancel();
    this.now = null;
    const secs = Math.max(0.5, ((cutAt || Date.now()) - now.at) / 1000);
    try {
      let item, blob;
      if (now.phase === 'film') {
        await new Promise(ok => { now.rec.onstop = ok; now.rec.state === 'inactive' ? ok() : now.rec.stop(); });
        this.close();
        const film = await tidyWebm(new Blob(now.parts, { type: 'video/webm' }), cutAt ? secs : Infinity);
        blob = film.blob;
        item = { kind: 'film', from: 'game', at: now.at, secs: film.secs, w: now.w, h: now.h, thumb: await now.thumb };
      } else {
        await new Promise(r => setTimeout(r, 110)); // the last block
        now.node.port.postMessage('stop');
        this.close();
        const made = wav(now.blocks, this.ctx.sampleRate, secs, now.from === 'mic');
        blob = made.blob;
        item = { kind: 'sound', from: now.from, at: now.at, secs: made.secs, peaks: made.peaks };
      }
      this.tell({ type: 'momentos-saved', item: await DB.add(item, blob) });
    } catch (e) {
      this.close();
      this.tell({ type: 'momentos-failed', message: String(e?.message || e) });
    }
  }
  cancel() { this.now = null; this.close(); }
}

/** 16-bit WAV: every browser and game engine can play it. Longer ones are saved at a lower rate, to stay under Spawn's limit. */
export function wav(blocks, rate, secs, mono) {
  const total = Math.min(blocks.reduce((n, b) => n + b[0].length, 0), Math.round(secs * rate));
  let step = 1, ch = mono ? 1 : 2;
  while ((total / step) * ch * 2 > SOUND_MAX) if (ch === 2) ch = 1; else if (step < 3) step++; else break; // stereo, mono, then half and a third of the rate
  const n = Math.floor(total / step), out = new Int16Array(n * ch), bars = 48, peaks = new Array(bars).fill(0);
  let i = 0, at = 0, sumL = 0, sumR = 0, k = 0;
  done: for (const [l, r] of blocks) for (let j = 0; j < l.length; j++) {
    if (at >= total || i >= n) break done;
    sumL += l[j]; sumR += r[j]; at++;
    if (++k < step) continue;
    const a = sumL / k, b = sumR / k;
    if (ch === 2) { out[i * 2] = clip(a); out[i * 2 + 1] = clip(b); } else out[i] = clip((a + b) / 2);
    const p = Math.floor((i / n) * bars), v = Math.max(Math.abs(a), Math.abs(b));
    if (v > peaks[p]) peaks[p] = v;
    i++; k = sumL = sumR = 0;
  }
  const head = new DataView(new ArrayBuffer(44)), text = (o, s) => [...s].forEach((c, x) => head.setUint8(o + x, c.charCodeAt(0))), hz = Math.round(rate / step), len = out.byteLength;
  text(0, 'RIFF'); head.setUint32(4, 36 + len, true); text(8, 'WAVEfmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, ch, true);
  head.setUint32(24, hz, true); head.setUint32(28, hz * ch * 2, true); head.setUint16(32, ch * 2, true); head.setUint16(34, 16, true); text(36, 'data'); head.setUint32(40, len, true);
  const top = Math.max(0.05, ...peaks);
  return { blob: new Blob([head, out], { type: 'audio/wav' }), secs: n / hz, peaks: peaks.map(v => Math.round((v / top) * 100) / 100), hz, ch };
}
const clip = v => Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
