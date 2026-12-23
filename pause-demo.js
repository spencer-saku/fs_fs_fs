/* fs_fs_fs: the "send after a pause" demo under the menu's slider.
   A little chomping face talks out a waveform; when it stops, the waveform collapses into a dot; the dot
   travels to the right for exactly the pause you've set (live as you drag the slider); it hits the far side,
   bounces and becomes a checkmark: sent. A beat later it starts again. */
(function () {
  const SILVER = '#dfe4ec', PINK = '#e08af2', TRACK = '#26304d', TAU = Math.PI * 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const BARS = 14, BAR_GAP = 5; // the voice: 14 bars, a fixed 65 px wide
  const TALK = 1.7, COLLAPSE = 0.38, BOUNCE = 0.55, HOLD = 1.0; // seconds (the travel is the pause itself)

  class PauseDemo {
    /** @param canvas the <canvas>; opts: width, height, pauseMs, color */
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.o = Object.assign({ width: 332, height: 40, pauseMs: 1200, color: SILVER }, opts);
      this.size();
      this.restart();
      this.reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.onReduce = () => (this.reduce.matches ? this.stop() : this.start());
      this.reduce?.addEventListener?.('change', this.onReduce);
      this.reduce?.matches ? this.still() : this.start();
    }
    size() {
      const { width, height } = this.o, dpr = window.devicePixelRatio || 1;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr); this.canvas.height = Math.round(height * dpr);
      this.canvas.style.width = width + 'px'; this.canvas.style.height = height + 'px';
      this.ctx = this.canvas.getContext('2d');
    }
    setPause(ms) { this.o.pauseMs = ms; if (this.reduce?.matches) this.still(); }
    restart() { this.phase = 'talk'; this.pt = 0; this.travel = 0; this.voice = 0; this.lastVoice = 0; this.t = 0; }
    start() {
      if (this.raf) return;
      let last = performance.now();
      const tick = now => { this.step(Math.min(0.05, (now - last) / 1000)); last = now; this.draw(); this.raf = requestAnimationFrame(tick); };
      this.raf = requestAnimationFrame(tick);
    }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.still(); }
    destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.reduce?.removeEventListener?.('change', this.onReduce); }
    still() { this.phase = 'done'; this.pt = BOUNCE; this.travel = 1; this.draw(); } // Reduce Motion: the finished check

    // geometry
    get base() { return this.o.height / 2; } // the line everything sits on
    get mouth() { return { x: 16, y: this.base }; }
    get startX() { return 34; }
    get endX() { return this.o.width - 14; }

    step(dt) {
      this.t += dt;
      this.pt += dt;
      // the voice: sound leaves the mouth and drifts right; each sample remembers how loud it was
      if (this.phase === 'talk') {
        const fadeIn = clamp01(this.pt / 0.2), fadeOut = clamp01((TALK - this.pt) / 0.3);
        this.voice = clamp01(0.55 + 0.3 * Math.sin(this.t * 4.1) + 0.2 * Math.sin(this.t * 9.7 + 1)) * Math.min(fadeIn, fadeOut + 0.25);
        this.lastVoice = this.voice;
      }
      if (this.phase === 'talk' && this.pt >= TALK) { this.phase = 'collapse'; this.pt = 0; }
      else if (this.phase === 'collapse' && this.pt >= COLLAPSE) { this.phase = 'travel'; this.pt = 0; this.travel = 0; }
      else if (this.phase === 'travel') {
        this.travel += dt / (this.o.pauseMs / 1000); // live: dragging the slider changes the speed at once
        if (this.travel >= 1) { this.travel = 1; this.phase = 'done'; this.pt = 0; }
      } else if (this.phase === 'done' && this.pt >= BOUNCE + HOLD) this.restart();
    }

    draw() {
      const { ctx, dpr } = this, { width, height, color } = this.o;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const m = this.mouth, cy = this.base;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';

      // the dotted track the dot will travel (the pause), with a tick at the end
      const showTrack = this.phase === 'travel' || this.phase === 'done' || this.phase === 'collapse';
      if (showTrack) {
        ctx.globalAlpha = this.phase === 'collapse' ? clamp01(this.pt / COLLAPSE) : 1;
        ctx.strokeStyle = TRACK; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(this.startX, cy); ctx.lineTo(this.endX, cy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // the face: a little chomping mouth while talking, closed otherwise
      const talking = this.phase === 'talk';
      const open = talking ? (0.08 + 0.26 * Math.abs(Math.sin(this.t * 11))) * Math.PI : 0.03 * Math.PI;
      ctx.shadowColor = color; ctx.shadowBlur = 6;
      const ball = ctx.createRadialGradient(m.x - 3, m.y - 4, 0, m.x, m.y, 10); // a polished bead
      [[0, '#ffffff'], [0.5, '#c3cad6'], [1, '#3b414d']].forEach(s => ball.addColorStop(...s));
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.arc(m.x, m.y, 9, open, TAU - open);
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0b1020'; // eye
      ctx.beginPath(); ctx.arc(m.x + 1, m.y - 4.5, 1.4, 0, TAU); ctx.fill();

      // the voice: a fixed row of bars beside the mouth that bounce while it talks;
      // when it stops they shrink and gather into one dot at the start of the row
      if (this.phase === 'talk' || this.phase === 'collapse') {
        const c = this.phase === 'collapse' ? easeInOut(clamp01(this.pt / COLLAPSE)) : 0;
        const anchor = this.startX;
        const N = BARS, gap = BAR_GAP;
        const metal = ctx.createLinearGradient(0, cy - 11, 0, cy + 11);
        [[0, '#ffffff'], [0.45, '#b7bfcc'], [0.55, '#5f6777'], [1, '#e8ecf2']].forEach(s => metal.addColorStop(...s));
        ctx.fillStyle = metal;
        ctx.shadowColor = color; ctx.shadowBlur = 3;
        for (let i = 0; i < N; i++) {
          const x0 = anchor + i * gap;
          const x = lerp(x0, anchor, c);
          // each bar has its own rhythm, louder near the middle, quieter at the ends
          const shape = 0.45 + 0.55 * Math.sin(((i + 0.5) / N) * Math.PI);
          const beat = 0.3 + 0.7 * Math.abs(Math.sin(this.t * (7 + (i % 3) * 2.3) + i * 1.7));
          const env = this.phase === 'talk' ? this.voice : this.lastVoice;
          const h = Math.max(2, 22 * shape * beat * env * (1 - c));
          ctx.globalAlpha = c > 0.85 ? 0 : 1;
          ctx.fillRect(Math.round(x - 1), Math.round(cy - h / 2), 2, Math.round(h));
        }
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
        if (c > 0.6) this.dot(anchor, cy, 2 + 1.5 * (c - 0.6) / 0.4);
      }

      // the dot, travelling for exactly the pause
      if (this.phase === 'travel') {
        const x = lerp(this.startX, this.endX, this.travel);
        // a soft trail behind it
        const g = ctx.createLinearGradient(this.startX, 0, x, 0);
        g.addColorStop(0, 'rgba(223,228,236,0)'); g.addColorStop(1, 'rgba(223,228,236,.55)');
        ctx.strokeStyle = g; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(this.startX, cy); ctx.lineTo(x, cy); ctx.stroke();
        this.dot(x, cy, 3.5);
      }

      // the far side: a bounce, then a checkmark that draws itself
      if (this.phase === 'done') {
        const b = clamp01(this.pt / BOUNCE);
        const x = this.endX;
        // it hits the end, hops up and lands where the check begins; the check draws from there
        const h = clamp01(b / 0.45);
        if (b < 0.45) {
          const squash = h < 0.15 ? 1 - h * 1.6 : 1;
          this.dot(lerp(x, x - 7, h), cy - Math.sin(h * Math.PI) * 10, 3.5 * squash);
        }
        const draw = easeOut(clamp01((b - 0.45) / 0.55));
        if (draw > 0) {
          const fadeOut = this.pt > BOUNCE + HOLD - 0.25 ? clamp01((BOUNCE + HOLD - this.pt) / 0.25) : 1;
          ctx.globalAlpha = fadeOut;
          ctx.strokeStyle = color; ctx.lineWidth = 2.5;
          ctx.shadowColor = color; ctx.shadowBlur = 8;
          const p0 = [x - 7, cy], p1 = [x - 2.5, cy + 5], p2 = [x + 7, cy - 6];
          const L1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), L2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
          const len = draw * (L1 + L2);
          ctx.beginPath(); ctx.moveTo(...p0);
          if (len <= L1) ctx.lineTo(lerp(p0[0], p1[0], len / L1), lerp(p0[1], p1[1], len / L1));
          else { ctx.lineTo(...p1); const k = (len - L1) / L2; ctx.lineTo(lerp(p1[0], p2[0], k), lerp(p1[1], p2[1], k)); }
          ctx.stroke();
          ctx.shadowBlur = 0; ctx.globalAlpha = 1;
        }
      }
    }

    dot(x, y, r) {
      const { ctx } = this;
      ctx.shadowColor = this.o.color; ctx.shadowBlur = 8;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
  /**
   * The same wait, from the other side: at the far end sits Savi's little companion, a silver bead like yours with
   * molten chrome hair, facing you. When the wait is over the dot rolls into her mouth, she gulps it down, and her
   * voice comes back along the line toward you.
   */
  const NEAR = 0.3, GULP = 0.2, SING = 2.4;
  const R = 9, GAP = 1.05; // her face, and the thin gap between it and her hair
  // her hair, drawn around the middle of her face: the far side, the near side (it falls over her cheek), one loose curl
  const HAIR_BACK = 'M3 -14C11.6 -14.2 16.6 -9 16.4 -2.6C16.4 2 16.1 4 16.7 6.4C17.2 8.2 18.1 8.8 18.1 10.5C18.1 12.6 14.9 12.6 14.9 10.5C14.9 9 14.3 8.6 13.7 9.4C12.9 10.6 11.4 10 11 8L6 0Z';
  const HAIR_FRONT = 'M-9.8 -5.2C-8.6 -12 -3 -14.6 2.6 -14.2C8 -13.8 11.2 -9.6 11.2 -4C11.2 2 9.9 4 10.2 7C10.4 10 11.5 11.6 11.5 13.9C11.5 16.1 8.2 16.1 8.2 13.9C8.2 12.2 7.6 11.5 7.1 12.4C6.4 13.6 4.6 13.2 4.3 11.2C4 8 5.6 4 4.8 -.6C4.4 -5 1.6 -8 -2.4 -8.2C-5.4 -8.4 -7.8 -7.2 -9.8 -5.2Z';
  const CURL = [5.7, -7, 5.9, -3.6, 5.3, -0.6, 4.5, 3.2, 3.3, 6.6, 4.8, 9.6, 2.2, 12.2, 0.2, 14.1, -3.2, 13, -2.6, 10.4], CURL_WIDTH = 3.1;
  const DRIPS = [[9.8, 14.4, 0], [16.5, 11, 1.3]], DRIP_EVERY = 2.6; // where a drop lets go, and when
  const CHROME = ['#ffffff', '#e9e4f6', '#8f82b8', '#f8f5ff', '#b3a5d8', '#4d4278', '#cfc4ea', '#8574b8', '#f3eefc', '#5a4d88'];
  const RIM = ['#ffffff', '#f0b9ff', '#a9e9ea', '#e9a5f5']; // the only colour, and only at the edges
  const parse = d => { const out = []; let c; for (const k of d.match(/[MCLZ]|-?[\d.]+/g)) /[MCLZ]/.test(k) ? out.push(c = [k]) : c.push(+k); return out; };
  const BACK = parse(HAIR_BACK), FRONT = parse(HAIR_FRONT);
  const looseness = y => Math.max(0, Math.min(1.1, (y + 4) / 20)); // still at the crown, freest at the ends
  function ramp(g, box, colors) { const f = g.createLinearGradient(...box); colors.forEach((c, i) => f.addColorStop(i / (colors.length - 1), c)); return f; }

  class ResumeDemo extends PauseDemo {
    get base() { return 19; }
    get her() { return { x: this.o.width - 21, y: this.base }; }
    get endX() { return this.her.x - 13; }
    step(dt) {
      this.life = (this.life || 0) + dt; // her own clock, so her hair doesn't jump when the demo starts over
      if (this.phase !== 'done') return super.step(dt);
      this.t += dt; this.pt += dt;
      if (this.pt > GULP + SING + 0.35) this.restart();
    }
    draw() {
      const phase = this.phase, her = this.her, sung = phase === 'done' ? this.pt - GULP : -1;
      const singing = sung > 0 && sung < SING ? Math.min(1, sung / 0.2, (SING - sung) / 0.3) : 0;
      let near = 0;
      if (phase === 'travel' || phase === 'done') {
        this.phase = 'idle'; super.draw(); this.phase = phase; // just your face; the line and the dot are ours
        this.track(singing ? this.endX - 12 * BAR_GAP - 2 : this.endX);
        if (phase === 'travel') {
          near = clamp01(1 - (1 - this.travel) * (this.o.pauseMs / 1000) / NEAR); // the last moment of the wait
          this.roll(lerp(this.startX, her.x - 4, this.travel));
        }
      } else super.draw();
      this.companion(her, {
        open: near ? 0.03 + 0.17 * Math.min(1, near * 1.8) : singing ? 0.04 + 0.16 * Math.abs(Math.sin(this.t * 10)) * singing : 0.03,
        gulp: phase === 'done' && this.pt < GULP ? Math.sin((this.pt / GULP) * Math.PI) : 0, singing,
      });
      if (singing) this.song(her, singing);
    }
    track(to) {
      const { ctx } = this;
      ctx.strokeStyle = TRACK; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(this.startX, this.base); ctx.lineTo(to, this.base); ctx.stroke();
      ctx.setLineDash([]);
    }
    /** The dot and the soft trail behind it. */
    roll(x) {
      const { ctx } = this, g = ctx.createLinearGradient(this.startX, 0, x, 0), end = Math.min(x, this.endX);
      g.addColorStop(0, 'rgba(223,228,236,0)'); g.addColorStop(1, 'rgba(223,228,236,.55)');
      ctx.strokeStyle = g; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(this.startX, this.base); ctx.lineTo(end, this.base); ctx.stroke();
      this.dot(x, this.base, 3.4);
    }
    /** She's drawn on her own canvas first: the gaps in her are cut out, and mustn't cut through what's behind. */
    companion({ x, y }, pose) {
      const W = 44, H = 50, OX = 16, OY = 18, k = this.dpr;
      const layer = this.layer || (this.layer = document.createElement('canvas'));
      layer.width = Math.ceil(W * k); layer.height = Math.ceil(H * k); // also clears it
      const g = layer.getContext('2d');
      if (!g) return;
      g.setTransform(k, 0, 0, k, OX * k, OY * k);
      this.portrait(g, pose);
      this.ctx.drawImage(layer, x - OX, y - OY, layer.width / k, layer.height / k);
    }
    portrait(g, { open, gulp, singing }) {
      const t = this.life || 0, k = this.dpr;
      const sway = lag => f => f * f * (Math.sin(t * 1.6 - f - lag) * 1.1 + Math.sin(t * 6 - f * 1.6 - lag) * 0.9 * singing);
      const cut = w => { g.save(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = w; g.stroke(); g.restore(); };
      const around = r => { g.beginPath(); g.arc(0, 0, r, 0, TAU); };
      g.rotate(Math.sin(t * (singing ? 6 : 1.5)) * (singing ? 0.05 : 0.02)); g.scale(1 + 0.12 * gulp, 1 - 0.12 * gulp);
      g.lineJoin = g.lineCap = 'round';
      this.drips(g, t, sway(0.5)(1) * 0.5);
      const back = () => this.lock(g, BACK, sway(1)), front = () => this.lock(g, FRONT, sway(0.5)), curl = () => this.curl(g, sway(0.75));
      const metal = far => ramp(g, [-8, -14, far ? 19 : 10, 17], CHROME);
      const pour = (shape, far) => {
        shape();
        g.save();
        if (!far) { g.shadowColor = 'rgba(28,18,58,.55)'; g.shadowBlur = 1.8 * k; g.shadowOffsetX = 0.5 * k; g.shadowOffsetY = 0.3 * k; }
        g.fillStyle = metal(far); g.fill();
        g.restore();
        g.save(); g.clip(); g.lineWidth = 0.9; g.globalAlpha = 0.75; g.strokeStyle = ramp(g, [-8, -14, 14, 16], RIM); g.stroke(); g.restore();
      };
      pour(back, true);
      // the face
      g.save(); g.globalCompositeOperation = 'destination-out'; around(R + GAP); g.fill(); g.restore();
      const a = open * Math.PI, skin = g.createRadialGradient(-3, -4, 0, 0, 0, R + 1);
      [[0, '#ffffff'], [0.5, '#c9c3dc'], [1, '#463d63']].forEach(s => skin.addColorStop(...s));
      g.fillStyle = skin;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, Math.PI + a, Math.PI - a + TAU); g.closePath(); g.fill();
      g.fillStyle = '#0b1020'; // eye
      g.beginPath(); g.ellipse(-1, -4.3, 1.4, t % 2.9 > 2.77 || gulp > 0.3 ? 0.35 : 1.4, 0, 0, TAU); g.fill();
      // the hair that falls over it, with the gap kept clear all the way round
      g.save(); around(R + GAP); g.clip(); front(); cut(2 * GAP); curl(); cut(1.7); g.restore();
      pour(front, false);
      const shine = g.createRadialGradient(-3, -14, 0, -2, -12, 13);
      [[0, 0.6], [0.45, 0.33], [1, 0]].forEach(([at, v]) => shine.addColorStop(at, `rgba(255,255,255,${v})`));
      front(); g.fillStyle = shine; g.fill();
      curl(); g.fillStyle = metal(false); g.fill(); g.fillStyle = shine; g.fill();
      g.save(); g.clip(); g.lineWidth = 0.8; g.globalAlpha = 0.7; g.strokeStyle = ramp(g, [0, 2, 0, 10], ['rgba(240,185,255,0)', '#f0b9ff']); g.stroke(); g.restore();
    }
    lock(g, shape, sway) {
      g.beginPath();
      for (const [cmd, ...n] of shape) {
        const p = n.map((v, i) => v + sway(looseness(n[i | 1])) * (i % 2 ? 0.5 : 0.6));
        cmd === 'M' ? g.moveTo(...p) : cmd === 'L' ? g.lineTo(...p) : cmd === 'C' ? g.bezierCurveTo(...p) : g.closePath();
      }
    }
    /** A strand that thins out to its tip: the curve's two sides, one after the other. */
    curl(g, sway) {
      const parts = (CURL.length - 2) / 6, left = [], right = [];
      for (let z = 0; z < parts; z++) for (let j = z ? 1 : 0; j <= 14; j++) {
        const u = j / 14, v = 1 - u, at = [0, 0], dir = [0, 0];
        for (const i of [0, 1]) {
          const [a, b, c, d] = [0, 2, 4, 6].map(m => CURL[z * 6 + m + i]);
          at[i] = v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
          dir[i] = v * v * (b - a) + 2 * v * u * (c - b) + u * u * (d - c);
        }
        const s = (z + u) / parts, move = sway(looseness(at[1])), len = Math.hypot(...dir) || 1;
        const half = (CURL_WIDTH * Math.pow(1 - s, 0.55) * Math.min(1, 0.5 + s * 2.4) + 0.3) / 2, x = at[0] + move * 0.8, y = at[1] + move * 0.5;
        left.push([x - (dir[1] / len) * half, y + (dir[0] / len) * half]); right.push([x + (dir[1] / len) * half, y - (dir[0] / len) * half]);
      }
      g.beginPath();
      left.concat(right.reverse()).forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.closePath();
    }
    /** Now and then a drop swells at the end of a lock, lets go and fades. */
    drips(g, t, dx) {
      for (const [x, y, late] of DRIPS) {
        const q = ((t + late) % DRIP_EVERY) / DRIP_EVERY, fall = clamp01((q - 0.35) / 0.65), r = 1.25 * (1 - fall * 0.55) * clamp01(q * 4);
        if (fall >= 1 || r <= 0) continue;
        g.save(); g.globalAlpha = 1 - fall * fall;
        g.fillStyle = ramp(g, [x - 1, y, x + 1, y + 12], ['#ffffff', '#b3a5d8', '#6d5da0']);
        g.beginPath(); g.ellipse(x + dx, y + fall * fall * 9, r * 0.85, r * 1.15, 0, 0, TAU); g.fill();
        g.restore();
      }
    }
    /** Her voice: the same bars as yours, heading back the other way. */
    song({ x }, env) {
      const { ctx } = this, N = 12, from = x - 15;
      ctx.fillStyle = ctx.shadowColor = PINK; ctx.shadowBlur = 3;
      for (let i = 0; i < N; i++) {
        const shape = 0.45 + 0.55 * Math.sin(((i + 0.5) / N) * Math.PI), beat = 0.3 + 0.7 * Math.abs(Math.sin(this.t * (6.5 + (i % 3) * 2.1) + i * 1.8));
        const on = clamp01(env * N - i * 0.6), h = Math.max(2, 22 * shape * beat * on);
        ctx.globalAlpha = on;
        ctx.fillRect(Math.round(from - i * BAR_GAP), Math.round(this.base - h / 2), 2, Math.round(h));
      }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }
    still() { this.phase = 'done'; this.pt = GULP + 1; this.t = 1.05; this.life = 1.2; this.draw(); } // Reduce Motion: mid-song
  }
  window.PauseDemo = PauseDemo;
  window.ResumeDemo = ResumeDemo;
})();
