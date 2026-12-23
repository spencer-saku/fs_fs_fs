// The Momentos tab (everything you've captured) and its settings. The files are in this browser's own storage, so the
// menu reads them directly; the service worker does the sending.
(() => {
  const $ = s => document.querySelector(s), DB = globalThis.MOMENTOS;
  const ask = (type, extra = {}) => chrome.runtime.sendMessage({ to: 'sw', type: `momentos-${type}`, ...extra }).catch(() => null);
  const save = momentos => dispatchEvent(new CustomEvent('fs-save', { detail: { momentos } }));
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const long = s => clock(Math.max(1, Math.round(s))); // (never "0:00")
  const size = b => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : b < 10485760 ? `${(b / 1048576).toFixed(1)} MB` : b < 1073741824 ? `${Math.round(b / 1048576)} MB` : `${(b / 1073741824).toFixed(1)} GB`);
  const NAME = m => ({ shot: 'Screenshot', film: 'Film', sound: { mic: 'Microphone', game: 'Game sound', both: 'Mic + game' }[m.from] })[m.kind];
  const el = (tag, cls = '', text = '') => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  function when(at) {
    const d = new Date(at), day = n => new Date(Date.now() - n * 864e5).toDateString(), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === day(0) ? `today ${time}` : d.toDateString() === day(1) ? `yesterday ${time}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
  }

  // ---------- Settings ----------
  let set = null, key = '';
  addEventListener('fs-momentos', e => {
    set = e.detail;
    $('#moOn').checked = set.on;
    $('#moNeeds').hidden = !set.on || set.listening;
    $('#moSet').hidden = $('#moHint').hidden = !set.on;
    document.querySelectorAll('#moSet input').forEach(i => { if (document.activeElement !== i) i.value = set[i.dataset.k]; });
    document.querySelectorAll('#moFrom button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === set.from)));
    document.querySelectorAll('input[name=moAfter]').forEach(r => { r.checked = r.value === set.after; });
    $('#moSay').textContent = String(set.shot).split(',')[0].trim();
    $('#moKeep').value = String(set.keepMB);
    $('#moCopy').checked = set.copy;
    drawStore();
  });
  $('#moOn').onchange = e => save({ on: e.target.checked });
  document.querySelectorAll('#moSet input').forEach(i => { i.onchange = () => save({ [i.dataset.k]: i.value.trim() || SAVI_VOICES.DEFAULT_SETTINGS.momentos[i.dataset.k] }); });
  document.querySelectorAll('#moFrom button').forEach(b => { b.onclick = () => save({ from: b.dataset.v }); });
  document.querySelectorAll('input[name=moAfter]').forEach(r => { r.onchange = () => save({ after: r.value }); });
  $('#moKeep').onchange = e => save({ keepMB: Number(e.target.value) });
  $('#moCopy').onchange = e => save({ copy: e.target.checked });
  $('#moKey').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  function drawKey() {
    const b = $('#moKey');
    b.textContent = '';
    if (key) key.split('+').forEach(k => b.append(el('kbd', '', k))); else b.textContent = 'set one';
    $('#moEmptyKey').textContent = key ? key.replaceAll('+', ' ') : 'its shortcut';
  }
  drawKey();
  chrome.commands?.getAll().then(list => { key = list.find(c => c.name === 'grab')?.shortcut || ''; drawKey(); }).catch(() => {});

  // ---------- What's running right now ----------
  let live = null, attached = [];
  function drawLive(s) {
    live = s?.capture || null; attached = (s?.tray || []).map(m => m.id);
    const on = live?.phase === 'film' || live?.phase === 'sound';
    $('#live').hidden = !on;
    if (on) $('#liveText').textContent = `${live.phase === 'film' ? 'Filming' : 'Recording'} · ${clock(Math.max(0, (Date.now() - live.at) / 1000))}`;
    drawSend();
  }
  setInterval(() => { if (live) drawLive({ capture: live, tray: attached.map(id => ({ id })) }); }, 500);
  $('#liveStop').onclick = () => ask('stop');

  // ---------- The tab ----------
  let list = [], sel = '', many = 60, open = false, url = '', shown = '';
  const current = () => list.find(m => m.id === sel);
  async function refresh() {
    list = await DB.all().catch(() => []);
    if (!current()) sel = list[0]?.id || '';
    $('#moCount').textContent = list.length ? `(${list.length})` : '';
    if (!open) return;
    $('#moEmpty').hidden = list.length > 0;
    $('#moNow').hidden = !list.length;
    drawGrid(); drawStore();
    await drawBig();
  }
  function drawGrid() {
    const ul = $('#moGrid'), at = document.activeElement?.dataset?.id;
    ul.textContent = '';
    for (const m of list.slice(0, many)) {
      const li = el('li'), b = el('button', 'mo-tile' + (m.id === sel ? ' on' : '')), cap = m.kind === 'shot' ? size(m.size) : `${m.kind === 'film' ? '▶' : '♪'} ${long(m.secs)}`;
      b.dataset.id = m.id;
      b.setAttribute('aria-label', `${NAME(m)}${m.secs ? `, ${long(m.secs)}` : ''}, ${when(m.at)}${m.star ? ', kept' : ''}`);
      if (m.id === sel) b.setAttribute('aria-current', 'true');
      b.append(m.thumb ? Object.assign(el('img'), { src: m.thumb, alt: '' }) : wave(m), el('small', '', cap));
      if (m.star) b.append(el('span', 'star', '★'));
      b.onclick = () => { sel = m.id; drawGrid(); drawBig(true); ul.querySelector('.on')?.focus(); };
      li.append(b); ul.append(li);
    }
    if (at) ul.querySelector(`[data-id="${at}"]`)?.focus();
    $('#moMore').hidden = list.length <= many;
    $('#moMore').textContent = `Show ${Math.min(60, list.length - many)} more`;
  }
  $('#moMore').onclick = () => { many += 60; drawGrid(); };
  function wave(m) {
    const peaks = m.peaks || [], ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${peaks.length * 4} 60`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', `wave of-${m.from}`); svg.setAttribute('aria-hidden', 'true');
    peaks.forEach((v, i) => { const h = Math.max(2, v * 48), r = document.createElementNS(ns, 'rect'); r.setAttribute('x', i * 4 + 1); r.setAttribute('y', 30 - h / 2); r.setAttribute('width', 2); r.setAttribute('height', h); svg.append(r); });
    return svg;
  }
  async function drawBig() {
    const m = current(), box = $('#moBig');
    if (!m) { shown = ''; box.textContent = ''; return; }
    $('#moTitle').textContent = NAME(m) + (m.secs ? ` · ${long(m.secs)}` : '');
    $('#moMeta').textContent = `${when(m.at)} · ${size(m.size)}`;
    $('#moStar').textContent = m.star ? '★ Kept' : '☆ Keep';
    $('#moStar').setAttribute('aria-pressed', String(!!m.star));
    drawSend();
    if (shown === m.id) return; // it may be playing
    shown = m.id;
    const file = await DB.file(m.id);
    if (shown !== m.id || !file) return;
    URL.revokeObjectURL(url); url = URL.createObjectURL(file);
    box.textContent = '';
    if (m.kind === 'shot') return void box.append(Object.assign(el('img'), { src: url, alt: 'The screenshot' }));
    const player = Object.assign(el(m.kind === 'film' ? 'video' : 'audio'), { src: url, preload: 'metadata' }), play = el('button', 'btn mo-play'), line = el('i', 'mo-at');
    if (m.kind === 'film') player.poster = m.thumb;
    const draw = () => { play.textContent = player.paused ? '▶ Play' : '❚❚ Pause'; };
    player.onplay = player.onpause = draw;
    player.onended = () => { player.currentTime = 0; };
    play.onclick = player.onclick = () => (player.paused ? player.play() : player.pause());
    box.append(player, ...(m.kind === 'sound' ? [wave(m)] : []), line, play);
    draw();
    const tick = () => { if (!player.isConnected) return; line.style.width = `${(100 * player.currentTime) / (m.secs || 1)}%`; requestAnimationFrame(tick); };
    tick();
  }
  function drawSend() {
    const on = attached.includes(sel);
    $('#moSend').textContent = on ? 'Attached ✓' : 'Send to Savi';
    $('#moSend').disabled = on;
  }
  $('#moSend').onclick = () => ask('add', { id: sel });
  $('#moSave').onclick = () => { const m = current(); if (m) Object.assign(document.createElement('a'), { href: url, download: m.name }).click(); };
  $('#moStar').onclick = async () => { const m = current(); if (m) { await DB.patch(m.id, { star: !m.star }); refresh(); } };
  $('#moDel').onclick = async () => {
    const m = current(), i = list.indexOf(m);
    if (!m) return;
    if (attached.includes(m.id)) ask('drop', { id: m.id });
    await DB.remove(m.id);
    sel = (list[i + 1] || list[i - 1])?.id || '';
    refresh();
  };
  function drawStore() {
    if (!set) return;
    const used = list.reduce((n, m) => n + m.size, 0), limit = set.keepMB * 1048576;
    $('#moUsed').textContent = used ? `${size(used)} used` : 'nothing used yet';
    $('#moBar').style.width = `${limit ? Math.min(100, (100 * used) / limit) : used ? 4 : 0}%`;
    $('#moKeepNote').textContent = limit ? 'Then the oldest go first. ★ ones stay.' : 'Nothing is ever deleted for you.';
  }

  addEventListener('fs-tab', e => { open = e.detail === 'momentos'; if (open) refresh(); else document.querySelector('#moBig video, #moBig audio')?.pause(); });
  chrome.runtime.onMessage.addListener(m => {
    if (m?.to !== 'menu') return;
    if (m.type === 'momentos') drawLive(m);
    if (m.type === 'momentos-changed') refresh();
  });
  ask('state').then(drawLive);
  refresh();
})();
