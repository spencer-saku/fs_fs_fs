// The focus music player at the bottom of the menu. It's a remote control: the hidden page (music.js) plays the
// music and reports back what it's doing.
(() => {
  const $ = s => document.querySelector(s);
  const send = (what, extra = {}) => chrome.runtime.sendMessage({ to: 'voice', type: 'music', do: what, ...extra }).catch(() => {});
  const time = s => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––');
  let st = null, at = 0, dragging = false;

  let line = null;
  try { line = new SaviChromeLine($('#musicLine'), { width: 360 }); } catch {}

  function position() {
    if (!st) return 0;
    const p = st.pos + (st.playing && !st.loading ? (Date.now() - at) / 1000 : 0);
    const t = st.tracks.find(x => x.id === st.curId);
    return !st.dur ? p : t?.loop ? p % st.dur : Math.min(p, st.dur);
  }
  function tick() { // where we are in the track
    if (!st || dragging) return;
    const p = position(), t = st.tracks.find(x => x.id === st.curId), el = $('#nowStatus');
    line?.setProgress(st.dur ? p / st.dur : 0);
    $('#seek').value = st.dur ? Math.round((1000 * p) / st.dur) : 0;
    $('#seek').setAttribute('aria-valuetext', `${time(p)} of ${time(st.dur)}`);
    el.className = 'now-status' + (st.error ? ' err' : '');
    el.textContent = st.error || (!t ? 'add your own music' : st.loading ? 'loading…'
      : `${st.playing ? 'playing' : 'paused'} · ${time(p)} / ${time(st.dur)}`);
  }
  function draw() {
    const t = st.tracks.find(x => x.id === st.curId), none = !st.tracks.length;
    $('.player').classList.toggle('playing', st.playing);
    line?.setPlaying(st.playing && !st.loading);
    $('#play').setAttribute('aria-label', st.playing ? 'Pause' : 'Play');
    $('#play').disabled = $('#next').disabled = $('#seek').disabled = $('#loop').disabled = none;
    $('#loop').setAttribute('aria-pressed', String(!!t?.loop));
    $('#loop').title = t?.loop ? 'Repeating this track' : 'Loop this track';
    $('#nowName').textContent = t ? t.title : 'No tracks yet';
    $('#trackCount').textContent = st.tracks.length === 1 ? '1 track' : `${st.tracks.length} tracks`;
    $('#restore').hidden = !st.removed;
    if (document.activeElement !== $('#vol')) $('#vol').value = st.vol;
    $('#dim').checked = st.dimOn;
    list();
    tick();
  }
  let drawn = '';
  function list() {
    const key = JSON.stringify([st.curId, st.tracks]);
    if (key === drawn) return; // don't rebuild under your mouse
    drawn = key;
    const ul = $('#tracks'), scroll = ul.scrollTop;
    ul.innerHTML = '';
    for (const t of st.tracks) {
      const on = t.id === st.curId, li = document.createElement('li');
      li.className = 'trk' + (on ? ' on' : '');
      const pick = document.createElement('button'), name = document.createElement('span'), dur = document.createElement('span'), rm = document.createElement('button');
      pick.className = 'pick'; name.className = 't'; dur.className = 'd'; rm.className = 'rm';
      name.textContent = name.title = t.title;
      dur.textContent = (t.loop ? '↻ ' : '') + time(t.dur || NaN);
      if (on) pick.setAttribute('aria-current', 'true');
      pick.onclick = () => send('pick', { id: t.id });
      rm.textContent = '×';
      rm.title = 'Remove';
      rm.setAttribute('aria-label', `Remove ${t.title}`);
      rm.onclick = () => send('remove', { id: t.id });
      pick.append(name, dur);
      li.append(pick, rm);
      ul.append(li);
    }
    ul.scrollTop = scroll;
  }

  $('#play').onclick = () => send('toggle');
  $('#next').onclick = () => send('next');
  $('#loop').onclick = () => { const t = st?.tracks.find(x => x.id === st.curId); if (t) send('loop', { id: t.id, on: !t.loop }); };
  $('#now').onclick = () => {
    const open = $('#drawer').hidden;
    $('#drawer').hidden = !open;
    $('#now').setAttribute('aria-expanded', String(open));
    if (open) $('.trk.on')?.scrollIntoView?.({ block: 'nearest' });
  };
  $('#seek').oninput = e => { // the line follows your drag; the music jumps when you let go
    dragging = true;
    const f = e.target.value / 1000;
    line?.setProgress(f);
    if (st?.dur) $('#nowStatus').textContent = `${time(f * st.dur)} / ${time(st.dur)}`;
  };
  $('#seek').onchange = e => { dragging = false; if (st?.dur) send('seek', { sec: (e.target.value / 1000) * st.dur }); };
  $('#vol').oninput = e => send('vol', { vol: Number(e.target.value) });
  $('#dim').onchange = e => send('dim', { on: e.target.checked });
  $('#restore').onclick = () => send('restore');
  // The menu closes when a file picker opens, so songs are added in a small window of their own.
  $('#addTracks').onclick = () => chrome.windows.create({ url: chrome.runtime.getURL('add-music.html'), type: 'popup', width: 420, height: 360 });

  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.to !== 'menu' || msg.type !== 'music-state') return;
    st = msg; at = Date.now();
    draw();
  });
  setInterval(tick, 250);
  send('status');
  const again = setInterval(() => { if (st) clearInterval(again); else send('status'); }, 700); // no answer yet: ask again
})();
