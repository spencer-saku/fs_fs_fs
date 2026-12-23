// Adding songs happens in this small window: the toolbar menu closes as soon as a file picker opens.
import { addTrack } from './music-db.js';
const list = document.getElementById('list'), drop = document.getElementById('drop'), input = document.getElementById('file');

function row(name) {
  const li = document.createElement('li'), n = document.createElement('span'), s = document.createElement('span');
  n.textContent = name;
  li.append(n, s);
  list.append(li);
  return (text, cls) => { s.textContent = text; li.className = cls; };
}

/** The song's length; rejects if Chrome can't play the file. */
const lengthOf = file => new Promise((ok, no) => {
  const a = new Audio(), url = URL.createObjectURL(file);
  const done = f => { clearTimeout(limit); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); URL.revokeObjectURL(url); f(); };
  const limit = setTimeout(() => done(() => no(new Error("can't read it"))), 15000);
  a.onloadedmetadata = () => { const d = a.duration; done(() => ok(Number.isFinite(d) ? d : 0)); };
  a.onerror = () => done(() => no(new Error("not an audio file Chrome can play")));
  a.preload = 'metadata';
  a.src = url;
});

/** How much to turn it up or down so it sits level with the bundled tracks. Very long files are left alone. */
async function levelOf(file, dur) {
  if (!dur || dur > 900) return -4;
  try {
    const buf = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer());
    let sum = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) sum += v * v;
    const rms = 10 * Math.log10(sum / (buf.length * buf.numberOfChannels) + 1e-9);
    return Math.round(Math.max(-14, Math.min(4, -19 - rms)) * 10) / 10;
  } catch { return -4; }
}

let working = Promise.resolve();
async function add(files) {
  let first = null, failed = false;
  for (const file of files) {
    const set = row(file.name);
    set('saving…', 'busy');
    try {
      const dur = await lengthOf(file), gainDb = await levelOf(file, dur);
      const id = `own-${crypto.randomUUID()}`;
      await addTrack({ id, title: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Untitled', dur, gainDb, at: Date.now() }, file);
      first ??= id;
      set('✓ added', 'ok');
    } catch (e) { failed = true; set(`✗ ${e.name === 'QuotaExceededError' ? 'no space left on this computer' : e.message}`, 'err'); }
  }
  if (first) await chrome.runtime.sendMessage({ to: 'voice', type: 'music', do: 'added', id: first }).catch(() => {}); // starts playing it
  if (first && !failed) setTimeout(() => window.close(), 1800);
}
const queue = files => { working = working.then(() => add(files)); };
input.onchange = () => { queue([...input.files]); input.value = ''; };
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); queue([...e.dataTransfer.files]); });
