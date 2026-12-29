# Code review: a sampler in a desktop music player

Read only. Do not change the project, do not build it and do not run it. Write your findings to `REPORT.md` in this folder.

The project is at `<the project folder>` (Tauri 2, Rust, React 19, TypeScript). `git diff` and the untracked files there show the change. Review only these:

- `src-tauri/engine/src/pads.rs`, `chop.rs`, `snippet.rs` (pads.rs runs on the sound card's thread, so it must never wait, allocate or free)
- `src-tauri/player/src/sampler.rs`, and the changes in `dj.rs`, `dj/booth.rs`, `studio.rs`, plus `src-tauri/src/main.rs`
- `src/Sampler.tsx`, `Pads.tsx`, `Wave.tsx`, `Controls.tsx`, `work.ts`, `chops.ts`, `press.ts`, `look.ts`, `engine.ts`, and the changes in `App.tsx` and `layouts.ts`
- `src/styles.css`, only the sampler part (`.kit` and what's near it): grid areas that don't match, things that can't be reached or overlap in a window 1366x700, 1920x1000 or 760 wide

What it should do:

- 16 pads in banks A and B. Keys 1 to 8 play the bank that's chosen. A pad stops when it's let go, or plays to its end.
- Fill pads chops at the drum hits, into 4, 8 or 16 even parts, or at the user's own cuts. Pads marked Keep are left alone. Undo cuts takes back a cut or a fill.
- Each pad: pitch up to 24 semitones either way (faster when higher), volume, reverse, fade in and out, repeat (off, round, back and forth) with a blend at the join.
- One at a time: a pad cuts off the one before. On the beat: waits for the next beat. Match tempo: fits a sample to the song that's playing.
- Old saved settings (8 pads, `looped` true or false) must still load.
- Four layouts, and knobs or sliders in any of them.

Look for real bugs: lost or reordered changes, races between saving, filling and undoing, stuck pads, stale React closures, clicks in the sound, out-of-range reads, work on the audio thread that isn't allowed, wrong piece numbers, broken old settings, broken keyboard use. For each give the file and line, what goes wrong and in what steps, and a small fix. Order them by how bad they are. Leave out style opinions, and say so if you're unsure of one. At most 15.
