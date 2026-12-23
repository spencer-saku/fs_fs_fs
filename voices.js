// Voice list and voice-file helpers, shared by the toolbar menu (popup.js) and the Spawn tab (content.js).
(() => {
  const CATALOG = 'https://huggingface.co/gradium/phonon-voices/resolve/main/voices/';
  // [name, file id in Gradium's catalog (or a file that comes with the extension), accent, vibe]
  const VOICES = [
    ['Savi picks', [
      ['slightly savi', 'voices/slightly-savi.safetensors', '', 'comes with fs_fs_fs'],
      ['Juniper', 'NIWIOv5vTi5eRMj8', 'US', 'cheerful, warm resonance'],
      ['Marlowe', 'Bla6SbVMczYnOhfK', 'US', 'bubbly, warm, supportive'],
      ['Pippa', 'uem82D50GRv2Dwma', 'UK', 'confident, upbeat, motivating'],
      ['Harper', '4SZHfMpw-p46Ywgs', 'US', 'modern, confident, friendly'],
      ['Brooklyn', 'D6COLz20Hw7uh3UK', 'US', 'warm, effusive, welcoming'],
    ]],
    ['More women', [
      ['Zoey', 'NbpkqMVS3CJeq2j8', 'US', 'playful, upbeat'],
      ['Everly', 'vjFyp2BcCyTlUmYb', 'US', 'soft, rounded, relaxed'],
      ['Hadley', 'bXwrkHhURL1VFJdG', 'US', 'settled, kind, clear'],
      ['Delia', 'nGzMHMPAWGaJFHOo', 'US', 'low, grounded, sincere'],
      ['Maeve', '6PWnV0Nq4wu7RVBT', 'UK', 'sparky, efficient'],
      ['Freya', 'GgfEkEJtxZR7gnpy', 'UK', 'young, glossy, bubbly'],
      ['Elodie-Rose', 'y9bQqIDnyxwqK01t', 'UK', 'sharp, enthusiastic, crisp'],
      ['Imogen', 'gDT1nz7Ie36ZhL-C', 'UK', 'bubbly, puts you at ease'],
      ['Lottie', 'm9MxpY6IUGXtWp76', 'UK', 'sparky, high energy'],
      ['Bryony', 'gfP44RlHwr2kEwk7', 'UK', 'full, rich, relaxed'],
      ['Tilly', '4rdlkbxRv4m3UQTW', 'UK', 'bright, welcoming'],
    ]],
    ['Men', [
      ['Easton', 'LMDIYE0Oa377Qh6Z', 'US', 'punchy, close'],
      ['Micah', '40QrMVgAxFiUnP9f', 'US', 'buoyant, playful'],
      ['Trevor', '0zLApsZfVLLNaEGl', 'US', 'buoyant, resonant'],
      ['Russell', '_6Aslh2DxfmnRLmP', 'US', 'high energy, encouraging'],
      ['Preston', 'qIxlZ7Ei8KvWlyQH', 'US', 'trim, focused'],
      ['Miles', 'd9XCyhjo4JhkHF1d', 'US', 'resonant, decisive'],
      ['Sterling', '6MFfc37kq0sBjBjy', 'US', 'warm, theatrical'],
      ['Alfie', 'X6NceqF285Gr04gb', 'UK', 'punchy, crisp'],
      ['Hugh', 'YyKcxPG7iIgS3jsK', 'UK', 'soft, airy, sincere'],
      ['Edwin', 'zUCxzrOrugTSis03', 'UK', 'efficient, firm'],
      ['Spencer', 'JOW0vchyswkQUMDS', 'UK', 'light, slow, patient'],
      ['Toby', 'dME3IWyZBvmh1n1q', 'UK', 'sparky, attentive'],
      ['Teddy', 'Zn7g6NxLqXlJb7Qi', 'UK', 'sparky, firm'],
      ['Reuben', 'CF0NgaMwHMMrHZn0', 'UK', 'confident, upbeat'],
    ]],
    ['Characters', [
      ['Fairy Godmother', 'QXNr0SvkukLB4wPq', '', 'warm, velvety alto'],
      ['The Snow Queen', 'NIWoEurJHMJjyUTe', '', 'cool, crystalline, regal'],
      ['Morwenna of the Deep', 'nOykTmcH9ydsGGIc', '', 'sultry, husky'],
      ['Master Aldric', 'gSgG5Tor0GPEnqzC', '', 'warm, aged wizard'],
      ['Fennick the Young Elf', 'cXoIXJ2llS8S0WOW', '', 'kind, curious'],
      ['Grub the Ogre', 'cYtsRSxV5q9IMehn', '', 'gruff, good-natured'],
    ]],
  ];
  const ALL = VOICES.flatMap(([, list]) => list);
  const DEFAULT_VOICE = 'slightly savi';

  // What the voice page needs to speak in `name`: a URL, or "custom" for a file you added.
  function argsFor(name, customNames = []) {
    if (customNames.includes(name)) return { voice: name, custom: true };
    const v = ALL.find(x => x[0] === name) || ALL.find(x => x[0] === DEFAULT_VOICE);
    return { voice: v[0], voiceUrl: v[1].startsWith('voices/') ? chrome.runtime.getURL(v[1]) : `${CATALOG}${v[1]}.safetensors` };
  }

  // Checks a .safetensors voice file and stores it. Returns the name it was saved under.
  async function addVoiceFile(file) {
    const buf = await file.arrayBuffer();
    if (buf.byteLength < 16 || buf.byteLength > 8 * 1048576) throw new Error('not a voice file (wrong size)');
    const headerLen = Number(new DataView(buf).getBigUint64(0, true));
    let header;
    try { header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, headerLen))); }
    catch { throw new Error('not a .safetensors file'); }
    if (!Object.keys(header).some(k => k !== '__metadata__')) throw new Error('the file has no voice data');
    const { customVoices: stored = [] } = await chrome.storage.local.get('customVoices');
    const base = file.name.replace(/\.safetensors$/i, '').replace(/[^\w .-]+/g, ' ').trim().slice(0, 40) || 'My voice';
    let name = base, n = 2;
    while (stored.some(v => v.name === name) || ALL.some(v => v[0] === name)) name = `${base} ${n++}`;
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await chrome.storage.local.set({ customVoices: [...stored, { name, b64: btoa(bin) }] });
    return name;
  }

  async function removeVoiceFile(name) {
    const { customVoices: stored = [], voice } = await chrome.storage.local.get(['customVoices', 'voice']);
    const update = { customVoices: stored.filter(v => v.name !== name) };
    if (voice === name) update.voice = DEFAULT_VOICE;
    await chrome.storage.local.set(update);
  }

  const DEFAULT_SETTINGS = {
    enableOn: 'spawn',        // 'spawn': only while a Spawn tab is showing · 'everywhere': in the background and on any site
    spawnMode: 'single',      // 'single': hooked into one Spawn game until you switch it · 'multi': follows the Spawn tab you last used
    speak: false,             // fresh installs start quiet
    dictation: {
      mode: 'off',            // 'off' | 'ptt' | 'handsfree'
      engine: 'unified',      // 'unified' (English, writes while you talk) | 'parakeet' (v3, 25 languages) | 'moonshine'
      pttKey: { code: 'Backquote', label: '`' },
      pauseMs: 1200,
      smart: false,
      phrase: { on: false, send: 'send it', cancel: 'scratch that' },
      start: { on: false, phrase: 'hey savi, okay savi', stayMs: 8000 }, // hands-free: ignore everything until you say one of these
      mic: { id: '', label: '' }, // '' is the system default
      gateDb: -60,            // noise gate: sound quieter than this is ignored (-60 is off)
      backMs: 3000,           // you talked over Savi: she picks back up after this much quiet
      leads: 'so, um, uh, yeah', // and starts again with one of these
      autoRate: false,        // Spawn asks "how is savi doing?" before it takes your words: answer "great" for you
      afterCut: 'finish',     // if there's a newer reply by then: 'finish' the one you cut off first, or 'skip' to the new one
    },
    momentos: {               // screenshots, films and sounds, asked for out loud
      on: true,
      shot: 'grab this, screenshot this',
      film: 'shoot this', filmStop: 'stop filming', // (not "film this": it gets heard as "feel this")
      sound: 'record this', soundStop: 'stop recording',
      from: 'ask',            // record sound from: 'ask' | 'mic' | 'game' | 'both'
      after: 'wait',          // once it's captured: 'wait' for your next message, or send it 'now'
      keepMB: 2048,           // then the oldest go first (0: keep everything)
      copy: false,            // also save to Downloads/fs_fs_fs
    },
  };

  // "/@spencer/savi-speak@dev" -> { owner: 'spencer', game: 'savi-speak', branch: 'dev' }; null if it isn't a game page
  function gameFrom(path) {
    const m = /^\/@([^/]+)\/([^/@]+)(?:@([^/]+))?/.exec(path || '');
    const clean = s => { try { return decodeURIComponent(s); } catch { return s; } };
    return m ? { owner: clean(m[1]), game: clean(m[2]), branch: m[3] ? clean(m[3]) : '' } : null;
  }

  globalThis.SAVI_VOICES = {
    CATALOG, VOICES, ALL, DEFAULT_VOICE, DEFAULT_SETTINGS, argsFor, addVoiceFile, removeVoiceFile, gameFrom,
    PREVIEW_TEXT: "Hi! I'm ready when you are. What are we building today?",
  };
})();
