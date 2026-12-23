/* fs_fs_fs: the live microphone level in the menu, with the noise gate line you drag.
   Sound over the line is teal (heard); under it, grey (ignored). It moves only while levels are coming in. */
(function () {
  const TEAL = '#5eead4', DIM = '#3a4466', SPAN = 60; // the picture runs from -60 dB (bottom) to 0
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  class MicGate {
    constructor(canvas, { width = 332, height = 72, onchange = () => {}, onset = () => {} } = {}) {
      Object.assign(this, { c: canvas, h: height, onchange, onset, db: -60, bars: [], raf: 0 });
      this.g = canvas.getContext('2d');
      this.fit(width);
      const at = e => { const r = canvas.getBoundingClientRect(); this.move(-SPAN * ((e.clientY - r.top) / r.height * height - 4) / (height - 8)); };
      canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); this.drag = true; at(e); });
      canvas.addEventListener('pointermove', e => { if (this.drag) at(e); });
      for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { if (this.drag) { this.drag = false; this.onset(this.db); } });
      canvas.addEventListener('keydown', e => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 6, PageDown: -6 }[e.key];
        if (by) { e.preventDefault(); this.move(this.db + by); this.onset(this.db); }
      });
    }
    fit(width) { // the menu is a little narrower when it has a scrollbar
      if (!width || width === this.w) return;
      const d = window.devicePixelRatio || 1, { c, h } = this;
      this.w = width;
      c.width = Math.round(width * d); c.height = Math.round(h * d);
      c.style.width = width + 'px'; c.style.height = h + 'px';
      this.g.setTransform(d, 0, 0, d, 0, 0);
      this.soon();
    }
    move(db) { this.db = Math.round(clamp(db, -SPAN, -4)); this.onchange(this.db); this.soon(); }
    set(db) { if (!this.drag && db !== this.db) { this.db = db; this.soon(); } }
    /** Glide the line to where "Set it for me" put it. */
    glide(db) {
      const from = this.db, t0 = performance.now();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.move(db);
      const step = now => { const t = clamp((now - t0) / 450, 0, 1); this.move(from + (db - from) * (1 - Math.pow(1 - t, 3))); if (t < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
    /** levels: [[db, heard], ...], one for each 32 ms of sound */
    push(levels) { this.bars.push(...levels); this.bars.splice(0, this.bars.length - Math.floor(this.w / 4)); this.soon(); }
    soon() { this.raf ||= requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
    draw() {
      const { g, w, h } = this, y = db => 4 + (clamp(db, -SPAN, 0) / -SPAN) * (h - 8), line = y(this.db), n = this.bars.length;
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#0d1326'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(58, 68, 102, .16)'; g.fillRect(0, line, w, h - line);
      this.bars.forEach(([db, on], i) => { g.fillStyle = on ? TEAL : DIM; const t = Math.min(y(db), h - 5); g.fillRect(w - (n - i) * 4 + 1, t, 2, h - 4 - t); });
      const m = g.createLinearGradient(0, line - 1.5, 0, line + 1.5);
      m.addColorStop(0, '#fff'); m.addColorStop(0.55, '#8a93a5'); m.addColorStop(1, '#e8ecf2');
      g.fillStyle = m; g.fillRect(0, line - 1, w, 2);
      const by = clamp(line, 7, h - 7), b = g.createRadialGradient(w - 13, by - 2.5, 0, w - 11, by, 7);
      b.addColorStop(0, '#fff'); b.addColorStop(0.5, '#c3cad6'); b.addColorStop(1, '#3b414d');
      g.fillStyle = b; g.shadowColor = '#dfe4ec'; g.shadowBlur = 5;
      g.beginPath(); g.arc(w - 11, by, 6, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    }
  }
  window.MicGate = MicGate;
})();
