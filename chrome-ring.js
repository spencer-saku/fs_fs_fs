/* fs_fs_fs: a band of liquid chrome around Savi's rail button, and a liquid-chrome comet spinner on her forehead.
   The band is a metal tube: drawn in layers from a dark rim to a bright core, its shade set by which way each part
   faces a light at the top left, with reflections that slide along it. An oil-slick sheen lives in its mid-tones, hairline
   rainbow edges trace it, both strongest where the wave bulges, and small star glints catch the brightest spots. A second, thinner strand drifts out of step and
   melts back in, drawn layer by layer with the main one so the two fuse like liquid. "morph" springs the loop into
   the spinner on her forehead and back out. A soft glow under the chrome carries a hint of who's talking. */
(function () {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const TINTS = { you: hex('#5eead4'), writing: hex('#a78bfa'), savi: hex('#fcd34d') };
  const LOOKS = {
    idle:        { vis: 0, morph: 0, tint: 'savi',    lobes: 0.7, voice: 0, flow: 0.08 },
    listening:   { vis: 1, morph: 0, tint: 'you',     lobes: 1.0, voice: 1, flow: 0.08 },
    writing:     { vis: 1, morph: 0, tint: 'writing', lobes: 0.7, voice: 0, flow: 0.22 },
    talking:     { vis: 1, morph: 0, tint: 'savi',    lobes: 1.0, voice: 1, flow: 0.10 },
    thinking:    { vis: 1, morph: 1, tint: 'savi',    lobes: 0.4, voice: 0, flow: 0.16 },
    downloading: { vis: 1, morph: 0, tint: 'writing', lobes: 0.6, voice: 0, flow: 0.14 },
    downloaded:  { vis: 1, morph: 0, tint: 'you',     lobes: 0.6, voice: 0, flow: 0.14 },
  };
  // the chrome: dark steel to pure white, a little cool in the highlights
  const RAMP = [[0, '#07080b'], [0.2, '#262a33'], [0.4, '#6f7787'], [0.58, '#c3cad6'], [0.74, '#eef1f7'], [0.88, '#fdfdff'], [1, '#ffffff']].map(([p, c]) => [p, hex(c)]);
  // a tube's cross-section, outside in: [width share, brightness offset]
  const LAYERS = [[1.0, -0.42], [0.8, -0.18], [0.6, 0.04], [0.36, 0.24], [0.13, 0.52]];
  // thin-film colour: a pastel rainbow, like oil on chrome or a soap bubble
  const film = (h, l = 0.68, sat = 0.9) => toRgb([((h % 360) + 360) % 360, sat, l]);
  const N = 140, TAU = Math.PI * 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrap = a => ((a % TAU) + TAU) % TAU;
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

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
  function spring(s, target, dt, k, zeta) {
    const c = 2 * zeta * Math.sqrt(k);
    s.v += (-k * (s.x - target) - c * s.v) * dt;
    s.x += s.v * dt;
  }
  function toHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function toRgb([h, s, l]) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }
  function mixHue(from, to, t) {
    const a = toHsl(from), b = toHsl(to);
    const dh = ((((b[0] - a[0]) % 360) + 540) % 360) - 180;
    return toRgb([(((a[0] + dh * t) % 360) + 360) % 360, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
  }
  function voiceLevel(t, seed) {
    const a = Math.sin(t * 7.3 + seed) * 0.5 + Math.sin(t * 3.1 + seed * 2) * 0.35 + Math.sin(t * 11.7 + seed * 3) * 0.25;
    const phrase = Math.sin(t * 0.9 + seed) > -0.55 ? 1 : 0.1;
    return clamp01((a + 0.45) * phrase);
  }

  class SaviChrome {
    /**
     * @param canvas  the <canvas> to draw on
     * @param opts    box: her button's size in px; pad: room around it; scale: 1 at actual size;
     *                wobble, thickness, glow, iridescence, sparkle, tint: 1 = default (tint 0 = pure silver glow)
     */
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.o = Object.assign({ box: 64, pad: 28, scale: 1, forehead: [0.03, -0.2], gap: 5, tail: 0.72, spin: 1.1, radius: 0.13,
        wobble: 1, thickness: 1, glow: 1, iridescence: 1, tint: 1, sparkle: 1, speed: 1 }, opts);
      this.state = 'idle';
      this.look = LOOKS.idle;
      this.progress = 1;
      this.t = 0; this.flowAt = 0; this.spinA = -Math.PI / 2;
      this.vis = { x: 0, v: 0 }; this.morph = { x: 0, v: 0 };
      this.tintC = TINTS.savi.slice();
      this.lobes = 0.7; this.level = 0; this.flow = 0.08;
      this.seed = Math.random() * 10;
      this.size();
      this.reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.onReduce = () => (this.reduce.matches ? this.stop() : this.start());
      this.reduce?.addEventListener?.('change', this.onReduce);
      this.reduce?.matches ? this.still() : this.start();
    }

    size() {
      // her button may be taller than it is wide: boxW × boxH (both default to box)
      this.bw = this.o.boxW || this.o.box; this.bh = this.o.boxH || this.o.box;
      const dpr = window.devicePixelRatio || 1;
      this.cw = this.bw + this.o.pad * 2; this.ch = this.bh + this.o.pad * 2;
      const css = Math.max(this.cw, this.ch);
      this.css = css; this.dpr = dpr;
      // Everything is drawn on canvases that aren't on the page, and only the result is copied to the one that is.
      // (A blur on a canvas that's on the page makes Chrome work out the page's styles there and then, in our name: if
      // Spawn's background was just about to load, it counted as ours and couldn't use the copy Spawn had preloaded.)
      this.stage ??= document.createElement('canvas');
      this.off ??= document.createElement('canvas');
      this.aura ??= document.createElement('canvas');
      this.fringe ??= document.createElement('canvas');
      for (const c of [this.canvas, this.stage, this.off, this.aura, this.fringe]) { c.width = Math.round(this.cw * dpr); c.height = Math.round(this.ch * dpr); }
      this.canvas.style.width = this.cw + 'px'; this.canvas.style.height = this.ch + 'px';
      this.front = this.canvas.getContext('2d');
      this.ctx = this.stage.getContext('2d');
      this.octx = this.off.getContext('2d');
      this.actx = this.aura.getContext('2d');
      this.fctx = this.fringe.getContext('2d');
    }

    set(state, extra = {}) {
      this.state = state;
      this.look = LOOKS[state] || LOOKS.idle;
      this.progress = 'progress' in extra ? extra.progress : state === 'downloading' ? this.progress : 1;
      if (this.reduce?.matches) this.still();
    }
    setProgress(p) { this.progress = clamp01(p); if (this.reduce?.matches) this.still(); }
    setOptions(o) { Object.assign(this.o, o); this.size(); if (this.reduce?.matches) this.still(); }

    start() {
      if (this.raf) return;
      let last = performance.now();
      const tick = now => {
        this.step(Math.min(0.05, (now - last) / 1000) * this.o.speed);
        last = now;
        this.draw();
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.still(); }
    destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.reduce?.removeEventListener?.('change', this.onReduce); }

    still() { // Reduce Motion: where things end up, no movement
      const L = this.look;
      this.vis = { x: L.vis, v: 0 }; this.morph = { x: L.morph, v: 0 };
      this.tintC = TINTS[L.tint].slice();
      this.lobes = L.lobes; this.level = L.voice * 0.4; this.flow = L.flow;
      this.draw();
    }

    step(dt) {
      const L = this.look;
      this.t += dt;
      spring(this.vis, L.vis, dt, 60, 0.8);
      spring(this.morph, L.morph, dt, 55, 0.5);
      const k = 1 - Math.exp(-dt * 4);
      this.tintC = mixHue(this.tintC, TINTS[L.tint], 1 - Math.exp(-dt * 5));
      this.lobes = lerp(this.lobes, L.lobes, k);
      this.flow = lerp(this.flow, L.flow, k);
      const v = L.voice ? voiceLevel(this.t, this.seed) : 0;
      this.level = lerp(this.level, v, 1 - Math.exp(-dt * (v > this.level ? 14 : 5)));
      this.flowAt += dt * this.flow;
      this.spinA += dt * TAU * this.o.spin * (1 + Math.min(1, Math.abs(this.morph.v) * 0.3));
    }

    // strand 0: the main band; strand 1: a thinner strand that drifts out of step and melts back in
    band(strand) {
      const { gap, scale: s, forehead, radius, tail, wobble, thickness } = this.o;
      const bw = this.bw, bh = this.bh, box = Math.min(bw, bh), c = this.cw / 2, cy0 = this.ch / 2, t = this.t, m = this.morph.x, mc = clamp01(m), vis = clamp01(this.vis.x), lvl = this.level;
      const ph2 = strand ? 0.8 : 0, amp2 = strand ? 1.3 : 1, wid2 = strand ? 0.55 : 1;
      const grow = gap * s * (0.3 + 0.7 * vis) + s * (0.5 * Math.sin(t * 1.4) + 1.2 * lvl);
      const Rx = bw / 2 + grow, Ry = bh / 2 + grow;
      const A = s * wobble * this.lobes * (1.5 + 1.9 * lvl);
      const fx = c + forehead[0] * bw, fy = cy0 + forehead[1] * bh, r = radius * box;
      const W = 4.6 * s * thickness * wid2;
      const swirl = mc * 0.9;
      const drawn = this.state === 'downloading' ? this.progress : 1;
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * lerp(drawn, 1, mc);
        const th = -Math.PI / 2 + TAU * u + swirl;
        const cs = Math.cos(th), sn = Math.sin(th);
        const se = 1 / Math.pow(Math.pow(Math.abs(cs), 5) + Math.pow(Math.abs(sn), 5), 1 / 5);
        // a few slow lobes, and a small fifth for a little more wave
        const wave = 0.5 * Math.sin(2 * th + t * 0.7 + ph2) + 0.32 * Math.sin(3 * th - t * 0.9 + 1.3 - ph2) + 0.18 * Math.sin(5 * th + t * 1.3 + 2 * ph2);
        const d = A * amp2 * wave;
        const bx = c + (Rx * se + d) * cs, by = cy0 + (Ry * se + d) * sn;
        const bw = W * (0.7 + 0.6 * (0.5 + 0.5 * Math.sin(th - t * 1.2 + ph2))) * (1 + 0.3 * lvl);
        const ph = this.spinA - TAU * tail * (1 - i / N);
        const rr = r * (1 + 0.07 * wobble * Math.sin(2 * ph + t * 2.6) + 0.04 * wobble * Math.sin(3 * ph - t * 3.3));
        const sx = fx + rr * Math.cos(ph) + 0.4 * s * wobble * Math.sin(t * 2.1);
        const sy = fy + rr * Math.sin(ph) + 0.4 * s * wobble * Math.cos(t * 1.7);
        const sw = W * 0.8 * (0.18 + 0.82 * Math.pow(i / N, 1.3));
        // how much this spot bulges: drives the colour fringes
        const bump = clamp01(Math.abs(wave) / 0.85) * (1 - mc) + 0.25 * mc;
        pts.push({ x: lerp(bx, sx, m), y: lerp(by, sy, m), w: Math.max(0.5, lerp(bw, sw, mc)), u: i / N, bump });
      }
      // outward normals from the drawn shape itself, pointing away from its centre
      const cx = lerp(c, fx, mc), cy = lerp(cy0, fy, mc);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = b.y - a.y, ny = -(b.x - a.x);
        const len = Math.hypot(nx, ny) || 1;
        nx /= len; ny /= len;
        if (nx * (pts[i].x - cx) + ny * (pts[i].y - cy) < 0) { nx = -nx; ny = -ny; }
        pts[i].nx = nx; pts[i].ny = ny;
      }
      return { pts, fx, fy };
    }

    // which way a spot faces decides its shine: lit from the top left, with reflections sliding along
    shine(p) {
      const phi = Math.atan2(p.ny, p.nx), f = this.flowAt * TAU;
      return 0.4 + 0.24 * Math.cos(phi + 2.36) + 0.38 * Math.sin(2 * phi + f) + 0.18 * Math.sin(5 * phi - f * 1.6);
    }

    tailMask(ctx, fx, fy, strength) {
      const { tail } = this.o;
      const g = ctx.createConicGradient(0, fx, fy);
      const head = wrap(this.spinA);
      for (let k = 0; k <= 48; k++) {
        const ang = (k / 48) * TAU;
        let a;
        if (wrap(ang - head) < 0.45) a = 1;
        else {
          const f = wrap(head - ang) / (TAU * tail);
          a = f <= 1 ? 0.05 + 0.95 * Math.pow(1 - f, 1.4) : 0.03;
        }
        g.addColorStop(k / 48, `rgba(0,0,0,${lerp(1, a, strength).toFixed(3)})`);
      }
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.cw, this.ch);
      ctx.globalCompositeOperation = 'source-over';
    }

    // little four-point star glints where the light catches hardest; they twinkle and slide with the reflections
    sparkle(ctx, glints, alpha) {
      const amount = this.o.sparkle;
      if (!amount || alpha < 0.05 || !glints.length) return;
      const s = this.o.scale, picked = [];
      glints.sort((a, b) => b[0] - a[0]);
      for (const [v, q] of glints) {
        if (v < 0.9) break;
        if (picked.some(p => Math.hypot(p.x - q.x, p.y - q.y) < 22 * s)) continue;
        picked.push(q);
        if (picked.length === 3) break;
      }
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      picked.forEach((q, k) => {
        const tw = 0.55 + 0.45 * Math.sin(this.t * (2.3 + k) + k * 2.1); // twinkle
        const L = s * amount * (3 + 4 * tw) * (0.7 + 0.3 * this.level + 0.3);
        ctx.globalAlpha = alpha * Math.min(1, amount) * (0.5 + 0.5 * tw);
        for (const [dx, dy, len] of [[1, 0, L], [0, 1, L], [0.7071, 0.7071, L * 0.45], [0.7071, -0.7071, L * 0.45]]) {
          const g = ctx.createLinearGradient(q.x - dx * len, q.y - dy * len, q.x + dx * len, q.y + dy * len);
          g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = g; ctx.lineWidth = Math.max(0.6, 0.55 * s);
          ctx.beginPath(); ctx.moveTo(q.x - dx * len, q.y - dy * len); ctx.lineTo(q.x + dx * len, q.y + dy * len); ctx.stroke();
        }
        const r = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, 1.8 * s);
        r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = r; ctx.beginPath(); ctx.arc(q.x, q.y, 1.8 * s, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    }

    stroke(ctx, p, q, width, color, offset = 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * offset, p.y + p.ny * offset);
      ctx.lineTo(q.x + q.nx * offset, q.y + q.ny * offset);
      ctx.stroke();
    }

    draw() {
      const shown = this.paint(), { front } = this;
      front.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (shown) front.drawImage(this.stage, 0, 0);
    }
    /** Returns whether there's anything to see. */
    paint() {
      const { ctx, octx, actx, css, dpr } = this;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.stage.width, this.stage.height);
      const vis = clamp01(this.vis.x);
      if (vis < 0.01) return false;
      const main = this.band(0), extra = this.band(1);
      const strands = [extra.pts, main.pts];
      const s = this.o.scale, mc = clamp01(this.morph.x);
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, this.cw, this.ch);
      octx.lineCap = 'round';
      const ir = this.o.iridescence, f = this.flowAt * 360;
      // 1. hairline rainbow edges, just past the band, a touch wider on the bulges, softened
      if (ir > 0) {
        const { fctx } = this;
        fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        fctx.clearRect(0, 0, this.cw, this.ch);
        fctx.lineCap = 'round';
        for (const pts of strands) {
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i - 1], q = pts[i];
            const d = s * Math.min(1.6, ir * (0.45 + 0.9 * Math.pow(q.bump, 2)));
            const hue = q.u * 720 + f * 0.8 + Math.atan2(q.ny, q.nx) * 57;
            this.stroke(fctx, p, q, d, rgb(film(hue)), q.w / 2 + d * 0.15);
            this.stroke(fctx, p, q, d, rgb(film(hue + 150)), -(q.w / 2 + d * 0.15));
          }
        }
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.globalAlpha = Math.min(1, 0.55 * ir);
        octx.filter = `blur(${(0.45 * s * dpr).toFixed(1)}px)`;
        octx.drawImage(this.fringe, 0, 0);
        octx.filter = 'none';
        octx.globalAlpha = 1;
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      // 2. the chrome tube, layer by layer across both strands so they fuse; an oil-slick sheen lives in its
      //    mid-tones (none in the blacks or the white highlights), strongest where the band bulges
      const glints = [];
      for (let li = 0; li < LAYERS.length; li++) {
        const [share, lift] = LAYERS[li];
        for (const pts of strands) {
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i - 1], q = pts[i];
            const v = clamp01(this.shine(q) + lift);
            let col = chrome(v);
            if (ir > 0) {
              const hue = q.u * 540 + f + Math.atan2(q.ny, q.nx) * 90 + li * 40;
              const amt = clamp01(ir * (0.18 + 0.55 * Math.pow(q.bump, 1.5)) * 4 * v * (1 - v));
              const tintC = film(hue, 0.35 + 0.55 * v, 0.85);
              col = [lerp(col[0], tintC[0], amt), lerp(col[1], tintC[1], amt), lerp(col[2], tintC[2], amt)];
            }
            this.stroke(octx, p, q, Math.max(0.5, q.w * share), rgb(col));
            if (li === LAYERS.length - 1 && pts === main.pts) glints.push([v, q]);
          }
        }
      }
      if (mc > 0.01) this.tailMask(octx, main.fx, main.fy, Math.pow(mc, 2));
      // 3. glow: the band's shape, blurred and tinted with who's talking
      const glow = this.o.glow * (0.8 + 0.5 * this.level);
      const tint = this.tintC.map(v => lerp(225, v, clamp01(this.o.tint)));
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.clearRect(0, 0, this.aura.width, this.aura.height);
      actx.filter = `blur(${(8 * s * dpr).toFixed(1)}px)`;
      actx.drawImage(this.off, 0, 0);
      actx.filter = 'none';
      actx.globalCompositeOperation = 'source-in';
      actx.fillStyle = rgb(tint);
      actx.fillRect(0, 0, this.aura.width, this.aura.height);
      // the glow goes outward only: keep it off her portrait
      actx.globalCompositeOperation = 'destination-out';
      actx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const hw = this.bw / 2, hh = this.bh / 2, c0 = this.cw / 2, c1 = this.ch / 2;
      actx.filter = `blur(${(2 * s * dpr).toFixed(1)}px)`;
      actx.globalAlpha = 1 - mc; // the spinner sits on her forehead: let its glow back in there
      actx.fillStyle = '#000';
      actx.beginPath();
      actx.roundRect(c0 - hw + s, c1 - hh + s, this.bw - 2 * s, this.bh - 2 * s, Math.min(this.bw, this.bh) * 0.18);
      actx.fill();
      actx.filter = 'none';
      actx.globalAlpha = 1;
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.globalCompositeOperation = 'source-over';
      ctx.save();
      if (mc > 0.01) { // a soft dark shadow under the spinner, so silver reads against her silver hair
        ctx.globalAlpha = vis * 0.6 * mc;
        ctx.filter = `blur(${(1.6 * s * dpr).toFixed(1)}px) brightness(0)`;
        ctx.drawImage(this.off, 0, 0);
        ctx.filter = 'none';
      }
      ctx.globalAlpha = vis * 0.75 * glow;
      ctx.drawImage(this.aura, 0, 0);
      ctx.globalAlpha = vis * 0.35 * glow;
      ctx.filter = `blur(${(1.2 * s * dpr).toFixed(1)}px)`;
      ctx.drawImage(this.off, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = vis;
      ctx.drawImage(this.off, 0, 0);
      ctx.restore();
      this.sparkle(ctx, glints, vis * (1 - 0.6 * mc));
      if (this.state === 'downloading' && this.progress < 1) { // a bright tip on a download that's still filling
        const tip = main.pts[main.pts.length - 1];
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(this.t * 6);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(tip.x, tip.y, tip.w * 0.4, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
      return true;
    }
  }
  window.SaviChrome = SaviChrome;
})();
