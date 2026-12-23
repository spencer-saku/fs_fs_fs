// Push-to-talk key, in every Spawn frame: the game runs in its own frame (wall.spawn.co),
// and while you play, your key presses go there rather than to the Spawn page.
(() => {
  if (window.__saviSpeaksPtt) return;
  window.__saviSpeaksPtt = true;
  let dictation = { mode: 'off', pttKey: { code: 'Backquote', label: '`' } };
  let enableOn = 'spawn';
  let held = false;
  let hooked = true; // is this Spawn tab the one fs_fs_fs is hooked into?
  const onSpawn = /(^|\.)spawn\.co$/.test(location.hostname);

  const load = s => { if (s?.dictation) dictation = { ...dictation, ...s.dictation }; if (s) enableOn = s.enableOn || 'spawn'; };
  try {
    chrome.storage.local.get('settings').then(({ settings }) => load(settings)).catch(() => {});
    chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.settings) load(c.settings.newValue); });
    if (onSpawn) {
      chrome.runtime.sendMessage({ to: 'sw', type: 'am-i-hooked' }).then(r => { if (r) hooked = r.hooked; }).catch(() => {});
      chrome.runtime.onMessage.addListener(m => {
        if (m?.to !== 'tab') return;
        if (m.type === 'hooked') hooked = m.on;
        if (m.type === 'momentos' && m.capture?.phase === 'aim' && document.pointerLockElement) document.exitPointerLock(); // your game had the mouse: the crosshair needs it
      });
    }
  } catch { return; } // extension reloaded: this old copy is orphaned

  const send = down => { try { chrome.runtime.sendMessage({ to: 'voice', type: 'ptt', down }).catch(() => {}); } catch {} };
  const typing = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    !!el.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]'));
  const isKey = e => dictation.pttKey?.code && e.code === dictation.pttKey.code;
  const isButton = e => Number.isInteger(dictation.pttKey?.mouse) && e.button === dictation.pttKey.mouse;

  function down(e) {
    if (dictation.mode !== 'ptt' || typing(e.target)) return;
    if (!(onSpawn && hooked) && enableOn !== 'everywhere') return; // anywhere else only with "Enable on: Everywhere"
    e.preventDefault(); e.stopImmediatePropagation(); // keep the key away from the game while it's held
    if (held) return;
    held = true;
    send(true);
  }
  function up(e) {
    if (!held) return;
    e?.preventDefault?.(); e?.stopImmediatePropagation?.();
    held = false;
    send(false);
  }
  addEventListener('keydown', e => { if (isKey(e)) down(e); }, true);
  addEventListener('keyup', e => { if (isKey(e)) up(e); }, true);
  addEventListener('mousedown', e => { if (isButton(e)) down(e); }, true);
  addEventListener('mouseup', e => { if (isButton(e)) up(e); }, true);
  addEventListener('blur', () => up());
})();
