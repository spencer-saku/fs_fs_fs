// The toolbar menu: Savi's voice, your voice files, and dictation settings.
// Everything is saved to chrome.storage.local; the Spawn tab and the voice page pick changes up live.
(() => {
  const V = globalThis.SAVI_VOICES;
  const $ = s => document.querySelector(s);
  const ENGINE_SIZE = { unified: '660 MB', parakeet: '670 MB', moonshine: '60 MB' };
  const ENGINE_NAME = { unified: 'Parakeet Unified', parakeet: 'Parakeet v3', moonshine: 'Moonshine' }, ENGINES = Object.keys(ENGINE_NAME);
  let models = {};          // speech models you've downloaded (kept by the service worker)
  let allSites = false;     // permission for the push-to-talk key on every site
  let settings = structuredClone(V.DEFAULT_SETTINGS);
  settings.dictation.smartPauseMs = settings.dictation.pauseMs;
  let voiceName = V.DEFAULT_VOICE, custom = [];

  $('#ver').textContent = 'v' + chrome.runtime.getManifest().version;

  function voice(type, extra = {}) { chrome.runtime.sendMessage({ to: 'voice', type, ...extra }).catch(() => {}); }

  async function save(patch) { // deep-merge one change into the saved settings
    const d = { ...settings.dictation, ...(patch.dictation || {}) };
    d.phrase = { ...settings.dictation.phrase, ...(patch.dictation?.phrase || {}) };
    d.start = { ...settings.dictation.start, ...(patch.dictation?.start || {}) };
    settings = { ...settings, ...patch, dictation: d, momentos: { ...settings.momentos, ...(patch.momentos || {}) } };
    await chrome.storage.local.set({ settings });
    render();
  }

  addEventListener('fs-save', e => save(e.detail)); // from the game strip and the microphone settings

  // ---------- Voice ----------
  function fillVoices() {
    const sel = $('#voice');
    sel.innerHTML = '';
    if (custom.length) {
      const g = document.createElement('optgroup');
      g.label = 'Your voices';
      custom.forEach(n => g.append(new Option(n, n)));
      sel.append(g);
    }
    for (const [group, list] of V.VOICES) {
      const g = document.createElement('optgroup');
      g.label = group;
      list.forEach(([n, , accent]) => g.append(new Option(accent ? `${n} (${accent})` : n, n)));
      sel.append(g);
    }
    sel.value = voiceName;
    const v = V.ALL.find(x => x[0] === voiceName);
    $('#voiceVibe').textContent = v ? v[3] : custom.includes(voiceName) ? 'your voice file' : '';
    const mine = $('#mine');
    mine.innerHTML = '';
    custom.forEach(n => {
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = n;
      const rm = document.createElement('button');
      rm.textContent = '×';
      rm.title = `Remove ${n}`;
      rm.setAttribute('aria-label', `Remove ${n}`);
      rm.onclick = async () => { await V.removeVoiceFile(n); await load(); status(`removed ${n}`); };
      row.append(name, rm);
      mine.append(row);
    });
  }
  function status(text, cls = '') { const el = $('#voiceStatus'); el.textContent = text; el.className = 'status ' + cls; }

  $('#voice').onchange = async e => {
    voiceName = e.target.value;
    await chrome.storage.local.set({ voice: voiceName });
    fillVoices();
    preview();
  };
  function preview() {
    voice('play', { id: `preview-${Date.now()}`, text: V.PREVIEW_TEXT, ...V.argsFor(voiceName, custom) });
    status(dl.state === 'loading' ? 'plays when the download finishes' : `playing ${voiceName}…`);
  }
  $('#preview').onclick = preview;
  $('#speak').onchange = e => { save({ speak: e.target.checked }); if (e.target.checked) { voice('voice-status'); voice('warm'); } };
  // The menu closes when a file picker opens, so files are added in a small window of their own.
  $('#add').onclick = () => chrome.windows.create({ url: chrome.runtime.getURL('add-voice.html'), type: 'popup', width: 420, height: 340 });
  // Voices added (or the voice changed) while the menu is open show up straight away.
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && (changes.customVoices || changes.voice)) load();
  });

  // ---------- Download bars: the liquid chrome line, for Savi's voice and for the speech model ----------
  const lines = new Map(); // bar -> its line; drawn only while the bar shows
  function lineFor(box) {
    if (!lines.has(box)) {
      let line = null;
      try { line = new SaviChromeLine(box.querySelector('.line'), { width: 332 }); } catch {} // no canvas: the text still shows progress
      lines.set(box, line);
    }
    return lines.get(box);
  }
  const MB = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
  /** state: { state: idle|loading|ready|error, files: {name: {loaded,total,cached}} }; words: labels for this bar */
  function drawBar(box, st, words) {
    clearTimeout(st.hideTimer);
    if (st.state === 'idle') { box.hidden = true; lines.get(box)?.stop(); return; }
    box.hidden = false;
    const files = Object.values(st.files || {});
    const loaded = files.reduce((a, f) => a + (f.loaded || 0), 0), total = files.reduce((a, f) => a + (f.total || 0), 0);
    const pct = st.state === 'ready' ? 100 : total ? Math.min(99, (100 * loaded) / total) : 4;
    const line = lineFor(box);
    if (line && !line.reduce?.matches) line.start();
    line?.setPlaying(st.state !== 'error');
    line?.setProgress(pct / 100);
    box.setAttribute('aria-valuenow', String(Math.round(pct)));
    box.classList.toggle('done', st.state === 'ready');
    box.classList.toggle('failed', st.state === 'error');
    const cached = files.length && files.every(f => f.cached);
    box.querySelector('.dl-label').textContent = { loading: cached ? words.loading : words.downloading, ready: words.ready, error: 'download failed · retry' }[st.state];
    box.querySelector('.dl-num').textContent = st.state === 'loading' ? (total ? `${MB(loaded)} / ${MB(total)} MB` : '') : st.state === 'ready' ? '✓' : '';
    if (st.state === 'ready') st.hideTimer = setTimeout(() => { st.state = 'idle'; drawBar(box, st, words); }, 1600);
  }
  const dl = { state: 'idle', files: {}, hideTimer: 0 };          // Savi's voice
  const drawDl = () => drawBar($('#voiceDl'), dl, { downloading: 'downloading Phonon voice', loading: 'loading Phonon voice', ready: 'voice ready' });
  $('#voiceDl').onclick = () => { if (dl.state === 'error') { dl.state = 'loading'; dl.files = {}; drawDl(); voice('warm'); } };
  const md = { state: 'idle', files: {}, hideTimer: 0, engine: '' }; // the speech model
  const drawMd = () => drawBar($('#modelDl'), md, { downloading: `downloading ${ENGINE_NAME[md.engine] || 'speech model'}`, loading: `loading ${ENGINE_NAME[md.engine] || 'speech model'}`, ready: `${ENGINE_NAME[md.engine] || 'speech model'} ready` });
  $('#modelDl').onclick = () => { if (md.state === 'error') $('#download').click(); };

  // ---------- Enable on ----------
  const ALL = { origins: ['<all_urls>'] };
  const askAllSites = () => chrome.permissions.request(ALL).then(ok => { allSites = ok; render(); }).catch(() => {});
  document.querySelectorAll('#enableOn button').forEach(b => {
    b.onclick = () => {
      // Everywhere + push-to-talk: the key needs permission to work on other sites (asked right away, while you clicked)
      if (b.dataset.v === 'everywhere' && settings.dictation.mode === 'ptt' && !allSites) askAllSites();
      save({ enableOn: b.dataset.v });
    };
  });
  $('#allSites').onclick = askAllSites;
  chrome.permissions.contains(ALL).then(ok => { allSites = ok; render(); }).catch(() => {});

  // ---------- Dictation ----------
  document.querySelectorAll('#mode button').forEach(b => {
    b.onclick = () => {
      if (b.dataset.v === 'ptt' && settings.enableOn === 'everywhere' && !allSites) askAllSites();
      save({ dictation: { mode: b.dataset.v, ...(b.dataset.v !== 'off' ? { lastMode: b.dataset.v } : {}) } });
    };
  });
  document.querySelectorAll('input[name=engine]').forEach(r => {
    r.onchange = () => save({ dictation: { engine: r.value } });
  });
  $('#download').onclick = () => {
    const engine = settings.dictation.engine;
    engineState[engine] = { state: 'loading', loaded: 0, total: 0 };
    Object.assign(md, { state: 'loading', files: {}, engine });
    drawMd();
    showEngine(engine);
    voice('stt-load', { engine });
    $('#modelDl').scrollIntoView?.({ block: 'nearest' });
  };
  // Each timer has its own slider, saved setting and preview: a little face talks, stops, and a dot rides the line for exactly this wait.
  const secs = ms => `${(ms / 1000).toFixed(1)} s`;
  const waits = [['pause', 'pauseMs', 312], ['smartPause', 'smartPauseMs', 312], ['back', 'backMs', 338]].map(([id, key, width]) => {
    let demo = null;
    try { if (globalThis.PauseDemo && $(`#${id}Demo`).getContext?.('2d')) { demo = new (id === 'back' ? ResumeDemo : PauseDemo)($(`#${id}Demo`), { width, height: id === 'back' ? 46 : 40 }); demo.stop(); } } catch {}
    $(`#${id}`).oninput = e => { $(`#${id}Out`).textContent = secs(e.target.value); demo?.setPause(Number(e.target.value)); }; // live while you drag
    $(`#${id}`).onchange = e => save({ dictation: { [key]: Number(e.target.value) } });
    let on = false;
    return (ms, show, seen = show) => { // draw it, and only animate the one you can see
      $(`#${id}`).value = ms;
      $(`#${id}Out`).textContent = secs(ms);
      $(`#${id}Set`).hidden = !show;
      demo?.setPause(ms);
      if (demo && seen !== on && !demo.reduce?.matches) { if (seen) { demo.restart(); demo.start(); } else demo.stop(); }
      on = seen;
    };
  });
  // How a hands-free turn ends: only one at a time.
  document.querySelectorAll('input[name=ending]').forEach(r => {
    r.onchange = () => save({ dictation: { smart: r.value === 'smart', phrase: { on: r.value === 'phrase' } } });
  });
  $('#sendPhrase').onchange = e => save({ dictation: { phrase: { send: e.target.value.trim() || 'send it' } } });
  $('#cancelPhrase').onchange = e => save({ dictation: { phrase: { cancel: e.target.value.trim() } } });

  // The start phrase, and what happens when you talk over her
  $('#useStart').onchange = e => save({ dictation: { start: { on: e.target.checked } } });
  $('#startPhrase').onchange = e => save({ dictation: { start: { phrase: e.target.value.trim() || 'hey savi, okay savi' } } });
  const stayText = s => (Number(s) ? `${s} s` : 'off');
  $('#stay').oninput = e => { $('#stayOut').textContent = stayText(e.target.value); };
  $('#stay').onchange = e => save({ dictation: { start: { stayMs: e.target.value * 1000 } } });
  $('#autoRate').onchange = e => save({ dictation: { autoRate: e.target.checked } });
  $('#leads').onchange = e => save({ dictation: { leads: e.target.value.trim() } });
  document.querySelectorAll('#afterCut button').forEach(b => { b.onclick = () => save({ dictation: { afterCut: b.dataset.v } }); });

  // ---------- Sections: each folds to one line, and stays how you left it ----------
  let shut = { momentos: true }; // which ones are folded
  document.querySelectorAll('.sect').forEach(h => {
    const id = h.id.slice(2);
    h.onclick = () => {
      shut = { ...shut, [id]: !shut[id] };
      drawSections();
      chrome.storage.local.set({ folded: shut });
      if (!shut[id]) h.closest('section').scrollIntoView?.({ block: 'nearest' });
    };
  });
  function drawSections() {
    const d = settings.dictation, m = settings.momentos;
    document.querySelectorAll('.sect').forEach(h => { const id = h.id.slice(2); h.setAttribute('aria-expanded', String(!shut[id])); $(`#sec-${id}`).hidden = !!shut[id]; });
    $('#sum-enable').textContent = settings.enableOn === 'everywhere' ? 'everywhere' : 'Spawn only';
    $('#sum-voice').textContent = settings.speak === true ? voiceName : 'off';
    $('#sum-dict').textContent = { off: 'off', ptt: 'push-to-talk', handsfree: 'hands-free' }[d.mode];
    $('#sum-momentos').textContent = m.on ? `“${String(m.shot).split(',')[0].trim()}”` : 'by hand';
  }

  // ---------- Folds: one line per group, one open at a time ----------
  let open = null; // null: nothing chosen yet
  document.querySelectorAll('.fold').forEach(f => { f.onclick = () => { const id = f.id.slice(2); open = f.getAttribute('aria-expanded') === 'true' ? '' : id; render(); if (open) $(`#b-${id}`).scrollIntoView?.({ block: 'nearest' }); }; });
  function drawFolds(d) {
    const missing = !models[d.engine] && engineState[d.engine]?.state !== 'loading';
    const which = open ?? (missing || md.state !== 'idle' ? 'model' : ''); // no speech model yet: that comes first
    document.querySelectorAll('.fold').forEach(f => { const on = f.id === `f-${which}`; f.setAttribute('aria-expanded', String(on)); $(`#b-${f.id.slice(2)}`).hidden = !on; });
    const first = s => `“${String(s || '').split(',')[0].trim()}”`;
    const sum = {
      mic: (d.mic.label || 'System default') + (d.gateDb > -60 ? ` · ${d.gateDb} dB` : ''),
      model: models[d.engine] ? ENGINE_NAME[d.engine] + (d.engine === 'parakeet' && !models.unified ? ' · faster one available' : '') : `get ${ENGINE_NAME[d.engine]}`,
      listen: d.start.on ? `after ${first(d.start.phrase)}` : 'always',
      send: d.phrase.on ? `on ${first(d.phrase.send)}` : d.smart ? 'smart turn' : `after ${secs(d.pauseMs)}`,
      over: `resumes after ${secs(d.backMs)}`,
    };
    for (const [k, v] of Object.entries(sum)) $(`#s-${k}`).textContent = v;
    $('#s-model').classList.toggle('need', missing);
    dispatchEvent(new CustomEvent('fs-mic', { detail: { open: which === 'mic' && d.mode !== 'off', mic: d.mic, gateDb: d.gateDb } }));
    return which;
  }

  // Push-to-talk key: click, then press a key or a mouse button (not the left button).
  const keyBtn = $('#pttKey');
  let capturing = false;
  keyBtn.onclick = e => {
    if (capturing) return;
    e.stopPropagation();
    capturing = true;
    keyBtn.classList.add('waiting');
    keyBtn.textContent = 'press a key…';
  };
  function finishCapture(key) {
    capturing = false;
    keyBtn.classList.remove('waiting');
    if (key) save({ dictation: { pttKey: key } }); else render();
  }
  addEventListener('keydown', e => {
    if (!capturing) return;
    e.preventDefault();
    if (e.code === 'Escape') return finishCapture(null);
    const label = e.key.length === 1 ? e.key.toUpperCase().replace(' ', 'Space') : e.code.replace(/^(Key|Digit)/, '').replace(/(Left|Right)$/, ' $1');
    finishCapture({ code: e.code, label: e.code === 'Backquote' ? '`' : label });
  }, true);
  addEventListener('mousedown', e => {
    if (!capturing || e.button === 0) return;
    e.preventDefault();
    finishCapture({ mouse: e.button, label: ['Left', 'Middle click', 'Right click', 'Mouse back', 'Mouse forward'][e.button] || `Mouse ${e.button + 1}` });
  }, true);
  addEventListener('contextmenu', e => { if (capturing) e.preventDefault(); }, true);

  // Microphone permission: the voice page can't ask, so a small tab asks once.
  async function micPermission() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'prompt'; }
  }
  $('#allowMic').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') });

  // Model status from the voice page.
  const engineState = {};
  function engineText(engine, text, cls = '') {
    const el = document.querySelector(`em[data-engine="${engine}"]`);
    if (el) { el.textContent = text; el.className = cls; }
  }
  function downloadButton() {
    const engine = settings.dictation.engine, s = engineState[engine];
    const btn = $('#download');
    const loading = s?.state === 'loading';
    btn.disabled = !!models[engine] || loading;
    btn.textContent = models[engine] ? `✓ ${ENGINE_NAME[engine]} downloaded`
      : loading ? `Downloading ${ENGINE_NAME[engine]}…`
      : `Download ${ENGINE_NAME[engine]} · ${ENGINE_SIZE[engine]}`;
    btn.classList.toggle('need', !models[engine] && !loading && settings.dictation.mode !== 'off'); // dictation can't start without it
  }
  function showEngine(engine) {
    downloadButton();
    const s = engineState[engine];
    if (s?.state === 'error') return engineText(engine, `failed: ${s.message}`, 'err');
    if (s?.state === 'loading') {
      return engineText(engine, ''); // the wave line under the button shows it
    }
    engineText(engine, models[engine] ? '✓ downloaded' : '');
  }
  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.to !== 'tab') return;
    if (msg.type === 'stt-state') { Object.assign(engineState, msg.engines || {}); if (msg.mic) micFromVoice(msg.mic); ENGINES.forEach(showEngine); }
    if (msg.type === 'stt-progress') {
      engineState[msg.engine] = { state: 'loading', loaded: msg.loaded, total: msg.total, file: msg.file };
      if (md.engine !== msg.engine) Object.assign(md, { files: {}, engine: msg.engine });
      md.state = 'loading';
      md.files[msg.file || 'model'] = { loaded: msg.loaded, total: msg.total };
      drawMd(); showEngine(msg.engine);
    }
    if (msg.type === 'stt-ready') {
      engineState[msg.engine] = { state: 'ready' }; models[msg.engine] = true;
      if (md.state === 'loading') { md.state = 'ready'; md.engine = msg.engine; drawMd(); }
      showEngine(msg.engine);
    }
    if (msg.type === 'stt-error') {
      const engine = msg.engine || settings.dictation.engine;
      engineState[engine] = { state: 'error', message: msg.message };
      if (md.state === 'loading') { md.state = 'error'; drawMd(); }
      showEngine(engine);
    }
    if (msg.type === 'dictation') micFromVoice(msg);
    if (msg.type === 'started' && String(msg.id).startsWith('preview-')) status(`playing ${voiceName}`);
    if (msg.type === 'voice-state') {
      if (msg.state === 'ready' && dl.state !== 'loading') return; // already downloaded: no bar
      // 'idle' means nothing has started yet, but our 'warm' is on its way
      Object.assign(dl, { state: msg.state === 'idle' ? 'loading' : msg.state, files: { ...dl.files, ...msg.files } });
      drawDl();
    }
    if (msg.type === 'progress') { dl.state = 'loading'; dl.files[msg.file] = { loaded: msg.loaded, total: msg.total, cached: msg.cached }; drawDl(); }
    if (msg.type === 'ready') { if (dl.state === 'loading') { dl.state = 'ready'; drawDl(); } }
    if (msg.type === 'error') { dl.state = 'error'; drawDl(); status(`voice failed: ${msg.message}`, 'err'); }
  });
  function micFromVoice(m) {
    if (m.state === 'mic-blocked') { $('#micState').textContent = 'Microphone blocked'; $('#micState').className = 'err'; $('#allowMic').hidden = $('#micRow').hidden = false; }
  }

  async function render() {
    const d = settings.dictation;
    document.body.className = d.mode + (settings.speak === true ? '' : ' mute');
    drawSections();
    dispatchEvent(new CustomEvent('fs-momentos', { detail: { ...settings.momentos, listening: d.mode !== 'off' } }));
    document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === d.mode)));
    $('#speak').checked = settings.speak === true;
    document.querySelectorAll('#enableOn button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === settings.enableOn)));
    $('#allSitesRow').hidden = !(settings.enableOn === 'everywhere' && d.mode === 'ptt' && !allSites);
    document.querySelectorAll('input[name=engine]').forEach(r => { r.checked = r.value === d.engine; });
    if (!capturing) keyBtn.textContent = (d.pttKey?.label || '`') === '`' ? '` (backtick)' : d.pttKey.label;
    downloadButton();
    const ending = d.phrase.on ? 'phrase' : d.smart ? 'smart' : 'pause';
    document.querySelectorAll('input[name=ending]').forEach(r => { r.checked = r.value === ending; });
    const hf = d.mode === 'handsfree';
    const fold = drawFolds(d);
    waits[0](d.pauseMs, ending === 'pause', hf && ending === 'pause' && fold === 'send');
    waits[1](d.smartPauseMs, ending === 'smart', hf && ending === 'smart' && fold === 'send');
    waits[2](d.backMs, true, d.mode !== 'off' && fold === 'over');
    $('#useStart').checked = d.start.on;
    $('#startSet').hidden = !d.start.on;
    $('#startPhrase').value = d.start.phrase;
    $('#stay').value = Math.round(d.start.stayMs / 1000);
    $('#stayOut').textContent = stayText(Math.round(d.start.stayMs / 1000));
    $('#leads').value = d.leads;
    $('#autoRate').checked = d.autoRate === true;
    document.querySelectorAll('#afterCut button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === d.afterCut)));
    $('#sendPhrase').value = d.phrase.send;
    $('#cancelPhrase').value = d.phrase.cancel;
    $('.phrases').hidden = $('#phraseHint').hidden = !d.phrase.on;
    const perm = await micPermission();
    $('#micState').textContent = perm === 'granted' ? 'Microphone allowed' : perm === 'denied' ? 'Microphone blocked' : 'Microphone not allowed yet';
    $('#micState').className = perm === 'granted' ? 'ok' : perm === 'denied' ? 'err' : '';
    $('#allowMic').hidden = perm === 'granted';
    $('#micRow').hidden = perm === 'granted'; // allowed: nothing to say
  }

  async function load() {
    const got = await chrome.storage.local.get(['settings', 'voice', 'customVoices', 'sttModels', 'folded']);
    if (got.folded) shut = got.folded;
    models = got.sttModels || {};
    const s = got.settings || {};
    settings = { ...V.DEFAULT_SETTINGS, ...s,
      dictation: { ...V.DEFAULT_SETTINGS.dictation, ...(s.dictation || {}),
        phrase: { ...V.DEFAULT_SETTINGS.dictation.phrase, ...(s.dictation?.phrase || {}) },
        start: { ...V.DEFAULT_SETTINGS.dictation.start, ...(s.dictation?.start || {}) } },
      momentos: { ...V.DEFAULT_SETTINGS.momentos, ...(s.momentos || {}) } };
    settings.dictation.smartPauseMs ??= settings.dictation.pauseMs; // coming from an older version: start from the one you had
    custom = (got.customVoices || []).map(v => v.name);
    voiceName = got.voice && (custom.includes(got.voice) || V.ALL.some(v => v[0] === got.voice)) ? got.voice : V.DEFAULT_VOICE;
    fillVoices();
    render();
    ENGINES.forEach(showEngine);
  }

  // ---------- Tabs ----------
  const TABS = { settings: ['#tabSettings', '#settingsTab'], transcripts: ['#tabTranscripts', '#transcriptsTab'], momentos: ['#tabMomentos', '#momentosTab'] };
  function showTab(name) {
    for (const [k, [tab, page]] of Object.entries(TABS)) { $(tab).setAttribute('aria-selected', String(k === name)); $(page).hidden = k !== name; }
    dispatchEvent(new CustomEvent('fs-tab', { detail: name }));
  }
  for (const [k, [tab]] of Object.entries(TABS)) $(tab).onclick = () => showTab(k);

  // ---------- Transcripts: everything you've dictated, sent or not ----------
  const NOT_SENT = { scratched: 'scratched', stopped: 'never sent', failed: 'not sent' };
  function when(at) {
    const d = new Date(at), today = new Date().toDateString() === d.toDateString();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return today ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${time}`;
  }
  function drawTranscripts(list) {
    const ul = $('#txList');
    ul.innerHTML = '';
    $('#txEmpty').hidden = list.length > 0;
    $('#txCount').textContent = list.length ? `(${list.length})` : '';
    for (const t of list) {
      const li = document.createElement('li');
      li.className = 'tx' + (NOT_SENT[t.state] ? ' dim' : '');
      const p = document.createElement('p');
      p.textContent = t.text;
      const meta = document.createElement('div');
      meta.className = 'tx-meta';
      const time = document.createElement('time');
      time.dateTime = new Date(t.at).toISOString();
      time.textContent = when(t.at) + (NOT_SENT[t.state] ? ` · ${NOT_SENT[t.state]}` : '');
      const copy = document.createElement('button');
      copy.textContent = 'Copy';
      copy.onclick = () => navigator.clipboard.writeText(t.text).then(() => { copy.textContent = 'Copied'; setTimeout(() => (copy.textContent = 'Copy'), 1200); });
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = '×';
      del.title = 'Delete';
      del.setAttribute('aria-label', 'Delete');
      del.onclick = () => chrome.storage.local.get('transcripts').then(({ transcripts = [] }) =>
        chrome.storage.local.set({ transcripts: transcripts.filter(e => e.id !== t.id) }));
      meta.append(time, copy, del);
      li.append(p, meta);
      ul.append(li);
    }
  }
  chrome.storage.local.get('transcripts').then(({ transcripts = [] }) => drawTranscripts(transcripts));
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.transcripts) drawTranscripts(changes.transcripts.newValue || []);
    if (changes.sttModels) { models = changes.sttModels.newValue || {}; ENGINES.forEach(showEngine); drawFolds(settings.dictation); }
  });

  load();
  voice('stt-status'); // ask the voice page which models are loaded
  chrome.storage.local.get('settings').then(({ settings: s }) => {
    if (s?.speak !== true) return; // reading aloud is off: don't download the voice
    voice('voice-status'); // is Phonon downloaded?
    voice('warm');         // start the download now, so Preview is ready sooner
  });
})();
