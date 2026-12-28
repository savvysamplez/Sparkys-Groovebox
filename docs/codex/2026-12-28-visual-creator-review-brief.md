# Code review: a visual creator in a desktop music player

The `code` folder has part of a Windows desktop app (Tauri 2, React 19, TypeScript, Rust).
New here: a screen for making Milkdrop visuals with sliders (`Creator.tsx`, `create.ts`),
saving them as `My Visuals\Category\Name.milk` (`visuals.rs`, `main.rs`, `SaveVisual` in
`Popups.tsx`), and watching them by category (`App.tsx`, `Visuals.tsx`, `show.ts`).

Read only these files. Don't search the web, install anything or change the code. Look for
real bugs that a user could meet: lost work, wrong file replaced or deleted, undo mistakes,
state that goes stale after an await, races, leaks, keys handled twice, and bad path checks.
Skip style, naming and guesses about files you can't see.

Write `REPORT.md`, at most 600 words: each bug with file and line, the steps that cause it,
and a short fix. Worst first. Say so if you find none.
