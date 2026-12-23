// Everything you've captured, in the extension's own database on this computer. Nothing is uploaded until you send it.
// Shared by the service worker, the hidden page that records, and the menu.
//   an item: { id, kind: 'shot' | 'film' | 'sound', from: 'game' | 'mic' | 'both', at, secs, w, h, size, type, name, thumb, peaks, star, game }
(() => {
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('fs-momentos', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => no(r.error);
  });
  let db = null;
  async function run(mode, fn) {
    db ??= open().catch(e => { db = null; throw e; });
    const tx = (await db).transaction(['items', 'files'], mode);
    return new Promise((ok, no) => {
      const req = fn(tx.objectStore('items'), tx.objectStore('files'));
      tx.oncomplete = () => ok(req?.result);
      tx.onerror = tx.onabort = () => no(tx.error || new Error('could not save'));
    });
  }
  const all = async () => (await run('readonly', items => items.getAll())).sort((a, b) => b.at - a.at); // newest first
  const get = id => run('readonly', items => items.get(id));
  const file = id => run('readonly', (_, files) => files.get(id));
  const remove = (...ids) => run('readwrite', (items, files) => { ids.forEach(id => { items.delete(id); files.delete(id); }); });
  const patch = async (id, change) => { const item = await get(id); if (item) await run('readwrite', items => items.put({ ...item, ...change })); };

  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'video/webm': 'webm', 'audio/wav': 'wav' };
  const WORD = { shot: 'screenshot', film: 'film', sound: 'game-sound' };
  async function add(item, blob) {
    const at = item.at || Date.now(), d = new Date(at), two = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
    const type = blob.type.split(';')[0], word = item.kind === 'sound' && item.from !== 'game' ? 'recording' : WORD[item.kind];
    const full = { star: false, ...item, at, id: `m${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, size: blob.size, type, name: `${word}-${stamp}.${EXT[type] || 'bin'}` };
    await run('readwrite', (items, files) => { files.put(blob, full.id); return items.put(full); });
    return full;
  }
  /** Over the limit (in bytes; 0 is no limit): the oldest go first. Starred ones and `spare` never do. */
  async function prune(limit, spare = []) {
    if (!limit) return 0;
    const list = await all(), gone = [];
    let used = list.reduce((n, m) => n + m.size, 0);
    for (const m of list.reverse()) {
      if (used <= limit) break;
      if (m.star || spare.includes(m.id)) continue;
      gone.push(m.id); used -= m.size;
    }
    if (gone.length) await remove(...gone);
    return gone.length;
  }
  /** Bytes to text and back, for messages (they can only carry text). */
  async function b64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.toBase64) return bytes.toBase64();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  /** A small picture of one, for the lists. */
  async function thumb(picture, w, h) {
    const c = new OffscreenCanvas(220, 128), z = Math.max(220 / w, 128 / h);
    c.getContext('2d').drawImage(picture, (220 - w * z) / 2, (128 - h * z) / 2, w * z, h * z);
    return `data:image/jpeg;base64,${await b64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }))}`;
  }
  /** What the Spawn tab and the menu need to show one. */
  const brief = ({ id, kind, from, secs, w, h, size, type, name, thumb, peaks }) => ({ id, kind, from, secs, w, h, size, type, name, thumb, peaks });
  globalThis.MOMENTOS = { all, get, file, add, patch, remove, prune, brief, thumb, b64 };
})();
