// Momentos, the service worker's part: it holds what's going on (so it survives this worker being put to sleep), gets the
// key to the Spawn tab from Chrome, and saves what you capture.
//   capture   null, or { phase, kind, tabId, … }
//               locked   Chrome wants you to press our shortcut (or open the menu) once before we may look at the tab
//               aim      the crosshair is up       pick   "Record what?"
//               film, sound   recording since `at`       saving
//   tray      captures waiting to go with your next message
const Momentos = (() => {
  const DB = globalThis.MOMENTOS;
  const state = async () => { const s = await chrome.storage.session.get(['capture', 'tray']); return { capture: s.capture || null, tray: s.tray || [] }; };
  const running = c => c?.phase === 'film' || c?.phase === 'sound';

  /** Changes what's going on and tells everyone: the tab, the voice page (it listens for "stop filming"), the menu, the icon. */
  async function set(change, extra = {}) {
    await chrome.storage.session.set(change);
    const now = await state(), to = now.capture?.tabId ?? extra.tabId ?? await target();
    icon.observe({ type: 'capturing', on: running(now.capture) });
    chrome.runtime.sendMessage({ to: 'menu', type: 'momentos', ...now }).catch(() => {});
    if (await hasVoicePage()) chrome.runtime.sendMessage({ to: 'offscreen', type: 'capture-state', capture: now.capture, waiting: now.tray.length }).catch(() => {});
    if (to != null) return chrome.tabs.sendMessage(to, { to: 'tab', type: 'momentos', ...now, ...extra }).catch(() => {});
  }
  const say = (text, tabId) => (tabId != null ? chrome.tabs.sendMessage(tabId, { to: 'tab', type: 'momentos-say', text }).catch(() => {}) : toTab({ type: 'momentos-say', text }));
  const toRecorder = async msg => { await ensureVoice(); return chrome.runtime.sendMessage({ ...msg, to: 'offscreen' }); };
  const streamOf = tabId => chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  const needsKey = e => /invoked|activeTab|<all_urls>|permission/i.test(String(e?.message || e));
  const drop = tabId => set({ capture: null }, { over: 'cancelled', tabId });

  async function lock(kind, tabId, more = {}) {
    const key = (await chrome.commands.getAll().catch(() => [])).find(c => c.name === 'grab')?.shortcut || '';
    return set({ capture: { phase: 'locked', kind, tabId, key, ...more } });
  }
  function failed(e, tabId) { console.warn('[fs_fs_fs] momentos', e); say(`couldn't capture it: ${String(e?.message || e).slice(0, 80)}`, tabId); return drop(tabId); }

  /** kind: 'shot' | 'film' | 'sound'. from: skip "Record what?". One at a time: the menu may ask twice as it opens. */
  let wanting = null;
  const want = (kind, from) => (wanting ??= begin(kind, from).finally(() => { wanting = null; }));
  async function begin(kind, from) {
    const now = (await state()).capture;
    if (running(now) || now?.phase === 'saving') return say(now.phase === 'film' ? 'stop filming first' : 'stop recording first');
    const tabId = await target(), tab = tabId != null && await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || (!tab.active && kind !== 'sound')) { icon.show('send-failed'); return drop(tabId); } // your game isn't on screen: nothing to see
    if (now?.phase === 'pick') await toRecorder({ type: 'capture', do: 'cancel' }).catch(() => {});

    if (kind === 'shot') {
      try {
        await chrome.tabs.sendMessage(tabId, { to: 'tab', type: 'momentos-hide' }).catch(() => {}); // our own things aren't part of the picture
        const look = () => chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        const pic = await look().catch(async e => { if (!/PER_SECOND/.test(e?.message)) throw e; await new Promise(r => setTimeout(r, 700)); return look(); });
        return await set({ capture: { phase: 'aim', kind, tabId } }, { pic });
      } catch (e) { return needsKey(e) ? lock(kind, tabId) : failed(e, tabId); }
    }
    if (kind === 'film') {
      try { await streamOf(tabId); } catch (e) { return needsKey(e) ? lock(kind, tabId) : failed(e, tabId); } // better to find out before you've drawn the box
      return set({ capture: { phase: 'aim', kind, tabId } });
    }
    from ||= (await getSettings()).momentos.from;
    if (from !== 'ask') return sound(from, tabId);
    const streamId = await streamOf(tabId).catch(() => null); // without it there's still the microphone
    await set({ capture: { phase: 'pick', kind, tabId, game: !!streamId } });
    toRecorder({ type: 'capture', do: 'pick', streamId }).catch(() => {});
  }

  async function sound(from, tabId) {
    let streamId = null;
    const { capture } = await state(); // (if the picker's up, it's already listening to the game for the levels)
    if (from !== 'mic' && !(capture?.phase === 'pick' && capture.game)) try { streamId = await streamOf(tabId); } catch (e) {
      await toRecorder({ type: 'capture', do: 'cancel' }).catch(() => {});
      return needsKey(e) ? lock('sound', tabId, { from }) : failed(e, tabId);
    }
    await set({ capture: { phase: 'starting', kind: 'sound', from, tabId } });
    return toRecorder({ type: 'capture', do: 'sound', from, streamId });
  }
  async function film(rect, view) {
    const { capture } = await state();
    if (capture?.phase !== 'aim') return;
    let streamId;
    try { streamId = await streamOf(capture.tabId); } catch (e) { return needsKey(e) ? lock('film', capture.tabId) : failed(e, capture.tabId); }
    await set({ capture: { ...capture, phase: 'starting', rect } });
    return toRecorder({ type: 'capture', do: 'film', streamId, rect, view });
  }
  async function stop(cutAt) {
    const { capture } = await state();
    if (!running(capture)) return;
    await set({ capture: { ...capture, phase: 'saving' } });
    return toRecorder({ type: 'capture', do: 'stop', cutAt });
  }
  async function cancel() {
    const { capture } = await state();
    if (!capture || running(capture) || capture.phase === 'saving') return;
    if (capture.phase === 'pick' || capture.phase === 'starting') toRecorder({ type: 'capture', do: 'cancel' }).catch(() => {});
    return drop(capture.tabId);
  }
  async function saved(item) {
    const { capture, tray } = await state(), next = [...tray, DB.brief(item)];
    const id = capture?.tabId ?? await target(), game = id != null && gameFrom((await spawnTabs())[id]?.path)?.game;
    if (game) DB.patch(item.id, { game });
    await set({ capture: null, tray: next }, { over: 'done', tabId: capture?.tabId });
    const { momentos } = await getSettings();
    if (momentos.copy) toRecorder({ type: 'capture', do: 'export', id: item.id }).catch(() => {}); // (only a page can offer a file to download)
    await tidy();
  }
  async function tidy() {
    const { momentos } = await getSettings(), { tray } = await state();
    await DB.prune(momentos.keepMB * 1048576, tray.map(m => m.id)).catch(() => {});
    chrome.runtime.sendMessage({ to: 'menu', type: 'momentos-changed' }).catch(() => {});
  }

  const API = {
    tidy, state,
    /** You said it out loud. */
    async asked({ what }) {
      const { capture } = await state();
      if (['shot', 'film', 'sound'].includes(what.do)) return want(what.do);
      if (what.do === 'stop') return stop(what.cutAt);
      if (what.do === 'cancel') return cancel();
      if (what.do === 'busy') return say(capture?.phase === 'film' ? 'stop filming first' : 'stop recording first', capture?.tabId);
      if (what.do === 'from' && capture?.phase === 'pick') return sound(what.from, capture.tabId);
      if (what.do === 'whole' && capture?.phase === 'aim') return chrome.tabs.sendMessage(capture.tabId, { to: 'tab', type: 'momentos-whole' }).catch(() => {});
      if (what.do === 'send') return toTab({ type: 'momentos-send' });
    },
    /** Ctrl+Shift+6. It also lets us see the tab, so it carries on with whatever was waiting for that. */
    async shortcut() {
      const { capture } = await state();
      if (running(capture)) return stop();
      if (capture?.phase === 'aim' || capture?.phase === 'pick') return cancel();
      if (capture?.phase === 'locked') return want(capture.kind, capture.from);
      return want('shot');
    },
    async unlocked() { const { capture } = await state(); if (capture?.phase === 'locked') want(capture.kind, capture.from); },
    message(msg, sender, reply) {
      const answer = p => { Promise.resolve(p).then(r => reply(r ?? {}), e => reply({ error: String(e?.message || e) })); return true; };
      switch (msg.type) {
        // from the Spawn tab
        case 'momentos-hello': return answer(state().then(async s => { // it's just loaded: a crosshair or question from before is gone
          if (s.capture && s.capture.tabId === sender.tab?.id && !running(s.capture) && s.capture.phase !== 'saving') { await cancel(); return state(); }
          return s;
        }));
        case 'momentos-film': film(msg.rect, msg.view).catch(e => failed(e)); return;
        case 'momentos-from': state().then(s => s.capture && sound(msg.from, s.capture.tabId)).catch(e => failed(e)); return;
        case 'momentos-stop': stop(msg.cutAt); return;
        case 'momentos-cancel': cancel(); return;
        case 'momentos-shot': return answer((async () => {
          const blob = await (await fetch(`data:${msg.mime};base64,${msg.b64}`)).blob(), pic = await createImageBitmap(blob);
          await saved(await DB.add({ kind: 'shot', from: 'game', w: pic.width, h: pic.height, thumb: await DB.thumb(pic, pic.width, pic.height) }, blob));
        })().catch(e => failed(e)));
        case 'momentos-file': return answer(DB.file(msg.id).then(async f => (f ? { size: f.size, b64: await DB.b64(f.slice(msg.start, msg.end)) } : { gone: true })));
        case 'momentos-take': return answer(state().then(async s => { if (s.tray.length) await set({ tray: [] }); return { tray: s.tray }; }));
        case 'momentos-back': state().then(s => set({ tray: [...msg.tray, ...s.tray] })); return;
        case 'momentos-drop': state().then(s => set({ tray: s.tray.filter(m => m.id !== msg.id) })); return;
        // from the menu
        case 'momentos-state': return answer(state());
        case 'momentos-add': return answer(DB.get(msg.id).then(async item => {
          const { tray } = await state();
          if (item && !tray.some(m => m.id === item.id)) await set({ tray: [...tray, DB.brief(item)] }, { over: 'done' });
        }));
        // from the voice page
        case 'momentos-started': state().then(({ capture }) => {
          if (capture?.phase === 'starting') return set({ capture: { ...capture, phase: msg.phase, at: msg.at, mic: msg.phase === 'sound' && msg.from !== 'game' } });
          toRecorder({ type: 'capture', do: 'cancel' }).catch(() => {}); // you'd already changed your mind
        }); return;
        case 'momentos-saved': saved(msg.item); return;
        case 'momentos-failed': state().then(s => failed(msg.message, s.capture?.tabId)); return;
        case 'momentos-level': state().then(({ capture }) => { if (capture) chrome.tabs.sendMessage(capture.tabId, { to: 'tab', type: 'momentos-level', mic: msg.mic, game: msg.game }).catch(() => {}); }); return;
        case 'momentos-export': chrome.downloads.download({ url: msg.url, filename: `fs_fs_fs/${msg.name}`, conflictAction: 'uniquify', saveAs: false }).catch(e => console.warn('[fs_fs_fs] download', e)); return;
      }
    },
  };
  // The Spawn tab closed while you were aiming: nothing left to do. (While filming, the recorder notices by itself.)
  chrome.tabs.onRemoved.addListener(async tabId => { const { capture } = await state(); if (capture?.tabId === tabId && !running(capture) && capture.phase !== 'saving') cancel(); });
  return API;
})();
