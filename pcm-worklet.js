// Hands the recorder what's playing, a block at a time.
registerProcessor('fs-pcm', class extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.l = new Float32Array(4096); this.r = new Float32Array(4096); this.on = true; this.port.onmessage = () => { this.on = false; }; }
  process([input]) {
    const a = input[0], b = input[1] || a, len = a?.length || 128;
    if (a) { this.l.set(a, this.n); this.r.set(b, this.n); } else { this.l.fill(0, this.n, this.n + len); this.r.fill(0, this.n, this.n + len); }
    this.n += len;
    if (this.n >= 4096) { this.port.postMessage([this.l.slice(), this.r.slice()]); this.n = 0; }
    return this.on;
  }
});
