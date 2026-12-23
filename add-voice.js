// Adding voice files happens in this small window: the toolbar menu closes as soon as a file picker opens.
(() => {
  const V = globalThis.SAVI_VOICES;
  const list = document.getElementById('list'), drop = document.getElementById('drop'), input = document.getElementById('file');

  function row(name) {
    const li = document.createElement('li');
    const n = document.createElement('span'), s = document.createElement('span');
    n.textContent = name;
    li.append(n, s);
    list.append(li);
    return (text, cls) => { s.textContent = text; li.className = cls; };
  }

  async function add(files) {
    let last = null;
    for (const file of files) {
      const set = row(file.name);
      set('saving…', 'busy');
      try {
        last = await V.addVoiceFile(file);
        set(`✓ added as “${last}”`, 'ok');
      } catch (e) {
        set(`✗ ${e.message}`, 'err');
      }
    }
    if (!last) return;
    await chrome.storage.local.set({ voice: last }); // select it
    const { customVoices = [] } = await chrome.storage.local.get('customVoices');
    chrome.runtime.sendMessage({ to: 'voice', type: 'play', id: `preview-${Date.now()}`, text: V.PREVIEW_TEXT,
      ...V.argsFor(last, customVoices.map(v => v.name)) }).catch(() => {});
    if (!list.querySelector('.err')) setTimeout(() => window.close(), 2500);
  }

  input.onchange = () => { add([...input.files]); input.value = ''; };
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); });
})();
