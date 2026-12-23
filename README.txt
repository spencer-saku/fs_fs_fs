fs_fs_fs 1.9.0 - flow state, for Spawn, from Spencer. (It used to be called Savi Speaks.)
Hear Savi's replies, talk to her, show her things, and play focus music. All on your device.

Install (once)
1. Unzip this folder somewhere it can stay.
2. Open chrome://extensions and turn on Developer mode (top right).
3. Click "Load unpacked" and pick the fs_fs_fs folder.
4. Pin fs_fs_fs to the toolbar (puzzle-piece icon > pin). That button opens the menu.
5. Reload your Spawn tab.

Updating (keeps your downloaded models and voices)
  Replace the files in your extension folder (whatever it's called) with the new ones, then click the
  reload arrow on fs_fs_fs in chrome://extensions. Don't click Remove: removing an extension
  makes Chrome delete everything it stored: the speech model, your voices and your own tracks.
  From 0.8 on the extension has a fixed ID, so updating never loses the model again.
  Coming from 0.7 or earlier (no fixed ID yet): remove the old one and load this version fresh, once.
  The model downloads one last time; after that, updates keep it.

The menu (click the fs_fs_fs toolbar button)
  The strip at the top shows which Spawn game fs_fs_fs is hooked into (its name comes from the
  address: spawn.co/@you/your-game). Only that game gets your words, and only its Savi talks.
    Single  stays in one game. In another game, open the menu and click "Hook into ...".
            With one game open it hooks in by itself. If the hooked tab closes and several
            games are left, it waits for you to pick.
    Multi   follows the Spawn tab you used last, and stays with it while you're on other sites.
    Click the game's name to go to its tab.
  Three tabs: Settings, Transcripts (everything you've dictated) and Momentos (everything you've
  captured). In Settings, click a section's title to fold it; it stays how you left it.
  Enable on        Spawn only: Savi reads and listens only while a Spawn tab is showing.
                   Everywhere: she keeps reading and listening while you're on other tabs, and
                   what you say still goes to your Spawn tab in the background. (Chrome stops drawing
                   hidden tabs, so fs_fs_fs asks Spawn's page to keep putting new messages in the
                   chat. The game itself keeps resting.) With push-to-talk,
                   "Allow" lets the key work on any site (Chrome asks you once).
  Savi's voice     Read aloud on/off (off hides the voice settings), pick a voice
                   (Preview plays a sample), remove your voice files with x.
                   "slightly savi" comes with fs_fs_fs and is the default.
                   "+ Add voice files" opens a small window: choose or drop .safetensors
                   files there. Each shows "saving..." then "added"; the last one is selected.
                   The link under it opens Gradium's studio, where you can make one.
  Talk to Savi     Off / Push-to-talk / Hands-free.
                   "Allow microphone" opens a one-time permission tab.
                   Below it, each group of settings is one line showing what it's set to.
                   Click a line to open it.
  Hold to talk     click it, then press any key or a side mouse button (default: backtick `).
  Microphone       which mic to use. If it's unplugged, the system default is used until it's back.
                   Noise gate: the live level of your mic, with a silver line you drag. Sound under
                   the line is ignored. "Set it for me" listens to the room for two seconds and puts
                   the line just above it. All the way down is off.
  Speech model     (shown when dictation is on) Nothing downloads until you click Download;
                   a wave line under the button shows the download.
                   Parakeet Unified (default, about 660 MB once): writes while you talk, so the wait
                   after you stop stays short however long you talked. English only.
                   Parakeet v3 (about 670 MB once): 25 languages. It starts writing when you stop, so
                   long messages take longer.
                   Moonshine Base (about 60 MB): quicker to get, a little less accurate. English only.
                   Pick another one and the one you have keeps working until it's downloaded.
  When to listen   (hands-free) "Wait for a start phrase": until you say "hey savi" (or your own;
                   list several with commas) nothing is written down, sent or saved. The mic is open
                   to catch the phrase, and what it hears is checked on this computer, then forgotten.
                   After you send something she stays awake a while (0-30 s), so a follow-up doesn't
                   need the phrase again. Works with all three ways to send.
  When to send     (hands-free) pick one; its settings open under it:
                     After a pause         send after this much silence (0.5-5 s)
                     Smart turn detection  sends when you sound finished; if you don't, it gives
                                           you this long to go on (its own 0.5-5 s timer)
                     Only send on phrase   default "send it"; "scratch that" clears. List several
                                           with commas: "send it, over to you"
                   "delay preview" shows the wait: the face talks, stops, and a dot rides the line.
  If you talk over Savi
                   A cough or a click: she dips for a moment and carries on. Real words: she stops,
                   waits until you've been quiet this long (0.5-10 s), then picks up from her last
                   small pause, starting with a random "so", "um", "uh" or "yeah" (edit the list, or
                   empty it for none).
                   If there's a newer reply by then:
                     Finish previous   she finishes the one you cut off, then reads the new one
                     Skip to current   once you've sent a message, she drops the old one
  Auto-rate "great"
                   Now and then Spawn asks "how is savi doing?" and won't take a message until you
                   answer. On: your next dictated message answers "great" first, then goes. Off (the
                   default): your words wait up to two minutes for you to answer, then go.
                   Only dictated messages do this; if you're typing, the question stays up for you.

Momentos: show Savi what you mean
  Say one of these (or your own words for them), in either way of talking:
    "grab this"     the picture freezes and a crosshair appears. Drag out an area. Enter takes the whole
                    game, Esc cancels.
    "shoot this"    the same, but it films that area, with your game's sound, until "stop filming".
                    The words themselves are cut off the end.
    "record this"   asks what to record: Microphone, Game sound or Both. Click or say it. It goes on
                    until "stop recording".
  They count only at the start of what you say. Anything after them is your message, and goes along:
  "grab this, the wing is clipping". So does what you say while filming. "Grab this tree and move it"
  is just talk: she gets the words.
  What you captured waits under Savi and goes with your next message, spoken or typed. "Send it"
  sends it on its own; x leaves it out.
  Ctrl+Shift+6 takes a screenshot too, and stops a film or a recording.
  The first time in a tab, Chrome wants you to press that shortcut (or open this menu) once before
  fs_fs_fs may see it. It lasts until you close the tab.
  Settings (the Momentos section)
    Capture by voice on or off, and the words for each (several with commas).
    Record sound from: Ask me, Mic, Game or Both.
    Once it's captured: wait for your next message, or send it right away.
  The Momentos tab
    Everything you've captured. Send to Savi, Save (to your Downloads), Keep, Delete.
    It's all stored in the browser on this computer. Over the limit (2 GB unless you change it) the
    oldest go first; kept ones never do. "Also save to Downloads/fs_fs_fs" makes a copy of each.
  Good to know
    Pictures are PNG, films WebM (up to 1920 wide), sounds WAV. A film or a recording stops by itself
    after 30 minutes. Long sounds are saved at a lower rate, to stay under Spawn's 50 MB.
    It sees the Spawn tab, not your whole screen, and game sound means that tab's sound: Savi's voice
    and the focus music aren't in it.
    Filming the whole game: the Stop button bows out so it isn't in the film. Say "stop filming", press
    the shortcut, or stop it from this menu.

Focus music (pinned to the bottom of the menu)
  Play, the track, next. The chrome line along the top edge is the position; drag it to seek.
  Click the track's name for the list: pick a track, remove one with x, set the volume.
  + Add tracks     opens a small window: choose or drop audio files there (mp3, ogg, wav, flac,
                   m4a). They're copied into the extension, so they're still there after a
                   restart, and turned up or down to sit level with the others.
  Dim while talking  the music drops back while Savi or you are talking.
  Loop button      lit: this track repeats for ever. Dark: it plays on to the next one. Each track
                   remembers its own; a loop arrow marks the loopers in the list.
  Music keeps playing after the menu closes and on any tab.
  Removed an included track? "Bring back the included tracks" appears under the list.

On Spawn's rail: a band of liquid chrome around Savi's button
  you talking     it swells with your voice, with a silver glow
  writing/sending it flows a little faster while your words go to Savi
  Savi talking    it swells with her voice
  Savi thinking   it draws in to a small chrome comet spinning on her forehead,
                  and flows back out when she starts talking
  downloading     it fills clockwise around her as her voice downloads

Under Savi's face
  |<  []  >|       previous sentence, stop, next sentence; n/m under them shows where you are.
                   When she's quiet the middle button is play: it carries on from the sentence you
                   stopped at, or says her last reply again if she'd finished it.
  Ring             purple while the voice downloads or Savi talks; teal while you're heard.
  Label            "listening", "writing it down...", or "4 words - say 'send it'".

Wisps
  When a wisp posts in the chat, Savi doesn't read it out. She says "A wisp has updated their work",
  once for a flurry of them, and never in the middle of her own reply.

Transcripts
  Every message dictation wrote down, newest first, with Copy and x (delete).
  Words you scratched, or that never got sent, are kept too (dimmed), so nothing is lost.
  The newest 500 are kept.

Toolbar icon
  The orb          melts with a teal glow while you talk, and melts beside gold bars while Savi
                   talks. The louder the voice, the more it moves. Still the rest of the time.
  Badges
    teal dot       mic open (grows with sound)
    teal ring      waiting for your start phrase
    gold pause     Savi's waiting for you to finish
    purple dots    writing your words down     purple arrow  sending to Savi, then a teal tick
    purple bar     speech model downloading (dictation can't work until it's full)
    red dot        filming or recording
    red !          a problem (mic blocked, send failed)
  With your computer's Reduce Motion setting on, the orb stays still and teal bars show instead.
  If the dot never grows when you talk, the extension isn't getting your mic.

Talking to Savi
  Push-to-talk: hold your key, speak, let go. It's typed into Savi's message box and sent.
  Hands-free: just talk. It sends after your pause (or your phrase). Savi stops when you talk over
  her and never starts while you're talking; a reply that comes in meanwhile waits until you're
  done. An unsent message doesn't keep her quiet. She ignores her own voice coming out of your
  speakers when she can, but headphones are still the surest way.
  Anything you'd already typed in her box is kept; your words are added after it.
  It works with her chat hidden or closed: your words go straight into her message box
  (closed: it opens her chat first). If sending fails, the rail shows your words to copy.
  The first time you talk, the speech model downloads; the rail shows its progress.

Keyboard
  Ctrl+Shift+9  stop Savi talking
  Ctrl+Shift+8  dictation on/off (returns to the mode you last used)
  Ctrl+Shift+7  play or pause the focus music
  Ctrl+Shift+6  screenshot; stop filming or recording
  Alt+Shift+S   mute or unmute Savi
  Change these at chrome://extensions/shortcuts. After updating from an older version, Chrome may
  leave a new shortcut empty: set it there.

If something's wrong
- Red ring and "voice failed - retry": hover the label for the error, click to retry.
- Console messages start with [fs_fs_fs].
- The voice runs in the extension's hidden page. Inspect it from chrome://extensions:
  "Inspect views: offscreen.html".

- Dictation runs in the same hidden page; its log shows model downloads and errors.
- "mic blocked": open the menu and click "Allow microphone".
- Dictation log: chrome://extensions > fs_fs_fs > Inspect views: offscreen.html > Console.
  Every step is logged as [fs_fs_fs stt] (speech start/end, transcribe, heard "...", send).
  Type saviDictation.events there to see the last 300 steps.
- "couldn't type into Savi's box": open her chat (Tab) once, then try again.

Credits and licences
Speech to text: NVIDIA Parakeet Unified EN 0.6B, licensed by NVIDIA Corporation under the NVIDIA Open
Model License, in the ONNX version made by the sherpa-onnx project; writing while you talk is an idea
from Hex (github.com/anomalyco/hex, MIT). parakeet.js 1.4 with NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0), Moonshine Base
(MIT) via Transformers.js, Silero VAD v5 (MIT) via vad-web, Pipecat Smart Turn v3 (BSD-2),
ONNX Runtime Web 1.31 (MIT). Models download from Hugging Face on first use.
The voice runtime in vendor/phonon-tts is Gradium's phonon-tts 0.10.0 (MIT or Apache-2.0);
the Phonon 31M English weights are Apache 2.0.
Music: Deep focus synth and Pink spaceship noise were made for fs_fs_fs. Rain on a window is
adapted from the "rain on window" sound in Moodist (github.com/remvze/moodist), which lists its
sounds as CC0 or Pixabay Content License. Train tracks, Stone in Focus, Subwoofer Lullaby and
Interstellar were supplied by Spencer.
Voice: slightly savi was made by Spencer in Gradium.
