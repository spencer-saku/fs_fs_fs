/* fs_fs_fs: the music player's progress line in liquid chrome.
   The same metal as the band around Savi's button: a tube drawn in layers from a dark rim to a bright core, shaded
   by which way each part faces a light at the top left, with reflections sliding along it, an oil-slick sheen in
   the mid-tones, hairline rainbow edges, star glints, and a soft glow. It waves from the start of the track to the
   playhead; the rest of the track is a dim dotted line. While music plays the wave swells with the beat and flows;
   paused, it settles into a calm, still ripple. */
(function () {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const RAMP = [[0, '#07080b'], [0.2, '#262a33'], [0.4, '#6f7787'], [0.58, '#c3cad6'], [0.74, '#eef1f7'], [0.88, '#fdfdff'], [1, '#ffffff']].map(([p, c]) => [p, hex(c)]);
  const LAYERS = [[1.0, -0.42], [0.8, -0.18], [0.6, 0.04], [0.36, 0.24], [0.13, 0.52]];
  const TAU = Math.PI * 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  function toRgb([h, s, l]) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }
  const film = (h, l = 0.68, sat = 0.9) => toRgb([((h % 360) + 360) % 360, sat, l]);
  function chrome(v) {
    v = clamp01(v);
    for (let i = 1; i < RAMP.length; i++) {
      if (v <= RAMP[i][0]) {
        const [p0, a] = RAMP[i - 1], [p1, b] = RAMP[i], t = (v - p0) / (p1 - p0);
        return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      }
    }
    return RAMP[RAMP.length - 1][1];
  }
  // a stand-in for the music's loudness: a soft beat with a little variation
  function beat(t, seed) {
    const pulse = Math.pow(0.5 + 0.5 * Math.cos(t * TAU * 1.25), 6);
    const sway = 0.5 + 0.25 * Math.sin(t * 0.7 + seed) + 0.25 * Math.sin(t * 2.3 + seed * 2);
    return clamp01(0.35 * sway + 0.65 * pulse);
  }

  class SaviChromeLine {
    /**
     * @param canvas  the <canvas> to draw on
     * @param opts    width, height: its css size; wavelength: px per wave;
     *                wobble, thickness, glow, iridescence, sparkle, tint: the same look values as the button's band
     */
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.o = Object.assign({ width: 360, height: 36, wavelength: 46,
        wobble: 1.1, thickness: 0.5, glow: 0.5, iridescence: 1.1, sparkle: 0.5, tint: 0 }, opts);
      this.p = 0; this.playing = false;
      this.t = 0; this.flowAt = 0; this.phase = 0; this.amp = 0; this.spd = 0; this.level = 0;
      this.seed = Math.random() * 10;
      this.size();
      this.reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.onReduce = () => (this.reduce.matches ? this.stop() : this.start());
      this.reduce?.addEventListener?.('change', this.onReduce);
      this.reduce?.matches ? this.still() : this.start();
    }

    size() {
      const { width: W, height: H } = this.o, dpr = window.devicePixelRatio || 1;
      this.dpr = dpr;
      this.off ??= document.createElement('canvas');
      this.aura ??= document.createElement('canvas');
      this.fringe ??= document.createElement('canvas');
      for (const c of [this.canvas, this.off, this.aura, this.fringe]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      this.canvas.style.width = W + 'px'; this.canvas.style.height = H + 'px';
      this.ctx = this.canvas.getContext('2d');
      this.octx = this.off.getContext('2d');
      this.actx = this.aura.getContext('2d');
      this.fctx = this.fringe.getContext('2d');
    }

    setProgress(p) { this.p = clamp01(p); if (this.reduce?.matches) this.still(); }
    setPlaying(on) { this.playing = !!on; if (this.reduce?.matches) this.still(); }
    setOptions(o) { Object.assign(this.o, o); this.size(); if (this.reduce?.matches) this.still(); }

    start() {
      if (this.raf) return;
      let last = performance.now();
      const tick = now => {
        this.step(Math.min(0.05, (now - last) / 1000));
        last = now;
        this.draw();
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.still(); }
    destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.reduce?.removeEventListener?.('change', this.onReduce); }
    still() { // Reduce Motion: a still ripple, no flow
      this.amp = this.playing ? 0.6 : 0; this.spd = 0; this.level = 0;
      this.draw();
    }

    step(dt) {
      this.t += dt;
      const k = 1 - Math.exp(-dt * 3);
      this.amp = lerp(this.amp, this.playing ? 1 : 0, k);
      this.spd = lerp(this.spd, this.playing ? 1 : 0, 1 - Math.exp(-dt * 4));
      const v = this.playing ? beat(this.t, this.seed) : 0;
      this.level = lerp(this.level, v, 1 - Math.exp(-dt * (v > this.level ? 16 : 6)));
      this.phase += dt * this.spd * 2.4;
      this.flowAt += dt * (0.05 + 0.12 * this.spd);
    }

    line() {
      const { width: W, height: H, wobble, thickness, wavelength } = this.o;
      const head = this.p * W;
      if (head < 1) return null;
      const mid = H / 2, k = TAU / wavelength, ph = this.phase, t = this.t;
      const A = wobble * (1.4 + 2.2 * this.amp + 1.4 * this.level);
      const Wd = 8 * thickness;
      const pts = [];
      const n = Math.max(2, Math.ceil(head / 1.5));
      for (let i = 0; i <= n; i++) {
        const x = (i / n) * head;
        const ease = Math.min(1, x / 18); // grows out of a point at the start of the track
        // one smooth travelling wave, with a slower swell under it: liquid, not jittery
        const wave = 0.72 * Math.sin(k * x - ph) + 0.28 * Math.sin(0.43 * k * x + ph * 0.55 + 1.1);
        const w = Wd * (0.85 + 0.3 * (0.5 + 0.5 * Math.sin(x * 0.05 - t * 1.2))) * (1 + 0.2 * this.level);
        pts.push({ x, y: mid + A * ease * wave, w: Math.max(0.6, w), u: x / W, bump: clamp01(Math.abs(wave) / 0.9) * ease });
      }
      for (let i = 0; i < pts.length; i++) { // normals point up, away from the menu below
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = -(b.y - a.y), ny = b.x - a.x;
        const len = Math.hypot(nx, ny) || 1;
        nx /= len; ny /= len;
        if (ny > 0) { nx = -nx; ny = -ny; }
        pts[i].nx = nx; pts[i].ny = ny;
      }
      return pts;
    }

    shine(p) {
      const phi = Math.atan2(p.ny, p.nx), f = this.flowAt * TAU;
      return 0.4 + 0.26 * Math.cos(phi + 2.36) + 0.3 * Math.sin(p.x / 40 - f) + 0.12 * Math.sin(p.x / 17 + f * 1.6) + 0.14 * Math.sin(2 * phi + f);
    }

    stroke(ctx, p, q, width, color, offset = 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * offset, p.y + p.ny * offset);
      ctx.lineTo(q.x + q.nx * offset, q.y + q.ny * offset);
      ctx.stroke();
    }

    sparkle(ctx, glints) {
      const amount = this.o.sparkle;
      if (!amount || !glints.length) return;
      const picked = [];
      glints.sort((a, b) => b[0] - a[0]);
      for (const [v, q] of glints) {
        if (v < 0.9) break;
        if (picked.some(p => Math.abs(p.x - q.x) < 48)) continue;
        picked.push(q);
        if (picked.length === 2) break;
      }
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      picked.forEach((q, k) => {
        const tw = 0.55 + 0.45 * Math.sin(this.t * (2.3 + k) + k * 2.1);
        const L = amount * (3 + 4 * tw) * (1 + 0.4 * this.level);
        ctx.globalAlpha = Math.min(1, amount) * (0.5 + 0.5 * tw);
        for (const [dx, dy, len] of [[1, 0, L], [0, 1, L], [0.7071, 0.7071, L * 0.45], [0.7071, -0.7071, L * 0.45]]) {
          const g = ctx.createLinearGradient(q.x - dx * len, q.y - dy * len, q.x + dx * len, q.y + dy * len);
          g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = g; ctx.lineWidth = 0.6;
          ctx.beginPath(); ctx.moveTo(q.x - dx * len, q.y - dy * len); ctx.lineTo(q.x + dx * len, q.y + dy * len); ctx.stroke();
        }
      });
      ctx.restore();
    }

    draw() {
      const { ctx, octx, actx, fctx, dpr } = this, { width: W, height: H } = this.o;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const pts = this.line();
      const head = pts ? pts[pts.length - 1].x : 0;
      // the rest of the track: a dim dotted line
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = '#26304d'; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(Math.ceil(head + 4), H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
      ctx.setLineDash([]);
      if (!pts) return;
      const ir = this.o.iridescence, f = this.flowAt * 360;
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, this.off.width, this.off.height);
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.lineCap = 'round';
      // 1. hairline rainbow edges, a touch wider on the crests, softened
      if (ir > 0) {
        fctx.setTransform(1, 0, 0, 1, 0, 0);
        fctx.clearRect(0, 0, this.fringe.width, this.fringe.height);
        fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        fctx.lineCap = 'round';
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i];
          const d = Math.min(1.6, ir * (0.45 + 0.9 * Math.pow(q.bump, 2)));
          const hue = q.x * 1.4 + f * 0.8 + Math.atan2(q.ny, q.nx) * 57;
          this.stroke(fctx, p, q, d, rgb(film(hue)), q.w / 2 + d * 0.15);
          this.stroke(fctx, p, q, d, rgb(film(hue + 150)), -(q.w / 2 + d * 0.15));
        }
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.globalAlpha = Math.min(1, 0.55 * ir);
        octx.filter = `blur(${(0.45 * dpr).toFixed(1)}px)`;
        octx.drawImage(this.fringe, 0, 0);
        octx.filter = 'none';
        octx.globalAlpha = 1;
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      // 2. the chrome tube, layer by layer, with an oil-slick sheen in its mid-tones
      const glints = [];
      for (let li = 0; li < LAYERS.length; li++) {
        const [share, lift] = LAYERS[li];
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i];
          const v = clamp01(this.shine(q) + lift);
          let col = chrome(v);
          if (ir > 0) {
            const hue = q.x * 1.1 + f + Math.atan2(q.ny, q.nx) * 90 + li * 40;
            const amt = clamp01(ir * (0.1 + 0.3 * Math.pow(q.bump, 2)) * 4 * v * (1 - v)); // gentler than the button's: mostly silver
            const tc = film(hue, 0.35 + 0.55 * v, 0.85);
            col = [lerp(col[0], tc[0], amt), lerp(col[1], tc[1], amt), lerp(col[2], tc[2], amt)];
          }
          this.stroke(octx, p, q, Math.max(0.5, q.w * share), rgb(col));
          if (li === LAYERS.length - 1) glints.push([v, q]);
        }
      }
      // the playhead: a round bead of chrome
      const tip = pts[pts.length - 1], r = tip.w * 0.9 + 0.6 * this.level;
      const bead = octx.createRadialGradient(tip.x - r * 0.35, tip.y - r * 0.4, 0, tip.x, tip.y, r);
      bead.addColorStop(0, '#ffffff'); bead.addColorStop(0.45, '#cfd6e2'); bead.addColorStop(0.8, '#4b5260'); bead.addColorStop(1, '#14161c');
      octx.fillStyle = bead;
      octx.beginPath(); octx.arc(tip.x, tip.y, r, 0, TAU); octx.fill();
      // 3. glow: the line's shape, blurred, silver (or tinted violet as tint goes up)
      const glow = this.o.glow * (0.8 + 0.6 * this.level);
      const tint = [192, 132, 252].map(c => lerp(225, c, clamp01(this.o.tint)));
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.clearRect(0, 0, this.aura.width, this.aura.height);
      actx.filter = `blur(${(4 * dpr).toFixed(1)}px)`;
      actx.drawImage(this.off, 0, 0);
      actx.filter = 'none';
      actx.globalCompositeOperation = 'source-in';
      actx.fillStyle = rgb(tint);
      actx.fillRect(0, 0, this.aura.width, this.aura.height);
      actx.globalCompositeOperation = 'source-over';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 0.85 * glow;
      ctx.drawImage(this.aura, 0, 0);
      ctx.globalAlpha = 0.35 * glow;
      ctx.filter = `blur(${(1.2 * dpr).toFixed(1)}px)`;
      ctx.drawImage(this.off, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
      ctx.drawImage(this.off, 0, 0);
      this.sparkle(ctx, glints);
    }
  }
  window.SaviChromeLine = SaviChromeLine;
})();
