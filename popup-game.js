// The header's game strip: which Spawn game fs_fs_fs is hooked into, and the button to hook into the one you're looking at.
(() => {
  const $ = s => document.querySelector(s);
  const ask = (type, extra = {}) => chrome.runtime.sendMessage({ to: 'sw', type, ...extra }).catch(() => null);
  let now = null;

  function draw(s) {
    if (!s) return;
    now = s;
    const { mode, target: t, here } = s, elsewhere = mode === 'single' && here && here.id !== t?.id;
    $('#game').dataset.state = t ? 'on' : here || s.games ? 'ask' : 'none';
    $('#gameName').textContent = t ? t.game || 'Between games' : s.games ? 'Not hooked in' : 'No Spawn game';
    $('#gameName').title = t?.game || '';
    $('#gameSub').textContent = t ? (t.game ? `@${t.owner}${t.branch ? ` · ${t.branch}` : ''}` : 'this tab left its game')
      : s.games ? (here ? 'pick this game, or another tab' : 'open the game you want, then this menu') : 'open one, or reload its tab';
    $('#gameNow').disabled = !t || t.id === here?.id;
    $('#hook').hidden = !elsewhere;
    if (elsewhere) $('#hook').textContent = `Hook into ${here.game}`;
    document.querySelectorAll('#spawnMode button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === mode)));
  }
  const refresh = () => ask('target').then(draw);

  $('#hook').onclick = () => { if (now?.here) ask('hook', { tabId: now.here.id }); };
  $('#gameNow').onclick = () => { if (now?.target) { ask('show-tab', { tabId: now.target.id }); } };
  document.querySelectorAll('#spawnMode button').forEach(b => {
    b.onclick = () => dispatchEvent(new CustomEvent('fs-save', { detail: { spawnMode: b.dataset.v } })); // popup.js keeps the settings
  });
  chrome.runtime.onMessage.addListener(m => { if (m?.to === 'menu' && m.type === 'target-changed') refresh(); });
  refresh();
})();
