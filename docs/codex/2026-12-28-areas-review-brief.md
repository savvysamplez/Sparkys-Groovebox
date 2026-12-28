# Review: areas of a desktop music player's window

React 19 + TypeScript inside a desktop web view (Chromium). The code is in `src/` here (a copy, with
some files left out, so don't try to build it). Read only. Don't change it.

New in this version:
- `layouts.ts`, `Area.tsx`: each area of the window can be "in use" (lit, last one clicked) and some can
  fill the window. `settle()` works out what's really true when areas come and go.
- Space plays or stops the tune, or the open sample if the sampler is the area in use
  (`App.tsx`, "Keys that work anywhere"). A button that was clicked with the mouse must not take
  Space, but one reached with Tab must. Arrow keys move the sample only while the sampler is in use.
- `Edge.tsx`: edges dragged to resize side panels, turntables and the sample's wave.
- Side panels fold away. There's a menu of suggested layouts (`showLayouts` in `App.tsx`).
- After pressing Grab (top bar), the area in use must be the decks, so Space stops the tune.

Look for real bugs only: stale closures, lost state, wrong area in use, things that can't be got back
to, CSS rules that beat each other wrongly, crashes when an area isn't in the page. No style advice.

Write `REPORT.md` here: at most 10 findings, worst first, each with file, line, how to make it happen,
and a short fix. Say which you are sure of.
