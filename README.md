<p align="center">
  <img src="media/orb.gif" width="640" alt="fs_fs_fs: a chrome orb that melts when someone talks">
</p>

A Chrome extension for making games on [Spawn](https://spawn.co) without typing. You talk to Savi, she talks back, and you can keep playing the whole time.

## What it does

- **Talk to Savi.** Hold a key while you speak, or go hands-free and just start talking.
- **Hear her answer.** Her replies are read out loud. Talk over her and she stops, then picks up where she left off.
- **Show her what you mean.** Say "grab this" to screenshot part of your game, "shoot this" to film it, or "record this" for sound. It goes along with your next message.
- **Play focus music.** Rain, train tracks, synths, or your own files. It gets quieter while someone's talking.

The speech recognition, Savi's voice and the music all run on your own computer. You don't need an account or an API key.

## Install

1. Download fs_fs_fs and unzip it somewhere it can stay. Chrome runs it from that folder.
2. Go to `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `fs_fs_fs` folder.
4. Reload your Spawn tab.

To keep it handy, click the puzzle piece in Chrome's toolbar and pin fs_fs_fs.

## Set it up

Click the orb in your toolbar to open the menu.

- **To hear Savi:** tick **Read aloud**.
- **To talk to her:** choose **Push-to-talk** or **Hands-free**, click **Allow microphone**, then download the speech model.

Her voice and the speech model (about 660 MB) each download once. The push-to-talk key is backtick (`` ` ``) until you pick another. Headphones are best, so your mic doesn't pick Savi up.

## Things to say

| Say | What happens |
| --- | --- |
| "grab this" | Drag a box around part of your game to screenshot it |
| "shoot this", then "stop filming" | The same, but it's a video |
| "record this", then "stop recording" | Records your mic, the game, or both |
| "hey savi" | Wakes her up, if **Wait for a start phrase** is on |
| "send it" or "scratch that" | Sends or clears what you've said, if **Only send on phrase** is on |

You can change any of these to your own words in the menu. Everything you capture is saved in the menu's **Momentos** tab.

The first time you capture something in a tab, you'll be asked to press `Ctrl+Shift+6` once. Chrome needs that before an extension can see the page.

## Shortcuts

| Keys | What they do |
| --- | --- |
| `Ctrl+Shift+6` | Take a screenshot, or stop filming or recording |
| `Ctrl+Shift+7` | Play or pause the music |
| `Ctrl+Shift+8` | Turn listening on or off |
| `Ctrl+Shift+9` | Stop Savi talking |
| `Alt+Shift+S` | Mute or unmute Savi |

On a Mac, use `⌘` instead of `Ctrl`. You can change the first four at `chrome://extensions/shortcuts`.

## Updating

Replace the files in your `fs_fs_fs` folder with the new ones, then click the reload arrow on `chrome://extensions`.

Don't click **Remove**. That deletes your downloaded speech model, voices and tracks.

## Not working?

- **Savi's quiet:** check that **Read aloud** is on, then reload your Spawn tab.
- **She can't hear you:** click **Allow microphone** in the menu. The teal dot on the orb should grow when you talk.
- **Your words don't show up in chat:** open Savi's chat once, then try again.
- **She's listening to the wrong game:** open the menu from the game you want and click **Hook into**.

Something else? Open an issue and tell me what happened.

## Credits

Made by Spencer, with a lot of help from the open source projects in [CREDITS.md](CREDITS.md).
