// Where your music lives: the extension's own database on this computer. Nothing is uploaded.
// Shared by the hidden page that plays it (music.js) and the "Add tracks" window (add-music.js).
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('savi-music', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('tracks', { keyPath: 'id' }); // names, lengths, levels
    r.result.createObjectStore('audio');                     // id -> the audio file
    r.result.createObjectStore('state');                     // what was playing, volume
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let db = null;
/** Runs `fn(tx)` in one transaction and resolves with its request's result once everything is saved. */
async function run(stores, mode, fn) {
  db ??= open().catch(e => { db = null; throw e; });
  const tx = (await db).transaction(stores, mode);
  return new Promise((ok, no) => {
    const req = fn(tx);
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => no(tx.error || new Error('could not save'));
  });
}
export const ownTracks = async () => (await run(['tracks'], 'readonly', tx => tx.objectStore('tracks').getAll())).sort((a, b) => a.at - b.at);
export const audioFile = id => run(['audio'], 'readonly', tx => tx.objectStore('audio').get(id));
export const addTrack = (track, file) => run(['tracks', 'audio'], 'readwrite', tx => { tx.objectStore('audio').put(file, track.id); return tx.objectStore('tracks').put(track); });
export const removeTrack = id => run(['tracks', 'audio'], 'readwrite', tx => { tx.objectStore('audio').delete(id); return tx.objectStore('tracks').delete(id); });
export const getState = () => run(['state'], 'readonly', tx => tx.objectStore('state').get('player'));
export const setState = s => run(['state'], 'readwrite', tx => tx.objectStore('state').put(s, 'player'));
