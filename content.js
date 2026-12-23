// fs_fs_fs: watches Spawn's chat and reads Savi's replies aloud; sends your dictation to Savi.
// On the rail it draws only a status ring on Savi's face and previous / stop / next under her button.
// Everything else (voices, dictation, models) lives in the toolbar menu (popup.html).
(() => {
  'use strict';
  if (window.top !== window) return;
  const V = globalThis.SAVI_VOICES; // from voices.js

  // ---------- Spawn's markup ----------
  const SEL = {
    working: '[data-savi-status-line], [data-works-part]',
    stopSavi: 'button[aria-label="Stop Savi"]',
    row:       '[data-chat-row][data-seq]',               // one bubble; data-seq is unique and increasing
    savi:      '[data-chat-plate="savi"]',                // Savi's bubble inside a row
    user:      '[data-chat-plate="user"]',                // your bubble, typed or transcribed
    // Never read aloud: timestamps, spacers, and Savi's "i'm thinking it through" status line while she works.
    noise:     '[data-message-stamp], [data-works-room], [data-works-part], [data-savi-status-line], [data-wave-pixel]',
    push:      '[data-testid="agent-push-row"]',          // "wisp  the sync snippets are written": someone's work landed
    pusher:    '[data-testid="agent-push-hand"]',         // …and who
    portrait:  '[data-testid="rail-savi-portrait"]',      // Savi's face button in the rail
    saviGroup: '[data-rail-group="savi"]',                // the rail plate around it
    composer:  '[data-chat-composer] [contenteditable="true"]', // Savi's message box
    send:      'button[aria-label^="Send"]',
    rating:    '[data-chat-rating]', // "how is savi doing?": it takes the box's place until you answer
  };
  const SETTLE_MS = 700;     // a bubble counts as finished after this long unchanged
  const SAY_AS = { NPCs: 'N P Cs', NPC: 'N P C', GLB: 'G L B', UI: 'U I', HP: 'H P' };
  const SYMBOLS = { '×': ' times ', '→': ' to ', '&': ' and ' };
  const SAVI_INK = '#c084fc'; // the colour Spawn gives Savi's name in chat
  const ERR_INK = '#e0556f';  // Spawn's "Stop Savi" red
  const MIC_INK = '#5eead4';  // listening
  const log = (...a) => console.log('[fs_fs_fs]', ...a);

  // ---------- Settings (written by the toolbar menu) ----------
  let voiceName = V.DEFAULT_VOICE, customVoices = [];
  let speak = false;
  let enableOn = 'spawn';
  let momentos = V.DEFAULT_SETTINGS.momentos, clips = null; // clips: the captures' side of this page (momentos-tab.js)
  let dictation = { mode: 'off', pttKey: { code: 'Backquote', label: '`' }, phrase: { on: false, send: 'send it' } };
  // "Enable on: Spawn only" keeps Savi quiet while you're on another tab
  const away = () => enableOn !== 'everywhere' && document.hidden;
  let hooked = false; // is this the game fs_fs_fs is hooked into? The service worker says; until then, keep quiet
  function setHooked(on) {
    if (on === hooked) return;
    hooked = on;
    keepDrawing();
    clips?.draw();
    if (!on) { player.forget(); if (player.playing) player.stop(); you.reset(); }
    else if (speak) voice('warm');
    log(on ? 'hooked into this game' : 'not hooked into this game');
    ui.render();
  }
  function applySettings(s) {
    if ('voice' in s && s.voice) voiceName = s.voice;
    if ('customVoices' in s) customVoices = (s.customVoices || []).map(v => v.name);
    if ('settings' in s && s.settings) {
      const was = speak;
      speak = s.settings.speak === true;
      enableOn = s.settings.enableOn || 'spawn';
      if (speak && !was && hooked) voice('warm'); // Read aloud on: get the voice ready
      if ((!speak || away()) && (player.playing || player.cut)) player.stop();
      dictation = { ...dictation, ...(s.settings.dictation || {}) };
      momentos = { ...V.DEFAULT_SETTINGS.momentos, ...(s.settings.momentos || {}) };
      clips?.draw();
      keepDrawing();
    }
    ui.render();
  }

  // Heard in the background: ask page.js to let Spawn draw new messages while this tab is hidden.
  function keepDrawing() {
    document.dispatchEvent(new CustomEvent('savi-speaks:keep-drawing', { detail: hooked && speak && enableOn === 'everywhere' ? 'on' : 'off' }));
  }

  // ---------- Messages to and from the voice page ----------
  function voice(type, extra = {}) {
    try { chrome.runtime.sendMessage({ to: 'voice', type, ...extra }).catch(() => {}); }
    catch { /* extension was reloaded; this old copy is orphaned */ }
  }
  const voiceArgs = () => V.argsFor(voiceName, customVoices);

  // ---------- Player: a list of sentences you can step through ----------
  const player = {
    items: [], idx: -1, playing: false, n: 0, stoppedAt: 0,
    held: -1, // the first sentence that arrived while you were talking
    cut: null, // where you talked over her: { i, at (seconds into it), lead (start with "um,"?), voice }
    heard: false, // has she actually made a sound since she last started?
    done: false,  // did she get to the end by herself?
    add(text, reply) { // reply: which chat bubble it's from (null: not Savi's, a wisp's news)
      if (!hooked || !speak || away()) return; // replies that arrive while you're away aren't read later
      const item = { id: `s${Date.now().toString(36)}-${this.n++}`, text, reply };
      this.items.push(item);
      if (this.items.length > 80) { this.items.shift(); this.idx--; if (this.held > 0) this.held--; if (this.cut && --this.cut.i < 0) this.cut = null; }
      voice('prepare', { id: item.id, text, ...voiceArgs() }); // start generating now
      if (you.talking) { if (this.held < 0) this.held = this.items.length - 1; } // never over you: wait your turn, Savi
      else if (!this.playing && this.held < 0 && !this.cut) this.playAt(this.items.length - 1);
      ui.render();
    },
    pause(where) { // you're talking over her: stop right there
      let i = where?.id ? this.items.findIndex(x => x.id === where.id) : this.idx, at = where?.at || 0;
      if (i < 0) i = this.idx;
      if (where?.done) { i++; at = 0; } // she'd just about finished that one
      this.playing = false;
      this.held = -1; // it comes after, in its turn
      if (i < this.items.length) {
        if (this.heard || at) this.cut = { i, at, lead: true, voice: voiceName };
        else this.held = i; // she hadn't said a word of it yet: nothing to pick up, it just waits
      }
      this.idx = Math.min(i, this.items.length - 1);
      leads.prepare();
      ui.render();
    },
    release() { // you've finished: she picks up where she was, or says what came in meanwhile
      if (!hooked || !speak || away()) return this.forget();
      if (this.playing) return;
      let { cut, held } = this;
      this.forget();
      if (cut && dictation.afterCut === 'skip') { // straight to her newest reply, if there's one since
        const newest = this.items.findLast(x => x.reply !== null)?.reply;
        if (newest !== undefined && newest !== this.items[cut.i].reply) { cut = null; held = this.items.findIndex(x => x.reply === newest); }
      }
      if (cut) this.playAt(cut.i, { from: cut.voice === voiceName ? cut.at : 0, lead: cut.lead ? leads.next() : null });
      else if (held >= 0) this.playAt(held);
      else ui.render();
    },
    forget() { this.held = -1; this.cut = null; },
    playAt(i, { from = 0, lead = null } = {}) {
      if (i < 0 || i >= this.items.length) return this.stop();
      this.forget();
      if (!this.playing) this.heard = false;
      this.idx = i;
      this.playing = true;
      this.done = false;
      const { id, text } = this.items[i];
      voice('play', { id, text, ...voiceArgs(), ...(from ? { from } : {}), ...(lead ? { lead } : {}) });
      ui.render();
    },
    ended(id) {
      if (this.items[this.idx]?.id !== id) return;
      if (this.idx + 1 < this.items.length) this.playAt(this.idx + 1);
      else { this.playing = false; this.done = true; this.stoppedAt = Date.now(); leads.prepare(); ui.render(); }
    },
    get busy() { return this.playing || !!this.cut || this.held >= 0; }, // talking, or about to
    again() { // play: from the sentence she stopped on, or her last reply over again if she'd finished it
      const last = this.items[this.idx];
      if (last) this.playAt(this.done && last.reply !== null ? this.items.findIndex(x => x.reply === last.reply) : this.idx);
    },
    prev() { this.playAt(this.playing ? Math.max(0, this.idx - 1) : Math.max(0, this.idx)); },
    next() { if (this.idx + 1 < this.items.length) this.playAt(this.idx + 1); else this.stop(); },
    stop() {
      this.forget();
      this.playing = false;
      this.stoppedAt = Date.now();
      this.idx = Math.min(this.idx, this.items.length - 1);
      voice('drop');
      ui.render();
    },
  };

  // The little word she starts again with after you've talked over her: "so", "um", "uh", "yeah"
  const leads = {
    last: '',
    list() { return String(dictation.leads ?? 'so, um, uh, yeah').split(',').map(w => w.trim()).filter(Boolean).slice(0, 12); },
    say(word) { return { id: `lead-${word.toLowerCase()}`, text: `${word[0].toUpperCase()}${word.slice(1)},` }; },
    prepare() { if (hooked && speak) this.list().forEach(w => voice('prepare', { ...this.say(w), ...voiceArgs() })); }, // (made once, then kept)
    next() { // any but the last one
      const all = this.list(), some = all.filter(w => w !== this.last), pool = some.length ? some : all;
      if (!pool.length) return null;
      this.last = pool[Math.floor(Math.random() * pool.length)];
      return this.say(this.last);
    },
  };

  // ---------- You're talking: Savi doesn't ----------
  // While you talk and your words are being written down. A message you haven't sent yet doesn't keep her quiet.
  const YOUR_TURN = new Set(['listening', 'waiting', 'transcribing']);
  const BREATH_MS = 900; // a reply that came in while you talked waits this long after you finish, in case you carry on
  const you = {
    talking: false, timer: 0, quietAt: 0,
    start(where) { // where: the spot she stopped at, if she was talking
      clearTimeout(this.timer);
      this.talking = true;
      if (player.playing) player.pause(where);
    },
    finish(quiet) { // quiet: how long since your last word, in ms
      clearTimeout(this.timer);
      if (!this.talking) return;
      this.quietAt = Date.now() - (quiet || 0);
      this.wait();
    },
    wait() {
      const due = player.cut ? this.quietAt + (dictation.backMs ?? 3000) : Date.now() + BREATH_MS;
      this.timer = setTimeout(() => {
        if (sending) return this.wait(); // your words are still going into her box
        this.talking = false;
        player.release();
      }, Math.max(150, due - Date.now()));
    },
    reset() { clearTimeout(this.timer); this.talking = false; },
  };

  // ---------- Sending your dictation to Savi ----------
  // page.js (in Spawn's own world) writes straight into her editor, even with the chat hidden.
  // If that can't reach the editor, fall back to focusing the box and typing.
  const sends = new Map();
  document.addEventListener('savi-speaks:sent', e => {
    let r; try { r = JSON.parse(e.detail); } catch { return; }
    sends.get(r.id)?.(r);
  });
  /** what: { text, files (is there anything attached?) }, or { open: true } to only get her box ready. */
  function viaPage(what) {
    const id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    return new Promise(resolve => {
      const done = r => { clearTimeout(timer); sends.delete(id); resolve(r); };
      let timer = setTimeout(done, 4000, { ok: false, why: 'no-page-script' });
      sends.set(id, r => {
        if (!r.got) return done(r);
        clearTimeout(timer); timer = setTimeout(done, 20000, { ok: false, why: 'slow' }); // it's on it (a hidden tab takes its time)
      });
      document.dispatchEvent(new CustomEvent('savi-speaks:send', { detail: JSON.stringify({ id, ...what, rate: !!dictation.autoRate }) }));
    });
  }
  async function viaTyping(text, files) {
    const box = document.querySelector(SEL.composer);
    if (document.querySelector(SEL.rating)) return { ok: false, why: 'rating' };
    if (!box) return { ok: false, why: 'no-box' };
    if (!text && files.length) { document.querySelector(SEL.send)?.click(); return { ok: true }; }
    const before = document.activeElement;
    box.focus();
    const sel = getSelection();
    sel.selectAllChildren(box);
    sel.collapseToEnd();
    const had = box.textContent.trim();
    document.execCommand('insertText', false, (had ? ' ' : '') + text);
    await new Promise(r => setTimeout(r, 60));
    if (!box.textContent.includes(text.slice(0, 24))) return { ok: false, why: 'not-written' };
    document.querySelector(SEL.send)?.click();
    if (before && before !== box && before.focus) before.focus(); // back to the game
    else box.blur();
    return { ok: true };
  }
  const WHY = {
    'no-box': "can't find Savi's message box",
    'not-written': "Savi's box didn't take the text",
    'not-sent': 'it\'s in her box but Send didn\'t go',
    'not-attached': "Spawn didn't take the file",
    gone: 'that capture has been deleted',
    slow: "Savi's box didn't answer",
    rating: 'Spawn still wants a rating',
  };
  const RATE_LIMIT = 120000; // how long your words wait for you to answer
  function rated() {
    return new Promise(done => {
      const gone = () => !document.querySelector(SEL.rating);
      if (gone()) return done(true);
      const end = ok => { watch.disconnect(); clearTimeout(limit); done(ok); };
      const watch = new MutationObserver(() => { if (gone()) end(true); });
      watch.observe(document.documentElement, { childList: true, subtree: true });
      const limit = setTimeout(end, RATE_LIMIT, false);
    });
  }
  // Captures go in the way your own files do: through the file button in her message box.
  const until = async (test, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 60))) if (test()) return true; return test(); };
  async function attach(files) {
    const plate = '[data-chat-plate="console"]', names = () => [...document.querySelectorAll(`${plate} p[role="status"]`)].map(p => p.textContent).find(t => /^attached:/i.test(t)) || '';
    const chips = () => document.querySelectorAll(`${plate} [data-attachment-name]`).length, was = names(), n = chips();
    const landed = () => (names() && names() !== was) || chips() > n;
    const all = new DataTransfer();
    files.forEach(f => all.items.add(f));
    const input = document.querySelector('[data-chat-console] input[type="file"]') || [...document.querySelectorAll('input[type="file"][multiple]')].at(-1);
    if (input) {
      input.files = all.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (await until(landed, 5000) || !input.files.length) return true; // (it empties the button once it has them)
    }
    document.querySelector(SEL.composer)?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: all, bubbles: true, cancelable: true }));
    return until(landed, 3000);
  }
  /** One go at it: her box, then the files, then the words. */
  async function put(text, files) {
    if (files.length && !files.in) {
      const box = await viaPage({ open: true });
      if (!box.ok && !(box.why === 'no-page-script' && document.querySelector(SEL.composer))) return box;
      if (!(await attach(files))) return { ok: false, why: 'not-attached' };
      files.in = true; // (don't attach them twice)
    }
    const r = await viaPage({ text, files: files.length > 0 });
    return !r.ok && ['no-page-script', 'no-editor'].includes(r.why) ? viaTyping(text, files) : r;
  }
  async function deliver(text, files) {
    const r = await put(text, files);
    if (r.why !== 'rating') return r;
    // Spawn is asking you to rate Savi, and Auto-rate is off: keep your words until you've answered
    sending = false; // she can go on talking meanwhile
    ui.flash('rate Savi, then your words go', RATE_LIMIT);
    const ok = await rated();
    ui.flash('', 0);
    if (!ok) return r;
    sending = true; dictatedAt = Date.now(); ui.render();
    await new Promise(done => setTimeout(done, r.held ? 600 : 150)); // (held: they're in her box already, and Spawn sends them)
    if (r.held) return document.querySelector(SEL.composer)?.textContent.trim() ? { ok: false, why: 'not-sent' } : { ok: true };
    return put(text, files);
  }
  let dictatedAt = 0;
  let sending = false; // the band shows "writing" until your words are in Savi's box
  let line = Promise.resolve(); // one at a time, in the order you said them
  const sendToSavi = (text, ids) => (line = line.then(() => sendNow(text, ids)).catch(e => log('send', e)));
  async function sendNow(text, ids) {
    const items = await clips.take(); // captures that were waiting for a message go with this one
    if (!text && !items.length) return;
    sending = true; dictatedAt = Date.now();
    if (dictation.afterCut === 'skip') { player.cut = null; state.forEach(st => { st.dead = true; clearTimeout(st.timer); }); } // that reply's old news now
    ui.render();
    const tell = state => (ids.length ? ids : [undefined]).forEach(id => tellSw(state, id));
    tell('sending');
    const files = await clips.files(items);
    const r = items.length && !files.length && !text ? { ok: false, why: 'gone' } : await deliver(text, files);
    sending = false; ui.render();
    tell(r.ok ? 'sent' : 'send-failed');
    if (r.ok && files.length < items.length) ui.flash(WHY.gone, 5000);
    if (r.ok) return log('sent dictation:', text, files.length ? `+ ${files.map(f => f.name).join(', ')}` : '');
    log('send failed:', r.why, text);
    if (!files.in && r.why !== 'gone') clips.back(items); // still waiting, then
    ui.flash(`${WHY[r.why] || r.why}${text ? ` · copy: “${text.slice(0, 40)}”` : ''}`, 6000);
  }
  function tellSw(state, id) {
    try { chrome.runtime.sendMessage({ to: 'sw', type: 'indicator', state, id }).catch(() => {}); } catch {}
  }

  // Typing to her instead? What's waiting moves into her box, to go with that.
  addEventListener('input', e => {
    if (!e.isTrusted || !clips.waiting || sending || !hooked || !e.target.closest?.('[data-chat-composer]')) return;
    line = line.then(async () => {
      const items = await clips.take(), files = await clips.files(items);
      if (files.length && !(await attach(files))) { clips.back(items); ui.flash(WHY['not-attached'], 5000); }
    }).catch(err => log('attach', err));
  }, true);

  // Push-to-talk keys are handled by ptt.js, which runs in every frame (the game has its own).

  // ---------- UI: ring on Savi's face, controls under her button ----------
  const ICON = {
    prev: '<svg viewBox="0 0 18 18"><path d="M3 3h2v12H3zM15 3v12L6 9z"/></svg>',
    stop: '<svg viewBox="0 0 18 18"><path d="M4 4h10v10H4z"/></svg>',
    play: '<svg viewBox="0 0 18 18"><path d="M5 3v12l10-6z"/></svg>',
    next: '<svg viewBox="0 0 18 18"><path d="M13 3h2v12h-2zM3 3v12l9-6z"/></svg>',
  };
  const ui = (() => {
    const host = document.createElement('div');
    host.id = 'savi-speaks';
    host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:1203;pointer-events:none;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      .probe { position: fixed; left: 0; top: 0; width: 1px; height: 1px; visibility: hidden; pointer-events: none; }
      .chrome { position: fixed; pointer-events: none; display: none; }
      .strip { position: fixed; display: none; flex-direction: column; align-items: center; gap: 4px; pointer-events: auto;
               color: #f4f6fa; font: 12px/1 var(--font, monospace); white-space: nowrap; }
      .strip.on { display: flex; }
      /* Liquid glass: the game shows through, blurred, under a bright bevelled rim */
      .glass { position: relative; border-radius: 13px; isolation: isolate;
               background: linear-gradient(160deg, rgba(255,255,255,.2), rgba(255,255,255,.05) 38%, rgba(255,255,255,.02) 62%, rgba(255,255,255,.12)), rgba(13,18,34,.5);
               backdrop-filter: blur(7px) saturate(1.7) brightness(1.08);
               box-shadow: 0 6px 18px rgba(0,0,0,.34), inset 0 1px 1px rgba(255,255,255,.35), inset 0 -6px 10px -7px rgba(255,255,255,.3), inset 0 0 0 .5px rgba(255,255,255,.12); }
      .glass::before { content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none;
               background: linear-gradient(150deg, rgba(255,255,255,.95), rgba(255,255,255,.18) 26%, rgba(200,245,238,.3) 46%, rgba(255,255,255,.08) 58%, rgba(243,217,255,.45) 78%, rgba(255,255,255,.8));
               mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
      .plate { display: none; padding: 3px 4px 5px; }
      .strip.playing .plate, .strip.paused .plate { display: block; }
      .controls { display: flex; align-items: center; justify-content: center; gap: 1px; }
      button { all: unset; display: grid; place-items: center; width: 22px; height: 24px; border-radius: 9px; cursor: pointer; opacity: .88; transition: background .15s, opacity .15s; }
      button:hover { background: rgba(255,255,255,.2); opacity: 1; }
      button:active { background: rgba(255,255,255,.3); }
      button:focus-visible { outline: 1px solid #fff; }
      button svg { width: 14px; height: 14px; fill: currentColor; shape-rendering: crispEdges; filter: drop-shadow(0 1px 1px rgba(0,0,0,.55)); }
      .count { text-align: center; font-size: 11px; padding-top: 1px; color: #e3e7ef; text-shadow: 0 1px 2px rgba(0,0,0,.7); }
      .label { padding: 6px 9px; max-width: 230px; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 2px rgba(0,0,0,.7); }
      .label.err { color: #ff9aa9; cursor: pointer; text-decoration: underline; }
      .label.mic { color: ${MIC_INK}; }
      @media (prefers-reduced-transparency: reduce) { .glass { background: #121a30; backdrop-filter: none; } }
    </style>
    <i class="probe" aria-hidden="true"></i><canvas class="chrome" aria-hidden="true"></canvas>
    <div class="strip" role="group" aria-label="Savi's voice">
      <div class="plate glass">
        <div class="controls">
          <button class="prev" title="Previous sentence" aria-label="Previous sentence">${ICON.prev}</button>
          <button class="go"></button>
          <button class="next" title="Next sentence" aria-label="Next sentence">${ICON.next}</button>
        </div>
        <div class="count" title="Sentence"></div>
      </div>
      <div class="label glass"></div>
    </div>`;
    (document.documentElement || document.body).appendChild(host);
    const $ = s => root.querySelector(s);
    const ring = $('.chrome'), strip = $('.strip'), deck = $('.plate'), label = $('.label'), count = $('.count');
    // Savi's liquid-chrome band (chrome-ring.js); the look is the one picked on the design canvas
    const LOOK = { wobble: 1.1, thickness: 0.5, glow: 0.5, iridescence: 1.1, sparkle: 0.5, tint: 0 };
    let band = null, bandKey = '';
    // her forehead, as a fraction of the slot from its centre: 30% down her portrait image
    function foreheadIn(face, r) {
      const pic = face.querySelector('img, canvas, picture, [style*="background-image"]')?.getBoundingClientRect();
      const p = pic && pic.width ? pic : { left: r.left, top: r.top, width: Math.min(r.width, r.height), height: Math.min(r.width, r.height) };
      return [(p.left + p.width * 0.53 - (r.left + r.width / 2)) / r.width, (p.top + p.height * 0.3 - (r.top + r.height / 2)) / r.height];
    }
    function bandFor(w, h, face, r) {
      const key = `${w}x${h}`;
      if (band && key === bandKey) return band;
      const box = Math.min(w, h);
      const geo = { box, boxW: w, boxH: h, pad: Math.round(28 * box / 64), scale: box / 64, forehead: foreheadIn(face, r) };
      bandKey = key;
      if (band) { band.setOptions(geo); return band; }
      try {
        if (!globalThis.SaviChrome || !ring.getContext?.('2d')) return null; // (no canvas: tests)
        band = new SaviChrome(ring, { ...LOOK, ...geo });
      } catch (e) { log('chrome band unavailable', e); band = null; }
      return band;
    }
    // What the band shows, most important first
    let stopSize = 0; // her Stop button's width, measured in place()
    function saviWorking() {
      if (document.querySelector(SEL.working)) return true;
      const stop = document.querySelector(SEL.stopSavi);
      return !!(stop && stopSize > 0 && !stop.closest('.invisible'));
    }
    function bandState() {
      const loading = dl.status === 'loading';
      if (mic.state === 'listening' || mic.state === 'waiting') return 'listening';
      if (mic.state === 'transcribing' || sending) return 'writing';
      if (player.playing) return 'talking';
      if (saviWorking()) return 'thinking';
      if (loading) return 'downloading';
      return 'idle';
    }
    $('.prev').onclick = () => player.prev();
    const go = $('.go');
    go.onclick = () => (player.busy ? player.stop() : player.again());
    $('.next').onclick = () => player.next();
    label.onclick = () => { if (dl.status === 'error') { dl.status = 'loading'; voice('warm'); render(); } };

    const dl = { status: 'idle', files: {}, fresh: false, message: '' }; // Savi's voice download
    const mic = { state: 'off', draft: '', message: '' };               // your dictation
    let holding = false; // the toolbar icon knows she's paused
    let flashText = '', flashUntil = 0, themed = false, hoverUntil = 0, hookedPlate = null;

    function progress(p) {
      dl.status = 'loading';
      dl.files[p.file] = { loaded: p.cached ? p.total : p.loaded, total: p.total || p.loaded || 1 };
      if (!p.cached) dl.fresh = true;
      render();
    }
    function ready() {
      const firstTime = dl.fresh;
      dl.status = 'ready';
      if (firstTime) { flash('voice ready'); voice('chime'); }
      render();
    }
    function error(message) {
      dl.status = 'error';
      dl.message = message;
      log('voice error:', message);
      render();
    }
    function dictationStatus(s) {
      mic.state = s.state;
      mic.draft = s.draft || '';
      mic.message = s.message || '';
      if (s.state === 'cleared') flash('draft cleared');
      if (s.state === 'error') flash(`dictation: ${s.message}`, 5000);
      render();
    }
    function flash(text, ms = 2500) {
      flashText = text;
      flashUntil = Date.now() + ms;
      render();
      setTimeout(render, ms + 50);
    }
    const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

    function micText() {
      switch (mic.state) {
        case 'listening': return '● listening';
        case 'waiting': return '● listening… (sounds unfinished)';
        case 'transcribing': return 'writing it down…';
        case 'draft': {
          const n = mic.draft.split(/\s+/).filter(Boolean).length;
          const say = String(dictation.phrase?.send || 'send it').split(',')[0].trim() || 'send it';
          return `${n} word${n === 1 ? '' : 's'} · say “${say}”`;
        }
        case 'mic-blocked': return 'mic blocked · open the fs_fs_fs menu';
        case 'no-model': return 'no speech model · download one in the menu';
        default: return player.cut ? '❚❚ waiting for you' : '';
      }
    }

    function render() {
      const files = Object.values(dl.files);
      const loaded = files.reduce((a, f) => a + f.loaded, 0), total = files.reduce((a, f) => a + f.total, 0);
      const loading = dl.status === 'loading', failed = dl.status === 'error';
      const state = bandState();
      if (state !== ring.dataset.state || state === 'downloading') {
        ring.dataset.state = state;
        band?.set(state, state === 'downloading' ? { progress: Math.min(0.99, loaded / (total || 1)) } : {});
      }

      const recent = Date.now() - player.stoppedAt < 4000 && player.items.length > 0;
      let text = '', mode = '', cls = '';
      if (player.playing) mode = 'playing';
      else if (recent || player.cut) mode = 'paused';
      const mt = micText();
      if (mt) { text = mt; cls = mic.state === 'mic-blocked' ? 'err' : 'mic'; }
      else if (failed) { text = 'voice failed · retry'; label.title = dl.message; cls = 'err'; }
      else if (loading) text = dl.fresh ? `voice ${mb(loaded)} / ${mb(total)} MB` : 'loading voice';
      else if (Date.now() < flashUntil) text = flashText;
      label.textContent = text;
      label.style.display = text ? '' : 'none';
      label.className = 'label glass' + (cls ? ' ' + cls : '');
      if (!!player.cut !== holding) { holding = !!player.cut; tellSw(holding ? 'holding' : 'not-holding'); }
      const act = player.busy ? 'stop' : 'play';
      if (go.dataset.act !== act) {
        go.dataset.act = act;
        go.innerHTML = ICON[act];
        go.className = `go ${act}`;
        go.title = act === 'stop' ? 'Stop (Ctrl+Shift+9)' : 'Play';
        go.setAttribute('aria-label', act === 'stop' ? "Stop Savi's voice" : "Play Savi's voice");
      }
      count.textContent = player.items.length ? `${player.idx + 1}/${player.items.length}` : '';
      const show = hooked && (text || mode || clips?.showing || Date.now() < hoverUntil);
      strip.className = 'strip' + (show ? ' on' : '') + (mode ? ' ' + mode : (show && player.items.length ? ' paused' : ''));
      if (recent && !player.playing) setTimeout(render, 4100);
      place();
    }

    // Measuring something makes Chrome work out the page's styles there and then, in our name. If Spawn has a picture about
    // to load, it would count as ours, and the copy Spawn had preloaded for it would go to waste. So we only measure
    // right after Chrome has laid the page out by itself, which is when it calls a ResizeObserver.
    const probe = $('.probe');
    let placing = false;
    const calm = globalThis.ResizeObserver && new ResizeObserver(() => { if (placing) { placing = false; placeNow(); } });
    function place() {
      if (!calm) return placeNow(); // (tests)
      if (placing) return;
      placing = true;
      calm.unobserve(probe); calm.observe(probe); // starting to watch something always gets one call, at the next frame
    }
    // Keep the ring on Savi's face and hang the strip under her button.
    function placeNow() {
      stopSize = document.querySelector(SEL.stopSavi)?.offsetWidth || 0;
      const face = document.querySelector(SEL.portrait);
      const plate = document.querySelector(SEL.saviGroup) || face;
      const r = face?.getBoundingClientRect();
      if (!hooked) { ring.style.display = 'none'; return; } // another game has fs_fs_fs: leave this one's rail alone
      if (!r || !r.width) { // rail hidden: park the strip bottom-right
        ring.style.display = 'none';
        Object.assign(strip.style, { right: '12px', left: 'auto', top: 'auto', bottom: '12px', translate: 'none' });
        deck.style.translate = label.style.translate = '';
        return;
      }
      ring.style.display = 'block';
      const b = bandFor(Math.round(r.width), Math.round(r.height), face, r);
      const pad = b ? b.o.pad : 0;
      Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px` });
      if (b && ring.dataset.state && b.state !== ring.dataset.state) b.set(ring.dataset.state);
      const p = plate.getBoundingClientRect();
      const talks = plate.querySelector('[data-rail-talks]') || face.parentElement?.querySelector('[data-rail-talks]');
      const below = Math.max(r.bottom, p.bottom, talks?.getBoundingClientRect().bottom || 0);
      // centred under Savi; whatever is too wide for that slides over, so it never leaves the window
      const mid = p.left + p.width / 2;
      Object.assign(strip.style, { left: `${mid}px`, right: 'auto', bottom: 'auto', top: `${below + 6}px`, translate: '-50%' });
      for (const el of [deck, label, ...(clips?.els || [])]) {
        const half = el.offsetWidth / 2;
        el.style.translate = half ? `${Math.max(4 + half - mid, Math.min(0, window.innerWidth - 4 - half - mid))}px` : '';
      }
      if (!themed) theme();
      if (plate !== hookedPlate) { // hovering Savi shows the controls (to replay her last reply)
        hookedPlate = plate;
        plate.addEventListener('mouseenter', () => { hoverUntil = Infinity; render(); });
        plate.addEventListener('mouseleave', () => { hoverUntil = Date.now() + 1500; setTimeout(render, 1600); });
      }
    }

    // Borrow Spawn's own pixel font so the controls look at home.
    function theme() {
      themed = true;
      const word = document.querySelector('[data-rail-word]');
      if (word) host.style.setProperty('--font', getComputedStyle(word).fontFamily);
    }
    strip.addEventListener('mouseenter', () => { hoverUntil = Infinity; render(); });
    strip.addEventListener('mouseleave', () => { hoverUntil = Date.now() + 1500; setTimeout(render, 1600); });

    setInterval(() => { place(); if (bandState() !== ring.dataset.state) render(); }, 300); // Savi starts or stops working
    addEventListener('resize', place);
    let hidden = false;
    function hide(on) { if (on === hidden) return; hidden = on; host.style.display = on ? 'none' : ''; if (!on) render(); } // out of the picture you're taking
    return { render, progress, ready, error, flash, dictationStatus, hide, root, strip };
  })();
  clips = globalThis.SAVI_MOMENTOS.create({
    root: ui.root, strip: ui.strip, render: ui.render, flash: ui.flash, hide: ui.hide,
    hooked: () => hooked, voiceOn: () => dictation.mode !== 'off',
    sendPhrase: () => String(dictation.phrase?.send || 'send it').split(',')[0].trim() || 'send it',
    afterwards: () => momentos.after,
    send: sendToSavi, dropped: ids => ids.forEach(id => tellSw('dropped', id)),
  });

  // ---------- Chat watcher ----------
  let floorSeq = -1, lastUserSeq = -1, path = location.pathname;
  const known = new Set(); // every row since then
  const whose = new Map(); // seq -> 'savi' or 'wisp'
  const state = new Map(); // seq -> { spoken, timer, dead, open (still being written) }

  // Who's talking in a "savi" bubble. Spawn labels the first one of a run ("Savi" or "wisp"); the ones after it
  // carry no label, so those belong to whoever spoke last.
  function speakerIn(row) {
    const own = row.querySelector(`${SEL.savi} [style*="--speaker:"]`)?.style.getPropertyValue('--speaker') || labelOf(row)?.textContent.trim().slice(0, -1);
    return own ? own.trim().replace(/^["']|["']$/g, '').toLowerCase() : '';
  }
  const labelOf = el => { const em = el.querySelector('p > em:first-child'); return em && /^\s*(savi|wisp):\s*$/i.test(em.textContent) && !em.previousSibling?.textContent.trim() ? em : null; };

  // Wisps help out on a build. Their messages aren't read out; she just says they've been busy, once for a bunch of them.
  const wisps = {
    news: '', // waiting to be said
    from(row, seq) { // a wisp's row, or someone's work landing: whose? '' if it's neither
      const push = row.querySelector(SEL.push);
      if (!push) return whose.get(seq) === 'wisp' ? 'A wisp' : '';
      const who = push.querySelector(SEL.pusher)?.textContent.trim() || 'wisp';
      return who.toLowerCase() === 'wisp' ? 'A wisp' : who[0].toUpperCase() + who.slice(1);
    },
    say() { // between Savi's replies, not in the middle of one
      if (!this.news || [...state.values()].some(st => st.open && !st.dead)) return;
      const text = `${this.news} has updated their work.`, next = player.items.slice(player.idx + (player.playing ? 0 : 1));
      this.news = '';
      if (!next.some(x => x.text === text)) player.add(text, null); // (already about to say so)
    },
  };

  function textOf(plate) {
    const c = plate.cloneNode(true);
    labelOf(c)?.remove(); // "Savi:"
    c.querySelectorAll(`pre, code, svg, img, button, [aria-hidden="true"], ${SEL.noise}`).forEach(n => n.remove());
    c.querySelectorAll('p, li, br, div, h1, h2, h3, h4').forEach(n => n.append('\n'));
    let t = c.textContent
      .replace(/https?:\/\/\S+/g, 'a link')
      .replace(/[*_#>`~|]+/g, ' ')
      .replace(/\p{Extended_Pictographic}/gu, '');
    for (const [k, v] of Object.entries(SYMBOLS)) t = t.split(k).join(v);
    for (const [k, v] of Object.entries(SAY_AS)) t = t.replace(new RegExp(`\\b${k}\\b`, 'gi'), v);
    return t.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  }

  function lastBoundary(s) { // end of the last complete sentence in s, or -1
    let end = -1, m;
    const re = /[.!?…](?=\s|$)|\n/g;
    while ((m = re.exec(s))) end = m.index + 1;
    return end;
  }

  function pump(seq, plate, final) {
    const st = state.get(seq);
    if (!st || st.dead) return;
    const text = textOf(plate);
    let from = st.spoken.length;
    if (!text.startsWith(st.spoken)) { // Savi rewrote the bubble
      let i = 0;
      while (i < text.length && text[i] === st.spoken[i]) i++;
      from = Math.max(0, lastBoundary(text.slice(0, i)));
    }
    const fresh = text.slice(from);
    const cut = final ? fresh.length : lastBoundary(fresh);
    st.spoken = text.slice(0, from + Math.max(cut, 0));
    if (cut <= 0) return;
    for (const s of fresh.slice(0, cut).split(/(?<=[.!?…])\s+|\n+/)) { // every sentence, however long the reply
      if (s.trim()) player.add(s.trim(), seq);
    }
  }

  function scan() {
    if (location.pathname !== path) { // moved to another world: start fresh
      path = location.pathname;
      floorSeq = lastUserSeq = -1;
      state.forEach(st => clearTimeout(st.timer));
      state.clear();
      known.clear(); whose.clear();
    }
    const rows = [...document.querySelectorAll(SEL.row)]
      .map(el => ({ el, seq: Number(el.dataset.seq) }))
      .filter(r => Number.isFinite(r.seq))
      .sort((a, b) => a.seq - b.seq);
    if (!rows.length) return;
    if (floorSeq < 0) {
      floorSeq = rows.at(-1).seq;
      log('found', rows.length, 'chat rows; listening for new ones');
      return;
    }
    const fresh = rows.filter(r => r.seq > floorSeq);
    const arrived = fresh.filter(r => !known.has(r.seq));
    arrived.forEach(r => known.add(r.seq));
    if (arrived.length > 12) { floorSeq = rows.at(-1).seq; return; } // a whole history appeared at once

    for (const { el, seq } of fresh) { // barge-in: your new message stops Savi
      if (seq > lastUserSeq && el.querySelector(SEL.user)) {
        lastUserSeq = seq;
        const spoken = Date.now() - dictatedAt < 6000; // (a dictated one already had its turn)
        if (!spoken && (player.playing || player.cut)) player.stop();
        if (!spoken || dictation.afterCut === 'skip') state.forEach((st, s) => { if (s < seq) { st.dead = true; clearTimeout(st.timer); } });
      }
    }

    // Whose bubble is it? Remembered per row, because Spawn empties rows you've scrolled far away from.
    let last = '';
    for (const r of fresh) {
      if (r.el.querySelector(SEL.user)) last = '';
      if (!r.el.querySelector(SEL.savi) || r.el.querySelector(SEL.push)) continue;
      whose.set(r.seq, last = speakerIn(r.el) || whose.get(r.seq) || last || 'savi');
    }
    for (const { el, seq } of fresh) {
      const who = wisps.from(el, seq);
      if (!who || state.has(seq) || !textOf(el.querySelector(SEL.savi) || el)) continue;
      state.set(seq, { spoken: '', timer: 0, dead: true });
      if (seq > lastUserSeq && who !== 'Savi') wisps.news = who;
    }

    const savi = fresh.filter(r => r.seq > lastUserSeq && r.el.querySelector(SEL.savi) && !wisps.from(r.el, r.seq)).slice(-6);
    savi.forEach(({ el, seq }, i) => {
      if (!state.has(seq)) state.set(seq, { spoken: '', timer: 0, dead: false, open: true });
      const st = state.get(seq);
      if (st.dead) return;
      const plate = el.querySelector(SEL.savi), text = textOf(plate), changed = text !== st.last;
      st.last = text;
      if (i < savi.length - 1) { // there's a newer one, so this one is finished
        if (st.open || changed) { clearTimeout(st.timer); st.open = false; pump(seq, plate, true); }
        return;
      }
      if (!changed) return; // something else on the page moved: she isn't writing any more than she was
      pump(seq, plate, false);
      clearTimeout(st.timer);
      st.open = true;
      st.timer = setTimeout(() => {
        st.open = false;
        const now = document.querySelector(`[data-chat-row][data-seq="${seq}"] ${SEL.savi}`);
        if (now) pump(seq, now, true);
        wisps.say();
      }, SETTLE_MS);
    });
    wisps.say();
  }

  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; scan(); }, 100);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  // ---------- Wiring ----------
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.to !== 'tab') return;
    if (String(msg.type).startsWith('momentos')) return clips.message(msg, reply) === 'later';
    switch (msg.type) {
      case 'progress': ui.progress(msg); break;
      case 'ready': ui.ready(); break;
      case 'error': ui.error(msg.message); break;
      case 'started': // something else (a preview in the menu) took over the speaker
        if (player.playing && msg.id !== player.items[player.idx]?.id) { player.playing = false; player.stoppedAt = Date.now(); }
        else if (player.playing) player.heard = true;
        ui.render();
        break;
      case 'ended': player.ended(msg.id); break;
      case 'hush': player.stop(); break;
      case 'hooked': setHooked(msg.on); break;
      case 'user-speaking': you.start(msg.cut); break;
      case 'held': // the voice page heard you first and refused to start: keep that sentence for after
        if (player.playing && msg.id === player.items[player.idx]?.id) you.start({ id: msg.id, at: 0, fresh: !player.heard });
        break;
      case 'dictation':
        ui.dictationStatus(msg);
        if (YOUR_TURN.has(msg.state)) you.start(); else you.finish(msg.quiet);
        break;
      case 'dictated': if (!clips.hold(msg)) sendToSavi(msg.text, [msg.id]); break; // (while you're capturing, words wait and go with it)
      case 'stt-progress': // the speech model downloads the first time you talk
        if (msg.total) ui.flash(`speech model ${(msg.loaded / 1048576).toFixed(0)} / ${(msg.total / 1048576).toFixed(0)} MB`, 4000);
        break;
      case 'stt-ready': ui.flash('speech model ready'); break;
      case 'stt-error': ui.flash(`speech model failed: ${msg.message}`, 6000); break;
    }
  });

  addEventListener('keydown', e => { // Alt+Shift+S mutes or unmutes Savi
    if (e.altKey && e.shiftKey && e.code === 'KeyS') {
      chrome.storage.local.get('settings').then(({ settings = {} }) =>
        chrome.storage.local.set({ settings: { ...settings, speak: settings.speak === false } }));
      ui.flash(speak ? 'Savi muted' : 'Savi unmuted');
    }
  }, true);

  try {
    chrome.storage.local.get(['voice', 'customVoices', 'settings']).then(applySettings).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      applySettings(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.newValue])));
    });
  } catch {}

  // Report in, so the extension knows which games are open, which one you're using, and where to send your words.
  let lastFocus = false, lastPath = '';
  function seen() {
    lastFocus = document.hasFocus(); lastPath = location.pathname;
    try {
      chrome.runtime.sendMessage({ to: 'sw', type: 'spawn-tab', visible: !document.hidden, focused: lastFocus, path: lastPath })
        .then(r => { if (r && 'hooked' in r) setHooked(r.hooked); }).catch(() => {});
    } catch {}
    if (away() && (player.playing || player.cut)) player.stop();
  }
  document.addEventListener('visibilitychange', seen);
  addEventListener('pagehide', () => { try { chrome.runtime.sendMessage({ to: 'sw', type: 'spawn-tab', visible: false, gone: true }).catch(() => {}); } catch {} });
  addEventListener('pageshow', e => { if (e.persisted) seen(); }); // back from the browser's back/forward cache
  setInterval(() => { // clicked into this window (or the game in it), or moved to another game
    if (location.pathname !== lastPath || (document.hasFocus() && !lastFocus)) seen();
    else lastFocus = document.hasFocus();
  }, 400);
  seen();

  log('running on', location.href);
  scan();
  // The voice downloads only once Read aloud is on (see applySettings).
})();
