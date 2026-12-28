# Review a sampler for bugs

A Windows music player (Tauri 2, Rust, React) has a new sampler. Read the code (don't change it) and look for real bugs. The project is at
the project folder

New or changed files:
- src-tauri/engine/src/grab.rs: a ring that always holds the last 2 minutes of sound
- src-tauri/engine/src/pads.rs: plays samples over the music, on the sound card's thread
- src-tauri/engine/src/snippet.rs: trims, reverses, changes speed, fades, reads and writes WAV
- src-tauri/engine/src/deck.rs: mixes the pads in and feeds the ring
- src-tauri/engine/src/mix.rs: only `Timeline::on_beat`
- src-tauri/player/src/sampler.rs: holds the sound being changed, the pads and the My Samples folder
- src-tauri/player/src/files.rs: saves and deletes in the user's own folder
- src-tauri/player/src/listen.rs and sound.rs: feed the ring from Windows' sound, and keep the sound device open
- src/Sampler.tsx, src/Zoom.tsx, src/span.ts, src/snippet.ts, src/Decks.tsx: the screen, and zooming the waveforms

Look hardest at:
1. Anything on the sound thread that could wait, allocate, free a large sample or panic.
2. Threads getting in each other's way: locks taken in different orders, an old answer replacing a newer one, lost pads.
3. Files: anything that could lose, overwrite or delete a user's file, or reach outside the folder.
4. The screen: stale state in effects, timers or listeners left behind, drags that get stuck, zoom maths at the edges.

Rules:
- Only report what you can show would go wrong: the file and line, the exact steps, and what happens. No style points, no guesses.
- Don't run builds or tests, and don't use the web.
- Write at most 10 findings to REPORT.md in this folder, worst first, each with a short suggested fix. If something is sound, don't mention it.
