// Runs in Spawn's own page (world: MAIN) so it can reach Savi's message box editor (Lexical) directly.
// The content script asks it to send text; this works even when the chat is hidden, since nothing needs focus.
// Messages are JSON strings, because objects don't cross between the page and the extension's world.
(() => {
  if (window.top !== window || window.__saviSpeaksPage) return;
  window.__saviSpeaksPage = true;

  const COMPOSER = '[data-chat-composer] [data-lexical-editor="true"], [data-chat-composer] [contenteditable="true"]';
  const SEND = 'button[aria-label^="Send"]';
  const SAVI_BUTTON = '[data-testid="rail-savi-portrait"]';
  const RATING = '[data-chat-rating]'; // "how is savi doing?"
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const reply = (id, result) => document.dispatchEvent(new CustomEvent('savi-speaks:sent', { detail: JSON.stringify({ id, ...result }) }));

  const theBox = () => document.querySelector(COMPOSER), asking = () => document.querySelector(RATING);
  /** True as soon as `test` holds, false if it still doesn't after `ms`. It watches the page as well as the clock: timers crawl in a hidden tab. */
  const until = (test, ms) => new Promise(done => {
    if (test()) return done(true);
    const end = ok => { watch.disconnect(); clearInterval(look); clearTimeout(limit); done(ok); };
    const watch = new MutationObserver(() => { if (test()) end(true); });
    watch.observe(document.documentElement, { childList: true, subtree: true });
    const look = setInterval(() => { if (test()) end(true); }, 50); // (an editor attaching to its box changes nothing on the page)
    const limit = setTimeout(() => end(!!test()), ms);
  });

  // ---------- "how is savi doing?" ----------
  // Every so often Spawn asks you to rate Savi, and until you do it takes her message box away (or, if there are
  // already words in it, holds Send). With "Auto-rate great" on, answer it. A click on a rating hands it in at once.
  async function rateGreat() {
    const buttons = [...(asking()?.querySelectorAll('button') || [])], gone = () => !asking();
    const great = buttons.find(b => /^\s*4?\s*great\s*$/i.test(b.textContent));
    if (!great) return gone(); // it has changed: better to leave it to you than to press something else
    great.click();
    if (await until(gone, 400)) return true;
    const send = buttons.find(b => /^\s*send/i.test(b.textContent) && b.getAttribute('aria-disabled') !== 'true');
    send?.click(); // picked, but waiting for its own Send
    return until(gone, 1500);
  }

  /** Savi's message box, ready to write in. `rate`: answer the rating question if it's in the way. */
  async function findBox(rate) {
    let opened = false;
    if (!theBox() && !asking()) { // chat closed: open it and wait
      document.querySelector(SAVI_BUTTON)?.click();
      opened = true;
      await until(() => theBox()?.__lexicalEditor || asking(), 1500);
    }
    if (asking()) {
      const focused = document.activeElement;
      if (!rate || !(await rateGreat())) return { why: 'rating', opened };
      await until(() => theBox()?.__lexicalEditor, 3000); // Spawn puts the box back
      await wait(100); // …and, if you had pressed Send on something of your own, sends that first
      giveBack(focused);
    }
    return { box: theBox(), opened };
  }
  /** A box that comes back takes the keyboard. If you were playing, you want it back. */
  function giveBack(focused) {
    const now = document.activeElement;
    if (now === focused || !now?.closest?.('[data-chat-composer]')) return;
    if (focused?.isConnected && focused !== document.body) focused.focus(); else now.blur();
  }

  // Adds text to the end of what's in the editor, as a new text node in the last paragraph.
  function writeInto(editor, text) {
    const json = editor.getEditorState().toJSON();
    const root = json.root;
    const textNode = t => ({ detail: 0, format: 0, mode: 'normal', style: '', text: t, type: 'text', version: 1 });
    const paras = root.children.filter(n => n.type === 'paragraph');
    const last = paras.at(-1);
    const existing = (root.children.map(n => (n.children || []).map(c => c.text || '').join('')).join('\n')).trim();
    if (!last) root.children.push({ children: [textNode(text)], direction: null, format: '', indent: 0, type: 'paragraph', version: 1 });
    else last.children.push(textNode((existing ? ' ' : '') + text));
    editor.setEditorState(editor.parseEditorState(json));
  }

  const plain = box => (box.textContent || '').trim(); // not innerText: that's empty while the chat is hidden
  // (a message whose files are still uploading waits in a row of its own: that's sent, as far as you're concerned)
  const attached = () => !document.querySelector('[data-pending-sends]') && [...document.querySelectorAll('[data-chat-plate="console"] p[role="status"]')].some(p => /^attached:/i.test(p.textContent));

  document.addEventListener('savi-speaks:send', async e => {
    let msg;
    try { msg = JSON.parse(e.detail); } catch { return; }
    const { id, text = '', rate, open, files } = msg; // files: something's attached, so words are optional
    reply(id, { got: true });
    try {
      const { box, opened, why } = await findBox(rate);
      if (why) return reply(id, { ok: false, why, opened });
      if (open) { await wait(opened ? 120 : 0); return reply(id, { ok: !!box, why: box ? undefined : 'no-box', opened }); }
      const editor = box?.__lexicalEditor;
      if (!editor) return reply(id, { ok: false, why: box ? 'no-editor' : 'no-box', opened });
      if (text) writeInto(editor, text);
      await wait(80); // let Spawn see the new text (its Send button reads the editor)
      const left = () => plain(box) || (files && !text && attached()); // anything still in there?
      if (!plain(box).includes(text.slice(0, 24))) return reply(id, { ok: false, why: 'not-written', opened });
      document.querySelector(SEND)?.click();
      await wait(250);
      if (left() && asking()) { // the question turned up just now, so Send is held; once it's answered, Spawn sends the words itself
        if (!rate || !(await rateGreat())) return reply(id, { ok: false, why: 'rating', held: true, opened });
        await wait(250);
        if (left()) { document.querySelector(SEND)?.click(); await wait(250); }
      }
      if (left()) { // still there: try Enter, which Spawn also uses to send
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        await wait(250);
      }
      reply(id, left() ? { ok: false, why: 'not-sent', opened } : { ok: true, opened });
    } catch (err) {
      reply(id, { ok: false, why: String(err?.message || err) });
    }
  });
  // ---------- Drawing while the tab is hidden ----------
  // With her chat open, Spawn puts a new message on the page inside requestAnimationFrame, and Chrome runs no
  // animation frames in a hidden tab: the message (which we read aloud) wouldn't be there until you come back.
  // So while the content script asks for it, frames requested in a hidden tab run on a timer instead.
  // (Only Spawn's own page: the game has its own frame, and keeps resting.)
  let keepDrawing = false, timer = 0, depth = 0;
  const waiting = new Map(); // frame id -> { fn, depth }
  const frame = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
  const LOOPS = 20; // an endless animation asks again from inside its own frame: let it rest after this many
  const run = () => {
    timer = 0;
    if (!keepDrawing || !document.hidden) return; // Chrome is drawing again: it runs them itself
    const now = [...waiting].filter(([, w]) => w.depth < LOOPS);
    for (const [id, w] of now) {
      if (!waiting.delete(id)) continue; // cancelled by one before it
      cancel(id);
      depth = w.depth + 1;
      try { w.fn(performance.now()); } catch (e) { setTimeout(() => { throw e; }); }
    }
    depth = 0;
  };
  const soon = () => { if (keepDrawing && document.hidden && !timer) timer = setTimeout(run, 50); };
  window.requestAnimationFrame = fn => {
    const id = frame(t => { if (waiting.delete(id)) fn(t); });
    waiting.set(id, { fn, depth });
    if (depth < LOOPS) soon();
    return id;
  };
  window.cancelAnimationFrame = id => { waiting.delete(id); cancel(id); };
  document.addEventListener('visibilitychange', soon);
  document.addEventListener('savi-speaks:keep-drawing', e => { keepDrawing = e.detail === 'on'; soon(); });

  document.dispatchEvent(new CustomEvent('savi-speaks:page-ready'));
})();
