// The focus music player. It runs in the extension's hidden page, so music keeps playing when the menu closes.
// Bundled loops are decoded into memory, which makes them loop with no gap; longer songs and your own files stream
// from disk. Every track has its own loop switch: on, it repeats for ever; off, it plays on to the next. Music dims while Savi or you are talking.
import * as DB from './music-db.js';

const DIMMED = 0.18;           // about 15 dB down: still there, out of the way
const FADE = 0.25;             // seconds, on play, pause and track changes
const TALK_LIMIT = 90000;      // never stay dimmed forever if an "I stopped talking" message goes missing
const loudness = vol => Math.pow(vol / 100, 1.6); // so the slider feels even to the ear

export class Music {
  constructor(ctx, tell) {
    this.ctx = ctx;
    this.tell = tell;
    this.vol = 60; this.dimOn = true; this.hidden = [];
    this.loops = {};           // the loop switches you've changed: track id -> on/off
    this.tracks = []; this.curId = null;
    this.playing = false; this.loading = false; this.error = '';
    this.pos = 0;              // where to resume from while paused
    this.voice = null;         // what is sounding now
    this.token = 0;            // a newer request cancels an older one still loading
    this.talkers = new Set(); this.talkTimers = {};
    this.volume = ctx.createGain(); this.dimmer = ctx.createGain();
    this.volume.connect(this.dimmer).connect(ctx.destination);
    this.ready = this.init();
  }

  async init() {
    this.bundled = (await (await fetch('music/tracks.json')).json()).tracks.map(t => ({ ...t, dur: t.loopSamples ? t.loopSamples / 48000 : t.dur }));
    const s = await DB.getState().catch(() => null);
    if (s) { this.vol = s.vol ?? this.vol; this.dimOn = s.dimOn ?? true; this.hidden = s.hidden || []; this.loops = s.loops || {}; this.curId = s.curId ?? null; }
    this.volume.gain.value = loudness(this.vol);
    await this.refresh();
  }
  async refresh() {
    const own = await DB.ownTracks().catch(() => []);
    this.tracks = [...this.bundled.filter(t => !this.hidden.includes(t.id)), ...own.map(t => ({ ...t, own: true }))];
    if (!this.tracks.some(t => t.id === this.curId)) this.curId = this.tracks[0]?.id ?? null;
  }
  save() { DB.setState({ vol: this.vol, dimOn: this.dimOn, hidden: this.hidden, loops: this.loops, curId: this.curId }).catch(e => console.warn('[fs_fs_fs] music', e)); }

  looping(t) { return this.loops[t.id] ?? !!t.loop; } // the ambient ones start on
  get track() { return this.tracks.find(t => t.id === this.curId); }
  position() {
    const v = this.voice;
    if (!v) return this.pos;
    if (v.el) return v.el.currentTime;
    return Math.max(0, this.ctx.currentTime - v.t0 + v.from) % v.len;
  }
  report() {
    const t = this.track;
    this.tell({ type: 'music-state', playing: this.playing, loading: this.loading, error: this.error, curId: this.curId,
      pos: this.position(), dur: (this.voice?.el?.duration || t?.dur) || 0, vol: this.vol, dimOn: this.dimOn, removed: this.hidden.length,
      tracks: this.tracks.map(t => ({ id: t.id, title: t.title, dur: t.dur, loop: this.looping(t), own: !!t.own })) });
  }

  // ---------- Playing ----------
  silence() { // fade out whatever is sounding and let it go
    const v = this.voice;
    this.voice = null;
    if (!v) return;
    const g = v.gain.gain, now = this.ctx.currentTime, was = g.value;
    g.cancelScheduledValues(now); // it may still be fading in
    g.setValueAtTime(was, now);
    g.linearRampToValueAtTime(0, now + FADE);
    setTimeout(() => {
      if (v.el) { v.el.onended = v.el.onerror = null; v.el.pause(); v.el.removeAttribute('src'); v.el.load(); if (v.url) URL.revokeObjectURL(v.url); }
      else { v.src.onended = null; try { v.src.stop(); } catch {} v.src.buffer = v.buf = null; }
      v.gain.disconnect();
    }, FADE * 1000 + 50);
  }
  async sound(from) {
    const t = this.track, my = ++this.token;
    this.silence();
    this.error = '';
    if (!t) { this.playing = false; return this.report(); }
    this.playing = true; this.loading = true; this.pos = from;
    this.report();
    try {
      if (this.ctx.state !== 'running') this.ctx.resume();
      const gain = this.ctx.createGain(), level = Math.pow(10, (t.gainDb || 0) / 20);
      let v;
      if (t.loop && !t.own) {
        const buf = await this.ctx.decodeAudioData(await (await fetch(t.file)).arrayBuffer());
        if (my !== this.token) return;
        const len = Math.min(buf.duration, t.dur);
        v = { gain, len, buf };
        this.spin(v, from);
      } else {
        const file = t.own ? await DB.audioFile(t.id) : null;
        if (my !== this.token) return;
        if (t.own && !file) throw new Error('the file is missing');
        const url = file ? URL.createObjectURL(file) : null, el = new Audio(url || t.file);
        v = { el, url, gain };
        this.ctx.createMediaElementSource(el).connect(gain);
        el.loop = this.looping(t);
        if (from) el.currentTime = from;
        try { await el.play(); } catch (e) { if (url) URL.revokeObjectURL(url); throw e; }
        if (my !== this.token) { el.pause(); if (url) URL.revokeObjectURL(url); return; }
        el.onended = () => { if (this.voice === v) this.next(); };
        el.onerror = () => { if (this.voice === v) this.fail(new Error('stopped unexpectedly')); };
      }
      gain.connect(this.volume);
      gain.gain.setValueAtTime(0, this.ctx.currentTime);
      gain.gain.linearRampToValueAtTime(level, this.ctx.currentTime + FADE);
      this.voice = v;
      this.loading = false;
    } catch (e) {
      if (my !== this.token) return;
      return this.fail(e);
    }
    this.report();
  }
  spin(v, from) { // start a track that's in memory at this spot
    const src = this.ctx.createBufferSource();
    Object.assign(src, { buffer: v.buf, loop: this.looping(this.track), loopStart: 0, loopEnd: v.len });
    src.connect(v.gain);
    Object.assign(v, { src, from: from % v.len, t0: this.ctx.currentTime });
    src.onended = () => { if (this.voice === v && v.src === src) this.next(); }; // (only when it isn't looping)
    src.start(0, v.from);
  }
  setLoop(id, on) {
    const t = this.tracks.find(x => x.id === id);
    if (!t) return this.report();
    this.loops[id] = !!on;
    if (id === this.curId && this.voice) { // right away: this time round is the last, or it isn't
      const v = this.voice;
      if (v.el) v.el.loop = !!on;
      else if (on) v.src.loop = true;
      else { v.from = this.position(); v.t0 = this.ctx.currentTime; v.src.loop = false; }
    }
    this.save();
    this.report();
  }
  fail(e) {
    console.warn('[fs_fs_fs] music', e);
    this.silence();
    Object.assign(this, { playing: false, loading: false, pos: 0, error: "couldn't play this one" });
    this.report();
  }
  pause() {
    this.pos = this.position();
    this.token++;
    this.silence();
    this.playing = false; this.loading = false;
    this.report();
  }
  toggle() { return this.playing ? this.pause() : this.sound(this.pos); }
  pick(id) {
    if (!this.tracks.some(t => t.id === id)) return this.report();
    this.curId = id; this.save();
    return this.sound(0);
  }
  next() {
    const n = this.tracks.length, i = this.tracks.findIndex(t => t.id === this.curId);
    if (n) return this.pick(this.tracks[(i + 1) % n].id);
  }
  seek(sec) {
    if (!this.track || !Number.isFinite(sec)) return;
    const v = this.voice;
    if (v?.el) v.el.currentTime = sec;
    else if (v) { // restart the loop at the new spot, from the audio already in memory
      const old = v.src;
      this.spin(v, sec);
      old.stop();
    } else {
      this.pos = sec;
      if (this.loading) return this.sound(sec);
    }
    this.report();
  }

  // ---------- Your list ----------
  async remove(id) {
    const i = this.tracks.findIndex(t => t.id === id), t = this.tracks[i];
    if (!t) return this.report();
    if (t.own) await DB.removeTrack(id); else this.hidden.push(id);
    delete this.loops[id];
    const was = this.curId === id, wasPlaying = this.playing;
    if (was) this.curId = (this.tracks[i + 1] || this.tracks[0])?.id;
    if (this.curId === id) this.curId = null;
    await this.refresh();
    this.save();
    if (was) { this.pause(); this.pos = 0; if (wasPlaying && this.track) return this.sound(0); }
    this.report();
  }
  async restore() { this.hidden = []; await this.refresh(); this.save(); this.report(); }
  async added(id) { await this.refresh(); return id ? this.pick(id) : this.report(); }

  setVol(vol) {
    this.vol = Math.max(0, Math.min(100, Number(vol) || 0));
    this.volume.gain.setTargetAtTime(loudness(this.vol), this.ctx.currentTime, 0.03);
    this.save();
  }

  // ---------- Dim while talking ----------
  talking(who, on) {
    clearTimeout(this.talkTimers[who]);
    if (on) {
      this.talkers.add(who); this.duck();
      this.talkTimers[who] = setTimeout(() => this.talking(who, false), TALK_LIMIT);
    } else if (this.talkers.has(who)) { // a short wait, so it doesn't pump up between her sentences
      this.talkTimers[who] = setTimeout(() => { this.talkers.delete(who); this.duck(); }, 700);
    }
  }
  setDim(on) { this.dimOn = !!on; this.duck(); this.save(); }
  duck() {
    const low = this.dimOn && this.talkers.size > 0;
    this.dimmer.gain.setTargetAtTime(low ? DIMMED : 1, this.ctx.currentTime, low ? 0.08 : 0.45);
  }

  async handle(msg) {
    await this.ready;
    switch (msg.do) {
      case 'status': return this.report();
      case 'toggle': return this.toggle();
      case 'next': return this.next();
      case 'pick': return this.pick(msg.id);
      case 'seek': return this.seek(msg.sec);
      case 'loop': return this.setLoop(msg.id, msg.on);
      case 'vol': return this.setVol(msg.vol);
      case 'dim': return this.setDim(msg.on);
      case 'remove': return this.remove(msg.id);
      case 'restore': return this.restore();
      case 'added': return this.added(msg.id);
    }
  }
}
