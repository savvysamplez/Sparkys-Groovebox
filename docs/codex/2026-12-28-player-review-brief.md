# Review for bugs

`code/` holds the core of an offline desktop music player (Rust engine, React screen). Read only these files. Don't search the web or build anything.

- `deck.rs` renders sound in the audio callback. It takes Start, Swap and Seek commands.
- `dj.rs` runs on its own thread: queue, choosing the next song, planning mixes, skip.
- `finder.rs` finds beats in the background. `library.rs` is the SQLite store. `sound.rs` opens the sound device. `choose.rs` picks the next song.
- `App.tsx`, `Songs.tsx`, `Queue.tsx` are the screen.

Look for real bugs a user would hit: getting stuck, silence, the wrong song playing, crashes or poisoned locks, lost queue or settings, races between threads, stale React state, leaks.
Ignore style, naming, missing tests and anything only theoretical.

Write `REPORT.md`: at most 10 findings, most serious first. For each: file and line, the exact steps that trigger it, what goes wrong, and a small fix. If you aren't sure, say so. If there are fewer real ones, list fewer.
