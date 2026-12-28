# Modular layout: the plan

The owner wants the window to be theirs to arrange, one step at a time, with room for areas that
don't exist yet. Codex's early report and pictures are in
[docs/codex](codex/2026-12-28-modular-layout-report.md).

## Built (28 December 2026)
- **The area in use is lit**, and a small "Space" tag shows which Play button the space bar works.
- Songs, sampler, turntables, queue and equaliser can each fill the window. Double-click along the
  top, or Esc to go back.
- Edges drag to resize the side panels, the turntables and the sample. The side panels fold away.
- **Layouts** at the top suggests six: Mixing, Finding songs, Sampling, Making a groove, Shaping the
  sound, Just listening. Then there's Back to normal.
- **My own layouts**: saved by name from the same menu. Saving with a name that's taken replaces it.
- **18-band equaliser**, in the middle of the window. Half an octave between bands, from 55 Hz to
  20 kHz. Bands that close reach into each other, so the engine works all eighteen out together
  until each slider gives what it says. The five and the eighteen are kept apart, and one is used.
  Moving one takes its neighbours along (One, Nearby or Wide), always worked out from where they were
  when it was picked up. **Presets** has nine standard settings, and the user's own by name.
- **The studio**, a small DAW. What's made in it is a "groove". See below.

## How to add an area
1. A line in `AREAS` in `src/layouts.ts`: whether it can fill the window, and which side it's in.
   `isShowing` says when it can be seen.
2. `useArea("name", "classes")` on its outside element, which does the lighting and the double-click.
   `<Grow>`, `<Fold>` and `<Edge>` are the buttons and edges.
3. If it plays something of its own, a new kind of `space` in `App.tsx`, with a `<SpaceKey>` on its button.
4. A suggested layout that uses it: one line in `SUGGESTIONS`.

Everything about the layout is kept in one place, `View.layout`, so that saving layouts by name only
means keeping several of them. Class names need care: check a new one isn't used already.

## Next steps, each needing the owner's yes
1. **Move areas about**: drag one to another's edge and they share the space ("dock and split",
   Claude's pick over a snapping grid or a full-width rack). **Arrange** unlocks it, with Done,
   Cancel and Undo. Normal stays the default. Pause, Mix now, Skip and Volume never move.
2. **Pop an area out** to another screen, and bring it back if that screen is unplugged.

## How the studio works
- The screen owns the groove (`src/groove.ts`): tracks, and clips placed in beats. It turns it into a
  plan of speeds and times, and `player/src/studio.rs` loads the samples and hands the engine a score.
- Each sample is loaded once at each speed it's used at. There's a limit of 10 minutes of samples
  (106 MB), and they're let go when the page is left.
- Samples with beats saved in them follow the tempo without changing pitch. Others keep their own
  length, and go round on the next beat, or part of one, that they've finished by.
- Changes while it plays go over to the new score in 3 ms, from the same beat.
- The music and the studio take turns. The deck stops the studio when the music starts.
- Limits: 5 minutes, 8 tracks, 1,000 clips. A finished sample can be 2 minutes, like any other.
- Codex's review is in [docs/codex](codex/2026-12-28-studio-review.md). Not changed, on purpose: the
  space bar works the tune when the studio is empty, and the limiter and the swap between equalisers
  are as they were, as the faults are too small to hear.

## Ideas for later (none agreed)
- Studio: fades and effects on a track, recording from the pads, and a click to play along to.
- Visuals inside the main window, and recently played.
