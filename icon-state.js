// The toolbar icon shows what fs_fs_fs is doing.
// The orb itself: while you talk it melts, with a teal glow and no badge; while Savi talks it melts beside her gold
// bars. How molten it gets follows the real loudness of the voice. Otherwise it's still.
// A small badge in the corner says the rest:
//   mic open     teal dot (grows with sound); a hollow ring while it waits for your start phrase
//   she's paused gold pause bars, while she waits for you to finish
//   speech model downloading: a purple bar that fills
//   writing      three purple dots            sending       purple arrow, then a teal tick
//   Savi talking gold bars (her waveform)     problem       red !
//   filming or recording: a red dot
// Loaded by the service worker with importScripts; `draw` is injectable so it can be tested.
(() => {
  const TEAL = '#5eead4', PURPLE = '#c084fc', GOLD = '#f5c542', RED = '#e0556f', DARK = '#0b1020';
  const YOU = [0.37, 0.92, 0.83]; // teal, for the glow off the orb while you talk
  const HOLD = { sending: 8000, sent: 1200, 'send-failed': 4000, error: 4000 }; // how long one-off states show

  class IconState {
    constructor({ draw, now = () => Date.now(),
      // wrapped: browsers refuse setTimeout called as a method of another object
      setTimer = (f, ms) => setTimeout(f, ms), clearTimer = t => clearTimeout(t),
      setTick = (f, ms) => setInterval(f, ms), clearTick = t => clearInterval(t) }) {
      Object.assign(this, { draw, now, setTimer, clearTimer, setTick, clearTick });
      this.mic = false;          // microphone open
      this.blocked = false;      // microphone refused
      this.level = 0;            // 0..1, from the voice page
      this.levelAt = 0;
      this.speech = false;       // the voice detector hears you
      this.writing = false;      // turning your words into text
      this.speaking = false;     // Savi is talking
      this.holding = false;      // you talked over her: she's waiting to pick up where she was
      this.asleep = false;       // waiting for your start phrase
      this.model = null;         // { loaded, total } while the speech model downloads
      this.flash = null;         // { state, until } for sending / sent / send-failed / error
      this.tick = null;
      this.frame = 0; this.badgeClock = 0;
      this.reduce = false;       // Reduce Motion: no melting; you talking shows as teal bars instead
      this.voice = [];           // how loud Savi is: [{ at, hop, v: [0..1, ...] }], from the voice page
      this.orb = { amp: 0, level: 0, t: 1, tint: null, last: 0 };
      this.lastKey = '';
    }

    // Every status message that passes through the service worker comes here.
    observe(msg) {
      switch (msg?.type) {
        case 'mic-level': this.level = msg.level; this.levelAt = this.now(); this.mic = true; break;
        case 'user-speaking': this.speech = true; break;
        case 'savi-voice': this.voice = [...this.voice.slice(-40), { at: msg.at, hop: msg.hop, v: msg.v }]; return;
        case 'motion': this.reduce = !!msg.reduce; break;
        case 'dictation':
          if (msg.mic === true) this.mic = true;
          if (msg.mic === false || msg.state === 'off') { this.mic = false; this.speech = false; this.writing = false; }
          this.asleep = !!msg.asleep;
          this.blocked = msg.state === 'mic-blocked' || msg.state === 'no-model';
          if (this.blocked) this.mic = false;
          this.writing = msg.state === 'transcribing';
          if (['idle', 'draft', 'cleared', 'waiting', 'transcribing', 'error', 'off', 'paused', 'no-model'].includes(msg.state)) this.speech = false;
          if (msg.state === 'paused') this.mic = false;
          if (msg.state === 'listening') this.speech = true;
          if (msg.state === 'error') this.show('error');
          break;
        case 'capturing': this.capturing = msg.on; break;
        case 'dictated': this.writing = false; if (!msg.clip && !this.capturing) this.show('sending'); break; // (words for a capture wait for it)
        case 'stt-progress': this.model = { loaded: msg.loaded, total: msg.total }; break;
        case 'stt-ready': this.model = null; break;
        case 'stt-error': this.model = null; this.show('error'); break;
        case 'speaking': // ignore the short gap between her sentences
          this.clearTimer(this.quietTimer);
          if (msg.on) this.speaking = true;
          else { this.voice = []; this.quietTimer = this.setTimer(() => { this.speaking = false; this.render(); }, 600); return; }
          break;
        case 'indicator':
          if (msg.state === 'dropped') return;
          if (msg.state === 'holding' || msg.state === 'not-holding') { this.holding = msg.state === 'holding'; break; }
          this.show(msg.state); return; // from the Spawn tab: sending / sent / send-failed
        default: return;
      }
      this.render();
    }

    show(state) {
      this.clearTimer(this.flashTimer);
      this.flash = { state };
      this.flashTimer = this.setTimer(() => { this.flash = null; this.render(); }, HOLD[state] || 2000);
      this.render();
    }

    // What to show now, most important first.
    current() {
      if (this.flash) return this.flash.state;
      if (this.capturing) return 'capturing';
      if (this.blocked) return 'blocked';
      if (this.model) return 'model'; // nothing can be written down until the model is here
      if (this.writing) return 'writing';
      if (this.mic && this.speech) return 'hearing';
      if (this.speaking) return 'speaking';
      if (this.holding) return 'holding';
      if (this.mic) return this.asleep ? 'asleep' : 'mic';
      return 'none';
    }

    render() {
      const state = this.current();
      // 20 frames a second while the orb moves (or settles), 9 for a badge alone, none when nothing's happening
      const rate = this.molten(state) || this.orb.amp > 0 ? 50 : ['hearing', 'writing', 'speaking', 'sending', 'mic'].includes(state) ? 110 : 0;
      if (rate !== this.rate) {
        if (this.tick) this.clearTick(this.tick);
        this.rate = rate;
        this.orb.last = this.now();
        this.tick = rate ? this.setTick(() => this.step(rate), rate) : null;
      }
      this.paint();
    }
    molten(state) { return !this.reduce && (state === 'hearing' || state === 'speaking'); }

    step(rate) {
      this.badgeClock += rate;
      this.frame = Math.floor(this.badgeClock / 110);
      const o = this.orb, state = this.current(), t = this.now(), dt = Math.min(0.15, (t - o.last) / 1000) || rate / 1000;
      o.last = t;
      if (this.molten(state) || o.amp > 0) {
        const loud = state === 'hearing' ? this.yours(t) : state === 'speaking' ? this.hers(t) : 0;
        const ease = (from, to, up, down) => from + (to - from) * (1 - Math.exp(-dt * (to > from ? up : down)));
        o.level = ease(o.level, loud, 22, 7);
        o.amp = ease(o.amp, this.molten(state) ? 0.38 + 0.62 * o.level : 0, 12, this.molten(state) ? 4.5 : 9); // settles in about a third of a second
        if (o.amp < 0.02) o.amp = 0;
        o.t += dt * (0.35 + 1.5 * o.amp);
        if (this.molten(state)) o.tint = state === 'hearing' ? YOU : null; // keeps its colour while it settles
        if (!o.amp) return this.render(); // still again: slow the clock down
      }
      this.paint();
    }
    // Loudness 0..1. Yours comes from the mic about ten times a second; hers was measured when her words were made.
    yours(t) { return t - this.levelAt < 400 ? Math.max(0, Math.min(1, (this.level - 0.35) / 0.5)) : 0.2; }
    hers(t) {
      for (const c of this.voice) { const i = Math.floor((t - c.at) / c.hop); if (i >= 0 && i < c.v.length) return c.v[i]; }
      return 0;
    }

    paint() {
      const state = this.current();
      const spec = this.spec(state), o = this.orb;
      if (o.amp > 0) spec.orb = { t: +o.t.toFixed(3), amp: +o.amp.toFixed(3), tint: o.tint };
      const key = JSON.stringify(spec);
      if (key === this.lastKey) return;
      this.lastKey = key;
      this.draw(spec);
    }

    // A plain description of the badge, so drawing and testing stay separate.
    spec(state) {
      const f = this.frame;
      const bars = (color, heights) => ({ badge: color, shape: 'bars', color, heights });
      switch (state) {
        case 'none': return { badge: null };
        case 'capturing': return { badge: RED, shape: 'dot', color: RED, size: 7 };
        case 'mic': { // the dot grows with sound, so you can see the mic is live
          const fresh = this.now() - this.levelAt < 400 ? this.level : 0;
          return { badge: TEAL, shape: 'dot', color: TEAL, size: [3, 5, 7][Math.min(2, Math.floor(fresh * 3))] };
        }
        case 'asleep': return { badge: TEAL, shape: 'ring', color: TEAL };
        case 'holding': return { badge: GOLD, shape: 'pause', color: GOLD };
        case 'model': return { badge: PURPLE, shape: 'progress', color: PURPLE,
          fill: Math.round(Math.min(1, this.model.total ? this.model.loaded / this.model.total : 0) * 11) / 11 };
        case 'hearing': {
          if (!this.reduce) return { badge: null }; // the orb says it
          const l = Math.max(this.level, 0.35);
          const wob = [0.7, 1, 0.8].map((k, i) => Math.round(Math.min(1, l * k * (0.75 + 0.25 * Math.sin(f * 1.7 + i * 2))) * 8) / 8);
          return bars(TEAL, wob.map(h => Math.max(0.25, h)));
        }
        case 'speaking': return bars(GOLD, [0, 1, 2].map(i => [0.35, 0.7, 1, 0.6][(f + i * 3) % 4]));
        case 'writing': return { badge: PURPLE, shape: 'dots', color: PURPLE, lit: f % 3 };
        case 'sending': return { badge: PURPLE, shape: 'arrow', color: PURPLE, nudge: f % 4 < 2 ? 0 : 1 };
        case 'sent': return { badge: TEAL, shape: 'tick', color: TEAL };
        default: return { badge: RED, shape: 'bang', color: RED }; // send-failed, error, blocked
      }
    }
  }

  // Draws the orb, still or molten, with the badge into ImageData at the sizes Chrome wants.
  async function makeDrawer(chromeApi) {
    const base = {};
    for (const size of [16, 32]) {
      const blob = await (await fetch(chromeApi.runtime.getURL(`icons/icon${size}.png`))).blob();
      base[size] = await createImageBitmap(blob);
    }
    // the bare ball, edge to edge, for orb.js to bend
    const ball = await createImageBitmap(await (await fetch(chromeApi.runtime.getURL('icons/orb96.png'))).blob());
    const tc = new OffscreenCanvas(96, 96).getContext('2d');
    tc.drawImage(ball, 0, 0, 96, 96);
    const orb = new FsOrb({ data: tc.getImageData(0, 0, 96, 96).data, width: 96 });
    return spec => {
      const imageData = {};
      const bent = spec.orb && orb.render(32, spec.orb.t, { amp: spec.orb.amp, tint: spec.orb.tint });
      for (const size of [16, 32]) {
        const c = new OffscreenCanvas(size, size), g = c.getContext('2d');
        if (bent) g.putImageData(new ImageData(size === 32 ? bent : FsOrb.half(bent, 32), size, size), 0, 0);
        else g.drawImage(base[size], 0, 0, size, size);
        if (spec.badge) paintBadge(g, size / 32, spec);
        imageData[size] = g.getImageData(0, 0, size, size);
      }
      chromeApi.action.setIcon({ imageData }).catch?.(() => {});
    };
  }

  function paintBadge(g, s, spec) {
    // badge: a dark rounded square in the bottom-right corner with a coloured edge
    const x = 17 * s, y = 17 * s, w = 15 * s;
    g.fillStyle = DARK;
    g.fillRect(x, y, w, w);
    g.fillStyle = spec.badge;
    g.fillRect(x, y, w, s); g.fillRect(x, y + w - s, w, s); g.fillRect(x, y, s, w); g.fillRect(x + w - s, y, s, w);
    const cx = x + w / 2, cy = y + w / 2;
    g.fillStyle = spec.color;
    const px = (a, b, pw, ph) => g.fillRect(Math.round(a), Math.round(b), Math.max(1, Math.round(pw)), Math.max(1, Math.round(ph)));
    switch (spec.shape) {
      case 'dot': { const d = (spec.size || 5) * s; px(cx - d / 2, cy - d / 2, d, d); break; }
      case 'ring': { const d = 7 * s; px(cx - d / 2, cy - d / 2, d, 2 * s); px(cx - d / 2, cy + d / 2 - 2 * s, d, 2 * s); px(cx - d / 2, cy - d / 2, 2 * s, d); px(cx + d / 2 - 2 * s, cy - d / 2, 2 * s, d); break; }
      case 'pause': px(cx - 3.5 * s, cy - 4 * s, 2.5 * s, 8 * s); px(cx + 1 * s, cy - 4 * s, 2.5 * s, 8 * s); break;
      case 'progress':
        g.globalAlpha = 0.35; px(cx - 5.5 * s, cy - 2 * s, 11 * s, 4 * s); g.globalAlpha = 1;
        px(cx - 5.5 * s, cy - 2 * s, Math.max(1, spec.fill * 11) * s, 4 * s); break;
      case 'bars': spec.heights.forEach((h, i) => { const bh = Math.max(2, h * 9) * s; px(cx - 5.5 * s + i * 4 * s, cy + 4.5 * s - bh, 3 * s, bh); }); break;
      case 'dots': [0, 1, 2].forEach(i => { g.globalAlpha = i === spec.lit ? 1 : 0.4; px(cx - 5.5 * s + i * 4 * s, cy - 1.5 * s, 3 * s, 3 * s); }); g.globalAlpha = 1; break;
      case 'arrow': [[0, 3], [1, 5], [2, 7], [3, 5], [4, 3]].forEach(([r, len]) => px(cx - 4 * s + spec.nudge * s, cy - 4.5 * s + r * 2 * s, len * s, 2 * s)); break;
      case 'tick': [[-4, 0], [-2, 2], [0, 0], [2, -2], [4, -4]].forEach(([dx, dy]) => px(cx + dx * s - s, cy + dy * s, 2.5 * s, 2.5 * s)); break;
      case 'bang': px(cx - 1.5 * s, cy - 5 * s, 3 * s, 6.5 * s); px(cx - 1.5 * s, cy + 3 * s, 3 * s, 2.5 * s); break;
    }
  }

  globalThis.SAVI_ICON = { IconState, makeDrawer, paintBadge, COLORS: { TEAL, PURPLE, GOLD, RED } };
})();
