// Chrome's recorder writes video as it goes, so the file never says how long it is. Spawn (and most players) need to
// know, or they can't show stills from it. This adds the length, and can cut the end off, without re-encoding anything.
const ID = { ebml: 0x1a45dfa3, segment: 0x18538067, seek: 0x114d9b74, info: 0x1549a966, cues: 0x1c53bb6b, tags: 0x1254c367, cluster: 0x1f43b675,
  scale: 0x2ad7b1, duration: 0x4489, time: 0xe7, simple: 0xa3, group: 0xa0, block: 0xa1 };

class Reader { // reads the file a few megabytes at a time
  constructor(blob) { this.blob = blob; this.at = 0; this.buf = new Uint8Array(0); }
  async bytes(from, n) {
    if (from < this.at || from + n > this.at + this.buf.length) {
      this.at = from;
      this.buf = new Uint8Array(await this.blob.slice(from, from + Math.max(n, 4 << 20)).arrayBuffer());
    }
    return this.buf.subarray(from - this.at, from - this.at + n);
  }
  /** One element's header: { id, size (null: unknown), body: where its contents start } */
  async element(at) {
    const b = await this.bytes(at, 12);
    if (b.length < 2) return null;
    let n = 1;
    while (n <= 4 && !(b[0] & (0x80 >> (n - 1)))) n++;
    if (n > 4) return null;
    let id = 0;
    for (let i = 0; i < n; i++) id = id * 256 + b[i];
    const first = b[n];
    let m = 1;
    while (m <= 8 && !(first & (0x80 >> (m - 1)))) m++;
    if (m > 8 || b.length < n + m) return null;
    let size = first & (0xff >> m), ones = size === 0xff >> m;
    for (let i = 1; i < m; i++) { size = size * 256 + b[n + i]; ones &&= b[n + i] === 0xff; }
    return { id, at, size: ones ? null : size, sizeAt: at + n, sizeLen: m, body: at + n + m };
  }
  async uint(at, n) { let v = 0; for (const x of await this.bytes(at, n)) v = v * 256 + x; return v; }
}
const sizeBytes = (n, len = 8) => { const b = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } b[0] |= 0x80 >> (len - 1); return b; };
const unknown = len => { const b = new Uint8Array(len).fill(0xff); b[0] = 0xff >> (len - 1); return b; };

/** Returns { blob, secs }: the same film with its length written in, ending at `cut` seconds if that's sooner. */
export async function tidyWebm(blob, cut = Infinity) {
  const r = new Reader(blob), head = await r.element(0);
  if (head?.id !== ID.ebml) throw new Error('not a webm file');
  const seg = await r.element(head.body + head.size);
  if (seg?.id !== ID.segment) throw new Error('not a webm file');
  let at = seg.body, scale = 1e6, last = 0, gap = 0.033;
  const parts = [], keep = (a, b) => { if (b > a) parts.push(blob.slice(a, b)); };
  let infoAt = -1, info = null; // where the new Info goes in `parts`
  read: while (at < blob.size) {
    const el = await r.element(at);
    if (!el) break;
    const end = el.size === null ? blob.size : Math.min(blob.size, el.body + el.size);
    if (el.id === ID.cluster) {
      let p = el.body, base = 0, some = false;
      while (p < end) {
        const c = await r.element(p);
        if (!c || [ID.cluster, ID.cues, ID.tags].includes(c.id)) break; // (an open-ended cluster runs until the next one)
        if (c.id === ID.time) base = await r.uint(c.body, c.size);
        if (c.id === ID.simple || c.id === ID.group) {
          const block = c.id === ID.simple ? c : await r.element(c.body), head = await r.bytes(block.body, 3);
          const t = ((base + ((((head[1] << 8) | head[2]) << 16) >> 16)) * scale) / 1e9; // (the track number is one byte: there are only two)
          if (t > cut) { // the end you asked for
            if (some) close(el, p);
            break read;
          }
          if (t > last) { gap = Math.min(0.1, t - last); last = t; }
          some = true;
        }
        p = c.size === null ? end : c.body + c.size;
      }
      p = Math.min(p, blob.size);
      close(el, p);
      at = p;
      continue;
    }
    if (el.id === ID.info) {
      let p = el.body;
      const kept = [];
      while (p < end) {
        const c = await r.element(p);
        if (!c || c.size === null) break;
        const next = c.body + c.size;
        if (c.id === ID.scale) scale = await r.uint(c.body, c.size);
        if (c.id !== ID.duration) kept.push((await r.bytes(p, next - p)).slice());
        p = next;
      }
      info = kept; infoAt = parts.push(null) - 1;
    } else if (el.id !== ID.seek && el.id !== ID.cues) keep(at, end); // (those two are lists of places in the file, which have moved)
    at = end;
  }
  function close(el, end) { // a cluster, rewritten to end here
    keep(el.at, el.sizeAt);
    parts.push(sizeBytes(end - el.body));
    keep(el.body, end);
  }
  if (infoAt < 0) throw new Error('no header in the film');
  const secs = last + gap, dur = new Uint8Array(11);
  dur.set([0x44, 0x89, 0x88]);
  new DataView(dur.buffer).setFloat64(3, (secs * 1e9) / scale);
  const body = [...info, dur], len = body.reduce((n, b) => n + b.length, 0);
  parts[infoAt] = new Blob([new Uint8Array([0x15, 0x49, 0xa9, 0x66]), sizeBytes(len), ...body]);
  return { blob: new Blob([blob.slice(0, seg.sizeAt), unknown(seg.sizeLen), ...parts], { type: 'video/webm' }), secs };
}
