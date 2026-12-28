# Bug review

## 1. Changing the output device can leave playback silent

- **File and line:** `code/sound.rs:133`
- **Trigger:** Start playback, then switch or disconnect the active output device while the song is playing.
- **What goes wrong:** The stream error callback deliberately ignores `DeviceChanged`, so `lost` remains false and the owning thread does not discard and reopen the stream. If the old stream stops delivering audio, the player can remain marked as playing while producing silence.
- **Small fix:** Treat `DeviceChanged` as a lost stream and set `lost` so the loop closes and reopens the output stream.

## 2. A startup fetch can overwrite newer playback state

- **File and line:** `code/App.tsx:100`
- **Trigger:** Open the window while playback state changes before the `engine.everything()` request in the subscription effect resolves. The `now` listener is already active at line 84.
- **What goes wrong:** The event handler applies the newer `Now`, then the older startup snapshot resolves and replaces it. The screen can show the wrong current song, queue, or play state until another `now` event arrives.
- **Small fix:** Avoid applying the startup `now` snapshot after the listener is active, or sequence/version the snapshot and events so an older result cannot replace newer state.

## What came of it

1. Not a bug. On Windows, cpal reports a lost device as `StreamInvalidated` or `DeviceNotAvailable`, and the player reopens the sound for both.
2. Fixed in `src/App.tsx`.
