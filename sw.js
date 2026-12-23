// The hub: relays messages between the Spawn tab (content.js), the toolbar menu (popup.js) and the
// voice page (offscreen.html); decides when dictation is active ("Enable on"); remembers which speech
// models you've downloaded; keeps the transcript log; and draws the toolbar icon.
importScripts('voices.js', 'orb.js', 'icon-state.js', 'momentos-db.js', 'momentos-sw.js');
const { DEFAULT_SETTINGS, gameFrom } = globalThis.SAVI_VOICES;
const SPAWN_PAGE = /^https:\/\/(www\.)?spawn\.co\//;
const MAX_TRANSCRIPTS = 500;
let creating = null;

// Toolbar icon: listening / writing / sending / Savi speaking, drawn over the orb.
const drawer = SAVI_ICON.makeDrawer(chrome).catch(e => { console.warn('[fs_fs_fs] icon', e); return null; });
const icon = new SAVI_ICON.IconState({ draw: spec => drawer.then(d => d?.(spec)) });
icon.render(); // a fresh start: plain orb
chrome.storage.session.get('reduceMotion').then(s => { icon.reduce = !!s.reduceMotion; });

async function hasVoicePage() {
  return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
}

async function ensureVoice() {
  if (creating) return creating; // it exists while it's still loading, but can't hear us yet
  if (await hasVoicePage()) return creating;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK', 'WORKERS', 'USER_MEDIA'],
    justification: "Runs the local Phonon voice, plays Savi's replies and transcribes your dictation",
  }).finally(() => { creating = null; });
  await creating;
}

// ---------- Settings, plus what the voice page needs to know right now ----------
// Once, after an update: what you never picked yourself follows the new defaults.
//   1 (1.8.2)  "film this" is now "shoot this". The menu saves every phrase together, so the old default may be in your settings.
//   2 (1.9)    the speech model is now Parakeet Unified, but one you've already downloaded stays in use until you switch.
chrome.storage.local.get(['settings', 'sttModels', 'upgraded']).then(async ({ settings, sttModels = {}, upgraded = 0 }) => {
  if (upgraded >= 2) return;
  const s = structuredClone(settings || {}), have = ['parakeet', 'moonshine'].find(e => sttModels[e]), engine = s.dictation?.engine;
  if (upgraded < 1 && s.momentos?.film === 'film this') s.momentos.film = DEFAULT_SETTINGS.momentos.film;
  if (!engine && have) s.dictation = { ...s.dictation, engine: have };
  if (engine === 'parakeet' && !sttModels.parakeet) s.dictation.engine = have || DEFAULT_SETTINGS.dictation.engine;
  await chrome.storage.local.set({ upgraded: 2, ...(JSON.stringify(s) !== JSON.stringify(settings || {}) ? { settings: s } : {}) });
}).catch(() => {});

async function getSettings() {
  const { settings = {}, sttModels = {} } = await chrome.storage.local.get(['settings', 'sttModels']);
  const merged = {
    ...DEFAULT_SETTINGS, ...settings,
    dictation: { ...DEFAULT_SETTINGS.dictation, ...(settings.dictation || {}),
      phrase: { ...DEFAULT_SETTINGS.dictation.phrase, ...(settings.dictation?.phrase || {}) },
      start: { ...DEFAULT_SETTINGS.dictation.start, ...(settings.dictation?.start || {}) } },
    momentos: { ...DEFAULT_SETTINGS.momentos, ...(settings.momentos || {}) },
  };
  merged.models = sttModels;              // which speech models you've downloaded
  const { engine } = merged.dictation;    // picked one you haven't got yet: keep using the one you have meanwhile
  if (!sttModels[engine]) merged.dictation.engine = ['unified', 'parakeet', 'moonshine'].find(e => sttModels[e]) || engine;
  merged.active = await isActive(merged); // listen now? ("Enable on")
  return merged;
}

// ---------- Spawn tabs: which game fs_fs_fs is hooked into ----------
// Exactly one Spawn tab at a time is the target: it gets your dictation and its Savi is the one read aloud.
//   single  the target stays put until you switch it in the menu; every other Spawn tab is ignored
//   multi   the target is the Spawn tab you used last
// session storage: spawnTabs { id: { visible, usedAt, path, gone } }, hooked (single mode's tab), tabId (the target now)
async function spawnTabs() { return (await chrome.storage.session.get('spawnTabs')).spawnTabs || {}; }

function chooseTarget(mode, tabs, hooked) {
  const ids = Object.keys(tabs).map(Number), games = ids.filter(id => gameFrom(tabs[id].path));
  if (mode === 'multi') return games.sort((a, b) => (tabs[b].usedAt || 0) - (tabs[a].usedAt || 0))[0] ?? null;
  if (hooked != null && tabs[hooked]) return hooked;
  return games.length === 1 ? games[0] : null; // only one game open: no question which. Otherwise you choose.
}

let tabChain = Promise.resolve(); // one change at a time: several tabs can report at once
function editTabs(fn) {
  const done = tabChain.then(async () => {
    const got = await chrome.storage.session.get(['spawnTabs', 'hooked', 'tabId']);
    const s = { tabs: got.spawnTabs || {}, hooked: got.hooked ?? null };
    await fn(s);
    const settings = await getSettings();
    const target = chooseTarget(settings.spawnMode, s.tabs, s.hooked), was = got.tabId ?? null;
    await chrome.storage.session.set({ spawnTabs: s.tabs, hooked: target, tabId: target });
    if (target !== was) {
      if (was != null) tellTab(was, false);
      if (target != null) tellTab(target, true);
      if (was != null && s.tabs[was]) chrome.tabs.update(was, { autoDiscardable: true }).catch(() => {});
    }
    // Everywhere: keep the hooked tab loaded in the background so Savi can still be heard and reached
    if (target != null) chrome.tabs.update(target, { autoDiscardable: settings.enableOn !== 'everywhere' }).catch(() => {});
    if ((await isActive(settings)) !== lastActive) await pushSettings();
    menuChanged();
    return target;
  });
  tabChain = done.catch(e => console.warn('[fs_fs_fs] tabs', e));
  return done;
}
const tellTab = (id, on) => chrome.tabs.sendMessage(id, { to: 'tab', type: 'hooked', on }).catch(() => {}); // every frame hears it
const target = async () => (await chrome.storage.session.get('tabId')).tabId ?? null;

async function isActive(settings) {
  if (settings.enableOn === 'everywhere') return true;
  const id = await target();
  return id != null && !!(await spawnTabs())[id]?.visible; // Spawn only: while the hooked game is showing
}

// What the menu's header shows
async function targetState() {
  const settings = await getSettings(), tabs = await spawnTabs(), id = await target();
  const [front] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  const info = i => (i != null && tabs[i] ? { id: i, ...gameFrom(tabs[i].path) } : null);
  const here = info(front?.id);
  return { mode: settings.spawnMode, target: info(id), here: here?.game ? here : null, games: Object.values(tabs).filter(t => gameFrom(t.path)).length };
}
function menuChanged() { chrome.runtime.sendMessage({ to: 'menu', type: 'target-changed' }).catch(() => {}); }

let lastActive = null;
async function pushSettings() {
  const settings = await getSettings();
  const d = settings.dictation;
  if (d.mode !== 'off' && settings.active && settings.models[d.engine]) await ensureVoice();
  if (await hasVoicePage()) chrome.runtime.sendMessage({ to: 'offscreen', type: 'settings', settings }).catch(() => {});
  lastActive = settings.active;
}

/** A Spawn tab reports in: when it opens, shows, hides, gets focus, or moves to another game. */
function spawnTabSeen(tabId, { visible, focused, path, gone }) {
  return editTabs(s => {
    const t = s.tabs[tabId] || { usedAt: 0 };
    if (gone) t.gone = true; else delete t.gone;
    if (path) t.path = path;
    if (visible && (focused || !t.visible)) t.usedAt = Date.now();
    t.visible = !!visible;
    s.tabs[tabId] = t;
  }).then(id => id === tabId);
}
// Chrome says which tab you switched to, or which window you clicked into
async function used(tabId) { if (tabId in await spawnTabs()) editTabs(s => { if (s.tabs[tabId]) s.tabs[tabId].usedAt = Date.now(); }); }
chrome.tabs.onActivated.addListener(({ tabId }) => used(tabId));
chrome.windows.onFocusChanged.addListener(async windowId => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
  if (tab) used(tab.id);
});
const forget = tabId => editTabs(s => { delete s.tabs[tabId]; });
chrome.tabs.onRemoved.addListener(async tabId => { if (tabId in await spawnTabs()) forget(tabId); });
// A tab that left Spawn altogether says "gone" and never reports back. (A reload says "gone", then reports in again.)
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete' || !(await spawnTabs())[tabId]?.gone) return;
  setTimeout(async () => { if ((await spawnTabs())[tabId]?.gone) forget(tabId); }, 1500);
});

/** Sends to the Spawn tab; resolves false if there isn't one to receive it. */
async function toTab(msg) {
  const tabId = await target();
  if (tabId == null) return false;
  return chrome.tabs.sendMessage(tabId, { ...msg, to: 'tab' }).then(() => true, () => false);
}

// ---------- Transcripts: everything dictation wrote down, sent or not ----------
let txChain = Promise.resolve();
function editTranscripts(fn) {
  txChain = txChain.then(async () => {
    const { transcripts = [] } = await chrome.storage.local.get('transcripts');
    await chrome.storage.local.set({ transcripts: fn(transcripts).slice(0, MAX_TRANSCRIPTS) });
  }).catch(e => console.warn('[fs_fs_fs] transcripts', e));
  return txChain;
}
const addTranscript = entry => editTranscripts(list => [{ at: Date.now(), ...entry }, ...list.filter(e => e.id !== entry.id)]);
const markTranscript = (id, state) => editTranscripts(list => list.map(e => (e.id === id ? { ...e, state } : e)));

async function dictated(msg) {
  await addTranscript({ id: msg.id, text: msg.text, state: 'sending' });
  if (!(await toTab(msg))) { // no Spawn tab open to send it to
    icon.show('send-failed');
    markTranscript(msg.id, 'failed');
  }
}

// ---------- Messages ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.to === 'sw') {
    if (String(msg.type).startsWith('momentos-')) return Momentos.message(msg, sender, reply);
    switch (msg.type) {
      case 'indicator': // from the Spawn tab: sending / sent / send-failed
        icon.observe(msg);
        if (msg.id && msg.state !== 'sending') markTranscript(msg.id, { sent: 'sent', dropped: 'scratched' }[msg.state] || 'failed');
        return;
      case 'spawn-tab':
        if (!sender.tab || !SPAWN_PAGE.test(sender.url || '')) return;
        spawnTabSeen(sender.tab.id, msg).then(hooked => reply({ hooked }), () => reply({}));
        return true;
      case 'am-i-hooked': target().then(id => reply({ hooked: !!sender.tab && sender.tab.id === id })); return true; // a game frame, for the push-to-talk key
      case 'target': targetState().then(reply); Momentos.unlocked(); return true;                    // the menu (opening it lets us see the tab)
      case 'hook': editTabs(st => { if (st.tabs[msg.tabId]) st.hooked = msg.tabId; }); return;      // the menu's "Hook into" button
      case 'show-tab': // the menu: jump to the hooked game
        chrome.tabs.update(msg.tabId, { active: true }).then(t => chrome.windows.update(t.windowId, { focused: true })).catch(() => {});
        return;
      case 'voiceData': // the voice page asks for a voice file you added
        chrome.storage.local.get('customVoices').then(({ customVoices = [] }) => {
          reply({ b64: customVoices.find(v => v.name === msg.name)?.b64 || null });
        });
        return true; // reply comes asynchronously
      case 'getSettings': getSettings().then(settings => reply({ settings })); return true;
    }
    return;
  }
  if (msg?.to === 'voice' && sender.id === chrome.runtime.id) { // from a Spawn tab, the menu, or push-to-talk on any site
    const spawnTab = sender.tab && SPAWN_PAGE.test(sender.url || '') && msg.type !== 'ptt' ? sender.tab.id : null;
    (async () => {
      if (spawnTab != null && spawnTab !== await target()) return; // only the hooked game may use the voice
      await ensureVoice();
      await chrome.runtime.sendMessage({ ...msg, to: 'offscreen' });
    })()
      .catch(e => toTab({ type: 'error', message: String(e?.message || e) }));
  } else if (msg?.to === 'tab') { // from the voice page
    icon.observe(msg);
    switch (msg.type) {
      case 'mic-level': case 'savi-voice': return; // only for the icon
      case 'motion': chrome.storage.session.set({ reduceMotion: msg.reduce }); return;
      case 'dictated': dictated(msg); return;
      case 'capture': Momentos.asked(msg); return; // "grab this", "stop filming"…
      case 'discarded': addTranscript({ id: `x${Date.now().toString(36)}`, text: msg.text, state: msg.why || 'scratched' }); return;
      case 'stt-ready': // remember the download, so dictation can start without asking again
        chrome.storage.local.get('sttModels').then(({ sttModels = {} }) =>
          chrome.storage.local.set({ sttModels: { ...sttModels, [msg.engine]: true } }));
        break;
    }
    toTab(msg);
  }
});

// Settings changed in the menu (or a model finished downloading): tell the voice page.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(changes.settings || changes.sttModels)) return;
  pushSettings();
  if (changes.settings) { Momentos.tidy(); syncEverywhereKey(); editTabs(() => {}); } // the Single/Multi switch may move the hook
});

// ---------- "Everywhere": the push-to-talk key on any site (only with your permission) ----------
const EVERYWHERE = 'ptt-everywhere';
async function syncEverywhereKey() {
  try {
    const { enableOn } = await getSettings();
    const want = enableOn === 'everywhere' && await chrome.permissions.contains({ origins: ['<all_urls>'] });
    const have = (await chrome.scripting.getRegisteredContentScripts({ ids: [EVERYWHERE] })).length > 0;
    if (want && !have) {
      await chrome.scripting.registerContentScripts([{
        id: EVERYWHERE, js: ['ptt.js'], matches: ['<all_urls>'], excludeMatches: ['https://spawn.co/*', 'https://*.spawn.co/*'],
        allFrames: true, matchOriginAsFallback: true, runAt: 'document_start', persistAcrossSessions: true,
      }]);
      for (const tab of await chrome.tabs.query({})) // pages already open get it now, no reload needed
        chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['ptt.js'] }).catch(() => {});
    } else if (!want && have) {
      await chrome.scripting.unregisterContentScripts({ ids: [EVERYWHERE] });
    }
  } catch (e) { console.warn('[fs_fs_fs] everywhere key', e); }
}
chrome.permissions.onAdded.addListener(syncEverywhereKey);
chrome.permissions.onRemoved.addListener(syncEverywhereKey);
syncEverywhereKey();

chrome.commands.onCommand.addListener(async cmd => {
  if (cmd === 'hush') toTab({ type: 'hush' });
  if (cmd === 'grab') Momentos.shortcut(); // Ctrl+Shift+6: a screenshot, or stop filming
  if (cmd === 'music') // Ctrl+Shift+7: play or pause the focus music, from anywhere
    ensureVoice().then(() => chrome.runtime.sendMessage({ to: 'offscreen', type: 'music', do: 'toggle' })).catch(() => {});
  if (cmd === 'mic') { // Ctrl+Shift+8: dictation on/off, back to the mode you last used
    const { settings: saved = {} } = await chrome.storage.local.get('settings');
    const d = { ...DEFAULT_SETTINGS.dictation, ...(saved.dictation || {}) };
    const mode = d.mode === 'off' ? (d.lastMode || 'handsfree') : 'off';
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...saved, dictation: { ...d, mode, lastMode: d.mode === 'off' ? d.lastMode : d.mode } } });
  }
});
