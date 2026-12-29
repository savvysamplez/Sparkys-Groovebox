# Review: a studio timeline in a music app (React/TypeScript screen, Rust audio engine)

The files to review are copied into this folder. Do NOT change them. No web search. Read only these files. Write REPORT.md, at most 60 lines.

What it should do:
1. Tracks have names. Clips (samples) keep one of 16 colours each.
2. Dragging a sample in shows its shape and where it will land. Dropping below the last track makes a new track (8 at most).
3. A loop bar over the ruler: drag ends, middle, or empty strip. `loop` in the groove; the whole groove is stored as no loop. The engine (`score.rs`: `around`, `after`, `tail`) goes round that part with a 3 ms crossfade.
4. Several clips can be picked with Shift-click, then moved, copied, pasted, duplicated or deleted together.
5. On one track the later clip in `clips` is on top and hides what is under it. `planOf`/`heardOf` sends only the parts that can be heard. Moving the top one away brings the lower one back.
6. `trimStart` drags the front edge: the end stays, and it can't go before the sample's own start.
7. `catchOn`: snaps to the grid, or to other clips' edges when within 8 pixels.

Rules: the audio thread may not wait, allocate or free. Undo is one step per drag (the `key` given to `change`). Esc cancels a drag.

Look for REAL bugs only: wrong sums, lost clips, stuck drags, stale state in React handlers, clicks in the sound, indexes out of range, panics. For each: file and line, exact steps or numbers that make it go wrong, and a small fix. Rank by severity. Say plainly if you find nothing in an area. No style remarks.
