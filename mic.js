// Asks once for microphone access for the extension. The hidden voice page can then use it.
const result = document.getElementById('result');
async function ask() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    result.textContent = '✓ Done. You can close this tab and go back to Spawn.';
    result.className = 'ok';
    // Nudge the voice page to (re)start listening with the new permission.
    const { settings } = await chrome.storage.local.get('settings');
    if (settings) await chrome.storage.local.set({ settings: { ...settings, micGrantedAt: Date.now() } });
  } catch (e) {
    result.textContent = `The microphone was blocked (${e.name}). Click the icon in the address bar to allow it, then try again.`;
    result.className = 'err';
  }
}
document.getElementById('ask').onclick = ask;
ask();
