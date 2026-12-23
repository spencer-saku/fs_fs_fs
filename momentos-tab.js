// Momentos, on the Spawn page: the crosshair, the frame around what's being filmed, "Record what?", and the tray of
// captures waiting under Savi. The service worker (momentos-sw.js) says what's going on; this draws it and answers.
(() => {
  if (window.top !== window) return;
  const el = (tag, cls = '', text = '') => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const ask = (type, extra = {}) => { try { return chrome.runtime.sendMessage({ to: 'sw', type: `momentos-${type}`, ...extra }).catch(() => null); } catch { return Promise.resolve(null); } };
  const fromB64 = b64 => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64); const bin = atob(b64), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  // (decoded by hand, not with a data: address, so the page's own rules about pictures don't matter)
  const picture = url => createImageBitmap(new Blob([fromB64(url.slice(url.indexOf(',') + 1))], { type: /^data:([^;]+)/.exec(url)[1] }));
  const RED = '#ff5a6e', INK = '#eceaf6', COLOURS = { mic: '#5eead4', game: '#e08af2', both: '#dfe4ec' };
  const EDGE = 'conic-gradient(from 20deg,#f4f6fa,#c9d0db,#f3d9ff,#c8f5ee,#fff2c9,#aab2c0,#f4f6fa) 1';
  const PIECE = 6 << 20; // files cross from the extension to the page this much at a time

  // What goes in the strip under Savi's button (content.js owns that; the glass look is its)
  const CSS = `
    .mo { display: none; pointer-events: auto; max-width: calc(100vw - 8px); box-sizing: border-box; line-height: 1.35; text-align: left; }
    .mo.on { display: block; }
    .mo button { all: unset; box-sizing: border-box; cursor: pointer; }
    .mo button:focus-visible { outline: 1px solid #fff; outline-offset: 1px; }
    .mo.rec.on { display: flex; align-items: center; gap: 10px; padding: 7px 7px 7px 12px; }
    .mo .dot { width: 9px; height: 9px; border-radius: 50%; background: ${RED}; flex: none; }
    .mo .stop { width: auto; height: auto; padding: 5px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.28); opacity: 1; }
    .mo .stop:hover { background: rgba(255,255,255,.2); }
    .mo output { font-variant-numeric: tabular-nums; }
    .mo canvas { display: block; }
    .mo.pick { width: 280px; padding: 6px; }
    .mo .q { padding: 4px 10px 5px; color: #d5d9e6; }
    .mo .src { display: grid; grid-template-columns: 1fr 140px; align-items: center; gap: 10px; width: 100%; height: auto; padding: 8px 10px; border-radius: 8px; opacity: 1; place-items: initial; }
    .mo .src:hover, .mo .src:focus-visible { background: rgba(255,255,255,.16); }
    .mo.tray { width: max-content; padding: 9px 11px 8px; }
    .mo .pics { display: flex; flex-wrap: wrap; gap: 8px; max-width: 276px; }
    .mo .pic { position: relative; width: 86px; height: 50px; border: 1px solid rgba(223,228,236,.75); background: #121a30; }
    .mo .pic canvas { width: 100%; height: 100%; }
    .mo .tag { position: absolute; left: 0; bottom: 0; padding: 1px 5px; font-size: 10.5px; background: rgba(13,19,38,.86); }
    .mo .x { position: absolute; right: -6px; top: -6px; width: 17px; height: 17px; line-height: 15px; text-align: center; font-size: 12px; border-radius: 50%; border: 1px solid #9aa0b4; background: #0b1020; opacity: 1; }
    .mo .x:hover { border-color: #fff; background: #2a3354; }
    .mo .note { margin-top: 7px; font-size: 11.5px; color: #d5d9e6; white-space: normal; max-width: 276px; }
    .mo kbd { font: inherit; border: 1px solid rgba(255,255,255,.4); border-radius: 3px; padding: 0 5px; }
    .mo.lock { padding: 8px 12px; line-height: 1.8; white-space: nowrap; }`;

  /**
   * io: { root (the strip's shadow root), strip, hooked(), voiceOn(), sendPhrase(), afterwards(): 'wait' or 'now',
   *       send(text, ids), dropped(ids), flash(text, ms), render(), hide(on) }
   */
  function create(io) {
    let now = { capture: null, tray: [] };
    const style = el('style'); style.textContent = CSS; io.root.append(style);
    const make = cls => { const n = el('div', `mo glass ${cls}`); io.strip.append(n); return n; };
    const pick = make('pick'), rec = make('rec'), lock = make('lock'), tray = make('tray');
    const phase = () => now.capture?.phase || '';

    // ---------- What you say while something's being captured goes with it ----------
    let held = [], expecting = 0; // expecting: "grab this, …" was heard, but the crosshair isn't up yet
    const busy = () => !!now.capture || expecting > Date.now();
    /** True if these words should wait: a capture is under way, and they're about it. */
    function hold(msg) {
      if (msg.clip && !now.capture) { expecting = Date.now() + 4000; setTimeout(() => { if (!now.capture && held.length) release(); }, 4100); }
      if (!busy()) return false;
      held.push(msg);
      return true;
    }
    function release() {
      const words = held; held = []; expecting = 0;
      if (words.length || (now.tray.length && io.afterwards() === 'now')) io.send(words.map(w => w.text).join(' '), words.map(w => w.id));
    }

    // ---------- The crosshair, and the frame around a film: on top of everything, a fullscreen game too ----------
    const host = el('div');
    host.id = 'savi-momentos';
    host.setAttribute('popover', 'manual');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; overflow: visible; pointer-events: none; z-index: 2147483000;';
    const top = host.attachShadow({ mode: 'open' });
    top.innerHTML = `<style>
      :host(:not([data-on])) { display: none !important; }
      * { box-sizing: border-box; }
      /* (a modal dialog: with a game in fullscreen, Chrome lets you click nothing else) */
      dialog { position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; overflow: visible; outline: none; }
      dialog::backdrop { background: none; }
      .aim { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; outline: none; touch-action: none; overflow: hidden; user-select: none; }
      .aim canvas { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; } /* the window, scrollbars and all: that's what was photographed */
      .dim { position: absolute; inset: 0; background: rgba(11,16,32,.42); }
      .aim.boxed .dim { background: none; }
      .line { position: absolute; background: rgba(236,234,246,.6); pointer-events: none; }
      .box { position: absolute; display: none; border: 2px solid transparent; border-image: ${EDGE}; box-shadow: 0 0 0 200vmax rgba(11,16,32,.55); pointer-events: none; }
      .aim.boxed .box { display: block; }
      .size { position: absolute; right: -2px; top: calc(100% + 4px); padding: 2px 7px; white-space: nowrap; background: rgba(13,19,38,.88); }
      .size.in { top: auto; bottom: 4px; right: 4px; }
      .plate { position: fixed; display: flex; align-items: center; gap: 10px; padding: 7px 7px 7px 13px; white-space: nowrap; pointer-events: auto; cursor: default; border: 1px solid rgba(223,228,236,.3); border-radius: 13px;
               background: linear-gradient(160deg, rgba(255,255,255,.14), rgba(255,255,255,.03) 40%, rgba(255,255,255,.08)), rgba(13,19,38,.86); box-shadow: 0 8px 24px rgba(0,0,0,.35); transition: opacity .5s; }
      .plate button { all: unset; cursor: pointer; padding: 5px 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.28); }
      .plate button:hover { background: rgba(255,255,255,.18); }
      .plate button:focus-visible { outline: 1px solid #fff; outline-offset: 1px; }
      .plate small { font-size: 11px; opacity: .65; margin-left: 5px; }
      .hint { left: 50%; bottom: 22px; translate: -50% 0; }
      .frame { position: fixed; border: 2px solid transparent; border-image: ${EDGE}; pointer-events: none; }
      .dot { width: 9px; height: 9px; border-radius: 50%; background: ${RED}; }
      output { font-variant-numeric: tabular-nums; }
      .gone { opacity: 0; pointer-events: none; }
      .flash { position: fixed; inset: 0; background: #fff; pointer-events: none; animation: f .35s ease-out forwards; }
      @keyframes f { from { opacity: .7 } to { opacity: 0 } }
      @media (prefers-reduced-motion: reduce) { .flash { display: none; } .plate { transition: none; } }
      .all { position: fixed; inset: 0; pointer-events: none; font: 12.5px/1.4 var(--font, ui-monospace, monospace); color: ${INK}; }
    </style><div class="all"></div>`;
    document.documentElement.append(host);
    const all = top.querySelector('.all');
    let aim = null, frame = null;
    function show(on) {
      host.toggleAttribute('data-on', on);
      try { if (host.matches(':popover-open')) host.hidePopover(); if (on) host.showPopover(); } catch {} // (again each time, so it's above whatever went fullscreen since)
      const font = io.root.host.style.getPropertyValue('--font'); // Spawn's own, which content.js looked up
      if (on && font) host.style.setProperty('--font', font);
    }

    /** The game: its frame if we can find it, otherwise the whole page. */
    function gameRect() {
      const W = innerWidth, H = innerHeight;
      const frames = [...document.querySelectorAll('iframe, canvas')].map(f => f.getBoundingClientRect())
        .map(r => { const x = Math.max(0, r.left), y = Math.max(0, r.top); return { x, y, w: Math.min(W, r.right) - x, h: Math.min(H, r.bottom) - y }; });
      const best = frames.sort((a, b) => b.w * b.h - a.w * a.h)[0];
      return best && best.w > 0 && best.h > 0 && best.w * best.h > W * H * 0.25 ? best : { x: 0, y: 0, w: W, h: H };
    }

    async function startAim(kind, pic) {
      endAim();
      all.querySelector('.flash')?.remove(); // (the last picture's: not in this one)
      const back = document.activeElement, me = aim = { kind, bitmap: null, back };
      if (pic) { me.bitmap = await picture(pic); if (aim !== me) return; }
      const box = me.el = el('div', 'aim');
      box.tabIndex = -1;
      box.setAttribute('role', 'application');
      const hint = kind === 'film' ? 'Drag out what to film' : 'Drag out an area';
      box.setAttribute('aria-label', `${hint}. Enter for the whole game, Escape to cancel.`);
      if (me.bitmap) { const c = el('canvas'); c.width = me.bitmap.width; c.height = me.bitmap.height; c.getContext('2d').drawImage(me.bitmap, 0, 0); box.append(c); me.canvas = c; }
      const h = el('div', 'line'), v = el('div', 'line'), out = el('div', 'box'), size = el('span', 'size'), bar = el('div', 'plate hint'), whole = el('button', '', 'Whole game'), no = el('button', '', 'Cancel');
      whole.append(el('small', '', '↵')); no.append(el('small', '', 'esc'));
      whole.type = no.type = 'button';
      out.append(size); bar.append(el('span', '', hint), whole, no); box.append(el('div', 'dim'), h, v, out);
      const dialog = me.dialog = el('dialog');
      dialog.append(box, bar); all.append(dialog);
      dialog.addEventListener('cancel', e => { e.preventDefault(); cancel(); });
      let from = null, rect = null;
      const at = e => [Math.max(0, Math.min(innerWidth, e.clientX)), Math.max(0, Math.min(innerHeight, e.clientY))];
      const draw = ([x, y]) => {
        h.style.cssText = `left:0;right:0;height:1px;top:${y}px`; v.style.cssText = `top:0;bottom:0;width:1px;left:${x}px`;
        if (!from) return;
        rect = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
        box.classList.toggle('boxed', rect.w > 3 && rect.h > 3);
        out.style.cssText = `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`;
        const k = me.bitmap ? me.bitmap.width / innerWidth : devicePixelRatio || 1;
        size.textContent = `${Math.round(rect.w * k)} × ${Math.round(rect.h * k)}`;
        size.className = 'size' + (rect.y + rect.h > innerHeight - 34 ? ' in' : '');
      };
      box.onpointerdown = e => { if (e.button) return; e.preventDefault(); box.setPointerCapture(e.pointerId); from = at(e); bar.classList.add('gone'); draw(from); };
      box.onpointermove = e => draw(at(e));
      box.onpointerup = () => {
        if (!from) return;
        from = null; bar.classList.remove('gone');
        if (rect.w >= 12 && rect.h >= 12) return finishAim(rect);
        box.classList.remove('boxed'); // just a click: nothing drawn yet
      };
      box.oncontextmenu = e => e.preventDefault();
      whole.onclick = () => finishAim(gameRect());
      no.onclick = () => cancel();
      show(true);
      try { dialog.showModal(); } catch {}
      box.focus({ preventScroll: true });
    }
    const onKey = e => { // Enter and Escape work wherever the keyboard is on this page
      if (!aim?.el) return;
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type !== 'keydown') return;
      if (e.key === 'Escape') cancel(); else if (top.activeElement?.tagName !== 'BUTTON') finishAim(gameRect()); else top.activeElement.click();
    };
    addEventListener('keydown', onKey, true); addEventListener('keyup', onKey, true);
    function endAim() {
      const was = aim; aim = null;
      if (!was) return;
      try { was.dialog?.close(); } catch {}
      was.dialog?.remove(); was.bitmap?.close?.();
      if (!frame) show(false);
      if (was.back?.isConnected && was.back !== document.body) was.back.focus({ preventScroll: true }); // back to your game
    }
    function cancel() { endAim(); ask('cancel'); }

    async function finishAim(r) {
      const me = aim;
      if (!me?.el) return;
      const x0 = Math.round(r.x), y0 = Math.round(r.y);
      r = { x: x0, y: y0, w: Math.round(r.x + r.w) - x0, h: Math.round(r.y + r.h) - y0 }; // whole pixels
      if (me.kind === 'film') { endAim(); ask('film', { rect: r, view: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 } }); return; }
      const k = me.canvas.width / innerWidth, x = Math.round(r.x * k), y = Math.round(r.y * k), w = Math.max(1, Math.min(me.canvas.width - x, Math.round(r.w * k))), h = Math.max(1, Math.min(me.canvas.height - y, Math.round(r.h * k)));
      const c = el('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(me.canvas, x, y, w, h, 0, 0, w, h);
      endAim();
      const flash = el('div', 'flash'); all.append(flash); show(true); setTimeout(() => { flash.remove(); if (!aim && !frame) show(false); }, 380);
      const to = type => new Promise(done => c.toBlob(done, type, 0.92));
      let blob = await to('image/png');
      if (blob.size > 24 * 1048576) blob = await to('image/jpeg'); // Spawn takes pictures up to 25 MB
      const url = await new Promise(done => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(blob); });
      ask('shot', { mime: blob.type, b64: url.slice(url.indexOf(',') + 1) });
    }

    // While filming: a frame just outside the picture, and the time. If there's no room outside, it bows out of the shot.
    function startFrame(c) {
      if (frame) return;
      const f = frame = { edge: el('div', 'frame'), plate: el('div', 'plate') }, r = c.rect;
      f.edge.style.cssText = `left:${r.x - 3}px;top:${r.y - 3}px;width:${r.w + 6}px;height:${r.h + 6}px`;
      f.time = el('output', '', clock(Date.now() - c.at));
      const stop = el('button', '', 'Stop filming'); stop.type = 'button'; stop.onclick = () => ask('stop');
      f.plate.append(el('i', 'dot'), f.time, stop);
      all.append(f.edge, f.plate); show(true);
      const w = f.plate.offsetWidth, h = f.plate.offsetHeight, W = innerWidth, H = innerHeight, left = Math.max(8, Math.min(W - w - 8, r.x)), mid = Math.max(8, Math.min(H - h - 8, r.y));
      const spot = r.y + r.h + 10 + h <= H - 4 ? [left, r.y + r.h + 10] : r.y - 10 - h >= 4 ? [left, r.y - 10 - h] : r.x + r.w + 10 + w <= W - 4 ? [r.x + r.w + 10, mid] : r.x - 10 - w >= 4 ? [r.x - 10 - w, mid] : null;
      const [x, y] = spot || [(W - w) / 2, H - h - 22];
      f.plate.style.left = `${x}px`; f.plate.style.top = `${y}px`;
      if (!spot) f.timer = setTimeout(() => f.plate.classList.add('gone'), 1600);
      const s = io.strip.getBoundingClientRect(); // our own words under Savi shouldn't be in your film
      io.hide(s.width ? s.right > r.x && s.left < r.x + r.w && s.bottom > r.y && s.top < r.y + r.h : overlaps(r));
      f.tick = setInterval(() => { f.time.textContent = clock(Date.now() - c.at); }, 250);
    }
    function overlaps(r) { const s = document.querySelector('[data-rail-group="savi"], [data-testid="rail-savi-portrait"]')?.getBoundingClientRect(); return !!s && s.right > r.x && s.left < r.x + r.w && s.bottom + 60 > r.y && s.top < r.y + r.h; }
    function endFrame() {
      if (!frame) return;
      clearInterval(frame.tick); clearTimeout(frame.timer);
      frame.edge.remove(); frame.plate.remove(); frame = null;
      io.hide(false);
      if (!aim) show(false);
    }

    // ---------- Sound: "Record what?", then the time and the live level ----------
    const levels = { mic: [], game: [], both: [] };
    function bars(c, list, colour) {
      const d = Math.min(2, devicePixelRatio || 1), W = Number(c.dataset.w), H = Number(c.dataset.h), g = c.getContext('2d');
      if (!g) return;
      if (c.width !== W * d) { c.width = W * d; c.height = H * d; c.style.width = `${W}px`; c.style.height = `${H}px`; }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.fillStyle = colour;
      const n = Math.floor(W / 5);
      for (let i = 0; i < n; i++) { const v = list[list.length - n + i] ?? 0, h = Math.max(2, v * H); g.fillRect(i * 5, Math.round((H - h) / 2), 2, Math.round(h)); }
    }
    const wave = (w, h) => { const c = el('canvas'); c.dataset.w = w; c.dataset.h = h; c.setAttribute('aria-hidden', 'true'); return c; };
    const SOURCES = [['mic', 'Microphone'], ['game', 'Game sound'], ['both', 'Both']];
    pick.append(el('div', 'q', 'Record what? Click or say it.'));
    pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', 'Record what?');
    const meters = Object.fromEntries(SOURCES.map(([from, name]) => {
      const b = el('button', 'src'), c = wave(140, 18);
      b.type = 'button'; b.append(el('span', '', name), c); b.onclick = () => ask('from', { from });
      pick.append(b);
      return [from, c];
    }));
    const recWave = wave(140, 22), recTime = el('output'), recStop = el('button', 'stop', 'Stop recording');
    recStop.type = 'button'; recStop.onclick = () => ask('stop');
    rec.append(el('i', 'dot'), recWave, recTime, recStop);
    setInterval(() => { if (phase() === 'sound') recTime.textContent = clock(Date.now() - now.capture.at); }, 250);
    function level(m) {
      const push = (k, v) => { levels[k].push(v || 0); if (levels[k].length > 60) levels[k].shift(); };
      push('mic', m.mic); push('game', m.game); push('both', Math.max(m.mic || 0, m.game || 0));
      if (phase() === 'pick') for (const [k] of SOURCES) bars(meters[k], levels[k], COLOURS[k]);
      if (phase() === 'sound') bars(recWave, levels[now.capture.from] || levels.both, COLOURS.both);
    }

    // ---------- The tray: what goes with your next message ----------
    let drawn = '';
    async function paint(c, m) {
      const g = c.getContext('2d');
      if (!g) return;
      if (m.thumb) { const p = await picture(m.thumb).catch(() => null); if (p) { g.drawImage(p, 0, 0, 220, 128); p.close?.(); } return; }
      g.fillStyle = m.from === 'mic' ? COLOURS.both : COLOURS.game;
      (m.peaks || []).forEach((v, i, a) => { const h = Math.max(4, v * 74), step = 200 / a.length; g.fillRect(10 + i * step, 52 - h / 2, step * 0.55, h); });
    }
    function drawTray() {
      const say = io.voiceOn() ? `, or say “${io.sendPhrase()}”` : '', key = JSON.stringify([now.tray.map(m => m.id), say]);
      if (key === drawn) return;
      drawn = key;
      tray.textContent = '';
      if (!now.tray.length) return;
      const pics = el('div', 'pics');
      now.tray.slice(-6).forEach(m => {
        const box = el('div', 'pic'), c = el('canvas'), x = el('button', 'x', '×'), word = { shot: 'screenshot', film: 'film', sound: 'recording' }[m.kind];
        c.width = 220; c.height = 128; c.setAttribute('role', 'img'); c.setAttribute('aria-label', word);
        x.type = 'button'; x.title = 'Leave this one out'; x.setAttribute('aria-label', `Leave this ${word} out`); x.onclick = () => ask('drop', { id: m.id });
        box.append(c, el('span', 'tag', m.kind === 'shot' ? `${m.w} × ${m.h}` : `${m.kind === 'film' ? '▶' : '♪'} ${clock(Math.max(1, Math.round(m.secs)) * 1000)}`), x);
        paint(c, m);
        pics.append(box);
      });
      const more = now.tray.length - 6;
      tray.append(pics, el('div', 'note', `${more > 0 ? `+ ${more} more. ` : ''}${now.tray.length > 1 ? 'These go' : 'Goes'} with your next message${say}.`));
    }

    function drawLock(key) {
      lock.textContent = '';
      if (!key) { lock.textContent = 'Click the fs_fs_fs button once so I can see this tab.'; return; }
      lock.append('Press ');
      key.split('+').forEach(k => lock.append(el('kbd', '', k), ' '));
      lock.append('once so I can see this tab.');
    }

    let lockTimer = 0;
    function draw() {
      const c = now.capture, p = phase(), here = io.hooked();
      pick.classList.toggle('on', p === 'pick');
      rec.classList.toggle('on', p === 'sound');
      lock.classList.toggle('on', p === 'locked');
      tray.classList.toggle('on', here && now.tray.length > 0 && !['aim', 'pick', 'film', 'starting', 'locked'].includes(p));
      if (p === 'locked') { drawLock(c.key); clearTimeout(lockTimer); lockTimer = setTimeout(() => { if (phase() === 'locked') cancel(); }, 45000); }
      drawTray();
      io.render();
    }

    function message(msg, reply) {
      switch (msg.type) {
        case 'momentos': {
          const before = phase();
          now = { capture: msg.capture, tray: msg.tray };
          if (now.capture) expecting = 0;
          const p = phase();
          if (p === 'aim' && (msg.pic || before !== 'aim')) startAim(now.capture.kind, msg.pic).catch(e => { console.warn('[fs_fs_fs] crosshair', e); cancel(); });
          if (p !== 'aim') endAim();
          if (p === 'film') startFrame(now.capture); else endFrame();
          if (p === 'pick' || p === 'starting') Object.values(levels).forEach(l => (l.length = 0));
          if (!frame) io.hide(false);
          draw();
          if (msg.over === 'done') release();
          if (msg.over === 'cancelled') { const words = held; held = []; expecting = 0; if (words.length) io.dropped(words.map(w => w.id)); }
          return true;
        }
        case 'momentos-hide': // about to be photographed: our own things leave the page, and we answer once they're gone
          io.hide(true);
          setTimeout(() => { if (!aim && !frame) io.hide(false); }, 1500);
          requestAnimationFrame(() => requestAnimationFrame(() => reply({})));
          return 'later';
        case 'momentos-whole': if (aim) finishAim(gameRect()); return true;
        case 'momentos-say': io.flash(msg.text, 5000); return true;
        case 'momentos-send': if (now.tray.length) io.send('', []); return true;
        case 'momentos-level': level(msg); return true;
      }
      return false;
    }

    /** Everything waiting, taken out of the tray, to go with a message. */
    async function take() { return now.tray.length ? (await ask('take'))?.tray || [] : []; }
    const back = items => { if (items.length) ask('back', { tray: items }); };
    /** The real files behind them, brought over from the extension's storage. */
    async function files(items) {
      const out = [];
      for (const m of items) {
        const parts = [];
        let at = 0, size = 1;
        while (at < size) {
          const r = await ask('file', { id: m.id, start: at, end: at + PIECE });
          if (!r?.b64) break;
          parts.push(fromB64(r.b64)); size = r.size; at += PIECE;
        }
        if (parts.length && at >= size) out.push(new File(parts, m.name, { type: m.type, lastModified: Date.now() }));
      }
      return out;
    }

    ask('hello').then(s => { if (s && 'tray' in s) message({ type: 'momentos', ...s }); });
    return { message, hold, take, back, files, draw, els: [pick, rec, lock, tray], get showing() { return this.els.some(e => e.classList.contains('on')); }, get waiting() { return now.tray.length; }, get busy() { return busy(); } };
  }

  globalThis.SAVI_MOMENTOS = { create };
})();
