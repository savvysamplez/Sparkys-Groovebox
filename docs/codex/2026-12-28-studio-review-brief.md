# Review: a small studio, an 18-band equaliser and saved layouts

You are reviewing new code in a Windows music player (Tauri 2, React 19, Rust). Look for real bugs.
Read only: change nothing in the project. Write your findings to `REPORT.md` in this folder.

The project is at `the project folder`. Nothing here is committed, so read the
files themselves.

## New code to review
- `src-tauri/engine/src/score.rs`: plays samples laid out on tracks. It runs on the sound card's thread, so it
  must never wait, allocate, or be the last to free anything big.
- `src-tauri/engine/src/eq.rs`: now 5 bands or 18, only one set in use. `gains` works the 18 out together.
- `src-tauri/engine/src/deck.rs`: where both are used (`studio`, `set_eq`, `sampling`, `stop_samples`).
- `src-tauri/player/src/studio.rs`: loads and stretches samples, lends scores to the sound thread (`lend`,
  `rest`), renders and saves. Compare with `player/src/sampler.rs`, which works in the same way.
- `src-tauri/src/main.rs`: the commands from `hear_sample` to `finish_groove`.
- `src/groove.ts` (rules, with `tests/groove.test.ts`), `src/Studio.tsx` (the page and `useGroove`),
  `src/Shelf.tsx` (shared with `src/Sampler.tsx`), `src/Bands.tsx`, and in `src/layouts.ts` and `src/App.tsx`
  whatever is about saved layouts, `space` and `groove`.

## What it should do
- Samples snap to a beat grid, follow the tempo if they have one, and go round when they're made longer.
- Changes while it plays carry on from the same beat. The music and the studio never play together.
- The groove is kept when the app closes. Undo works, and dragging something is one step of it.
- Up to 5 minutes, 8 tracks, and 10 minutes of samples held at once. It's for laptops with 8 GB of memory.
- The space bar and the arrow keys only work the area that was used last.

## What to look for
Races between commands, stale state in React, lost changes, wrong sums at the edges, clicks in the sound,
memory that's never let go, files that could be overwritten or lost, and keys that do the wrong thing.
Skip style, naming and anything you can't show a way to trigger.

For each finding give: how bad it is, file and line, exactly how to trigger it, and a short fix. Put the worst
first. Say plainly if a part is fine. Don't run builds or the app.
