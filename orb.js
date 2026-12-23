/* fs_fs_fs: the toolbar orb as molten chrome. Draws the real icon, bent.
   At rest it is exactly the icon. As `amp` rises the ball loses its roundness, its inside turns to liquid chrome
   that spirals in on itself, and red, green and blue come apart at the edge and flare off the bulges.
   Plain arithmetic on a small grid, so the service worker can run it for every frame. */
(function () {
  const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  // dark steel -> mid grey -> white, with hard-ish steps like reflections in chrome
  const RAMP = [[0, 0.05], [0.2, 0.16], [0.38, 0.46], [0.52, 0.8], [0.66, 0.96], [1, 1]];
  function chrome(v) { for (let i = 1; i < RAMP.length; i++) if (v <= RAMP[i][0]) { const [a, p] = RAMP[i - 1], [b, q] = RAMP[i]; return mix(p, q, (v - a) / (b - a)); } return 1; }

  class Orb {
    /** @param tex {data,width} the icon's pixels, any size; the ball fills it edge to edge */
    constructor(tex) { this.tex = tex; }
    sample(u, v, c) { // u, v in -1..1
      const { data, width: n } = this.tex, x = clamp(Math.round((u * 0.5 + 0.5) * n - 0.5), 0, n - 1), y = clamp(Math.round((v * 0.5 + 0.5) * n - 0.5), 0, n - 1);
      return data[(y * n + x) * 4 + c] / 255;
    }
    /** @returns RGBA pixels. t seconds; amp 0..1 how molten; flare 0..1 colour at the edge; tint [r,g,b] 0..1 for the flare, or null */
    render(size, t, { amp = 0, flare = amp, tint = null, ss = size > 64 ? 2 : 3 } = {}) {
      const out = new Uint8ClampedArray(size * size * 4), R0 = mix(0.985, 0.8, smooth(0, 0.35, amp));
      const acc = [0, 0, 0, 0];
      for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
        acc[0] = acc[1] = acc[2] = acc[3] = 0;
        for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 2 - 1, y = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
          const r = Math.hypot(x, y), th = Math.atan2(y, x);
          // the outline: slow big lobes and a quicker ripple, never quite repeating
          const w = 0.5 * Math.sin(2 * th + 1.9 * t) + 0.33 * Math.sin(3 * th - 2.7 * t + 1.2) + 0.2 * Math.sin(5 * th + 4.1 * t + 2.4);
          const R = R0 * (1 + 0.24 * amp * w), bump = smooth(-0.25, 0.8, w);
          const split = 0.1 * flare * (0.35 + 0.65 * bump), lead = Math.cos(th - 0.8 * t); // which colour leads turns slowly round the ball
          let a = 0, fold = 1; const col = [0, 0, 0];
          if (amp > 0.01 && r < R * 1.1) { // the liquid: a point is pushed about by waves that push each other, and sinks inward
            const pull = 1 + 0.35 * Math.sin(1.3 * t + 2.2 * r / R), cx = 0.16 * Math.sin(0.9 * t), cy = 0.16 * Math.cos(1.1 * t);
            let u = (x / R - cx) * 1.5 * pull, v = (y / R - cy) * 1.5 * pull;
            for (let n = 1; n <= 3; n++) { const du = 0.62 / n * Math.sin(n * 1.7 * v + 1.5 * t + n * 1.3), dv = 0.62 / n * Math.cos(n * 1.5 * u - 1.2 * t + n * 2.1); u += du; v += dv; }
            fold = 0.68 + 0.5 * Math.sin(2.5 * u + 1.6 * v - 2.1 * t + 1.4 * r / R) - 0.13 * (0.6 * x + y);
          }
          for (let c = 0; c < 3; c++) {
            const rho = r / (R * (1 + split * (1 - c) * lead));
            const cover = 1 - smooth(1 - 0.03, 1 + 0.03, rho);
            if (cover > 0) {
              const q = Math.min(rho, 0.999), k = amp * 1.1 * (1 - q);
              let v = this.sample(q * Math.cos(th + k * Math.sin(t)), q * Math.sin(th + k * Math.sin(t)), c);
              if (amp > 0.01) { // liquid chrome, folding in on itself; the colours part only near the edge
                const part = (c - 1) * lead * flare * (0.04 + 0.28 * q * q * q);
                const m = smooth(0.02, 0.45, amp) * (1 - 0.7 * smooth(0.8, 0.98, q));
                v = mix(v, chrome(clamp(fold + part)), m);
              }
              col[c] = v * cover; a = Math.max(a, cover);
            }
          }
          if (flare > 0.01 && r > R * 0.97) { // light thrown off the bulges
            const g = Math.min(1, (tint ? 1.25 * Math.sqrt(flare) : 0.95 * flare) * (tint ? 0.6 + 0.4 * bump : 0.25 + 0.75 * bump) * Math.exp(-(r / R - 0.97) * (tint ? 4.5 : 9)) * smooth(1.42, 1.0, r)), h = 1.5 * th + 1.3 * t;
            for (let c = 0; c < 3; c++) {
              const film = 0.5 + 0.5 * Math.cos(h - c * 2.1), f = tint ? mix(film, tint[c], 0.93) : film;
              col[c] = col[c] + f * g * (1 - a);
            }
            a = a + g * (1 - a);
          }
          acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]; acc[3] += a;
        }
        const i = (py * size + px) * 4, A = acc[3];
        if (A > 0) { for (let c = 0; c < 3; c++) out[i + c] = 255 * clamp(acc[c] / A); out[i + 3] = (255 * A) / (ss * ss); }
      }
      return out;
    }
    /** Half the size, averaged: the 16px icon from the 32px one. */
    static half(src, size) {
      const h = size / 2, out = new Uint8ClampedArray(h * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((y * 2 + dy) * size + x * 2 + dx) * 4, A = src[i + 3]; r += src[i] * A; g += src[i + 1] * A; b += src[i + 2] * A; a += A; }
        const o = (y * h + x) * 4; if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; } out[o + 3] = a / 4;
      }
      return out;
    }
  }
  globalThis.FsOrb = Orb;
})();
