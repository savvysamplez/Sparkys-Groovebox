# Review: listening to Windows' sound, and online site windows

Review only. Don't change the project. No web searches. Write REPORT.md here, under 500 words, worst first,
only real bugs you can explain with a concrete sequence of events. Say so if there are none.

A Windows music player (Tauri 2, Rust, React). New: it can listen to whatever Windows is playing (WASAPI
loopback through cpal 0.18) so its visualiser moves to it, shows the song name from Windows' media sessions,
and opens music sites in a window of its own.

Read, in the project:
- src-tauri/player/src/listen.rs
- src-tauri/src/outside.rs
- src-tauri/src/main.rs (App::listen, outside, open_online, forget_online, open_window, set_up's tell, main's window events)
- src-tauri/engine/src/heard.rs
- src/sites.ts, src/Online.tsx, and how src/App.tsx, src/Top.tsx, src/VisualsWindow.tsx use them

Look hardest at: threads and locks that could wait on each other, races when starting a song here while
listening, sound devices being unplugged, websites reaching the player's commands or files, and window
labels or saved places going wrong.
