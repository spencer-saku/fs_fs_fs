// The Microphone settings in the menu: which mic, and the noise gate with its live level.
// The level comes from the hidden page that's listening, so what you see is exactly what it hears.
(() => {
  const $ = s => document.querySelector(s);
  const ask = type => chrome.runtime.sendMessage({ to: 'voice', type }).catch(() => {});
  const save = dictation => dispatchEvent(new CustomEvent('fs-save', { detail: { dictation } }));
  let want = { open: false, mic: { id: '', label: '' }, gateDb: -60 }, timer = 0, measuring = 0;

  const show = db => {
    $('#gateOut').textContent = measuring ? 'listening to the room…' : db > -60 ? `${db} dB` : 'off';
    $('#gate').setAttribute('aria-valuenow', String(db));
    $('#gate').setAttribute('aria-valuetext', db > -60 ? `${db} decibels` : 'off');
  };
  let gate = null;
  try { gate = new MicGate($('#gate'), { onchange: show, onset: db => save({ gateDb: db }) }); } catch {} // (no canvas: tests)

  async function fill() {
    let list = [];
    try { list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId)); } catch {}
    const sel = $('#micPick');
    sel.innerHTML = '';
    sel.append(new Option('System default', ''));
    list.forEach((d, i) => sel.append(new Option(d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, '') || `Microphone ${i + 1}`, d.deviceId)));
    if (want.mic.id && !list.some(d => d.deviceId === want.mic.id)) sel.append(new Option(`${want.mic.label || 'Your mic'} (not connected)`, want.mic.id));
    sel.value = want.mic.id;
  }
  $('#micPick').onchange = e => save({ mic: { id: e.target.value, label: e.target.value ? e.target.selectedOptions[0].textContent.replace(/ \(not connected\)$/, '') : '' } });
  try { navigator.mediaDevices.addEventListener('devicechange', () => { if (want.open) fill(); }); } catch {}

  $('#autoGate').onclick = () => {
    clearTimeout(measuring);
    measuring = setTimeout(() => { measuring = 0; show(want.gateDb); }, 4000);
    show(want.gateDb);
    ask('mic-measure');
  };

  addEventListener('fs-mic', e => { // popup.js says when this part is open, and what's saved
    const opened = e.detail.open && !want.open, mic = e.detail.mic.id !== want.mic.id;
    want = e.detail;
    if (want.open && (opened || mic)) fill();
    gate?.set(want.gateDb);
    if (!gate?.drag) show(want.gateDb);
    if (opened) { gate?.fit($('#b-mic').clientWidth); gate?.draw(); ask('mic-watch'); clearInterval(timer); timer = setInterval(() => ask('mic-watch'), 1000); }
    if (!want.open) clearInterval(timer);
  });

  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.to !== 'menu') return;
    if (msg.type === 'mic-live' && want.open) {
      gate?.push(msg.v);
      const on = !!msg.v.at(-1)[1];
      $('#heard').textContent = on ? '● heard' : '○ ignored';
      $('#heard').classList.toggle('on', on);
    }
    if (msg.type === 'mic-room' && measuring) {
      clearTimeout(measuring); measuring = 0;
      gate?.glide(msg.db);
      save({ gateDb: msg.db });
    }
  });
})();
