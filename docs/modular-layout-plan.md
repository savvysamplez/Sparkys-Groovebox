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

## Built (29 December 2026): areas in windows of their own
- The sampler, studio, 18-band equaliser, effects and queue each have a button that moves them to a
  window of their own. The same button there puts them back, and so does closing the window.
- **Three screens**, in Layouts: the studio here, the sampler and the visuals each on another screen.
  Windows open where they last were, full screen or not, if that screen is still plugged in. Saved
  layouts remember which areas had a window. Back to normal brings them all home.
- Samples can be dragged from one window to another, and songs on to a queue in its own window.
- Let go of on another screen, a window takes up the same share of it as it did of the last one (`fit`
  in `main.rs`). Windows may resize it again as it crosses, so `fit` looks and puts it right.
- **No window of ours has a bar from Windows, and new ones shouldn't either** (the owner's rule). `src/WindowBar.tsx`
  has the buttons, at the end of the top row, which moves the window. The visuals are moved by their picture.
  Music sites keep the bar, as their pages aren't ours to add to.
- Writing and buttons grow with each window (`src/bigness.ts`), or stay the size chosen in Options.
  They never get so big that there's less room than in the smallest window.
- In a window of its own, the sampler's pads take whatever height is left.
- Grab now and Other apps are also in the sampler, wherever it is, and in the studio's own window.
- Not yet: the DJ decks, turntables, songs and library.

How it works:
- Each window runs the whole of `App.tsx`, with `only` set to its area from the window's label. The
  main window alone looks after the order songs play in, the visuals, and position of the music.
- One window owns each area's work (`isHere`). The sampler's goes by way of a shelf in the engine
  (`shelve`), and the studio's through its saved groove. Undo steps don't go along.
- The engine tells every window what another changed: `view` (only the parts that did), `sound`,
  `switches`, `lists`, `samples` and `open-areas`. The first three carry `from`, so a window ignores its own.
- For dragging, the window it began in keeps hearing the mouse. `carry` asks Windows which window is
  under it, and that one gets `carried` with the place in its own dots. See `useCarried`.
- A sample being dragged is looked after by `SampleDrag` in `App.tsx`, not by the page it came from, so it
  goes on when the studio opens in place of the sampler. `pickUp` starts one, and `useCarried` takes it, whether
  it's from this window or another. `studio-put` and `save-first` go to whichever window has the studio or sampler.

## How to add an area
1. A line in `AREAS` in `src/layouts.ts`: whether it can fill the window, and which side it's in.
   `isShowing` says when it can be seen.
2. `useArea("name", "classes")` on its outside element, which does the lighting and the double-click.
   `<Grow>`, `<Fold>` and `<Edge>` are the buttons and edges.
3. If it plays something of its own, a new kind of `space` in `App.tsx`, with a `<SpaceKey>` on its button.
4. A suggested layout that uses it: one line in `SUGGESTIONS`.
5. To let it have a window of its own: `pops` in its line, a line in `AREAS` in `main.rs`, and its name
   in `capabilities/areas.json` (a test checks that the three agree). If it's in the middle of
   something that isn't saved, give its hook `mine` and `keep`, as `useWork` has.

Everything about the layout is kept in one place, `View.layout`, so that saving layouts by name only
means keeping several of them. Class names need care: check a new one isn't used already.

## Next steps
1. **Move areas about** (needs the owner's yes): drag one to another's edge and they share the space ("dock and split",
   Claude's pick over a snapping grid or a full-width rack). **Arrange** unlocks it, with Done,
   Cancel and Undo. Normal stays the default. Pause, Mix now, Skip and Volume never move.
2. **Windows for the rest**: the DJ decks, turntables, songs and library. The owner wants "the whole
   thing" to be able to go modular.

## How the studio works
- The screen owns the groove (`src/groove.ts`): tracks, and clips placed in beats. It turns it into a
  plan of speeds and times, and `player/src/studio.rs` loads the samples and hands the engine a score.
- Each sample is loaded once at each speed it's used at. There's a limit of 10 minutes of samples
  (106 MB), and they're let go when the page is left.
- Samples with beats saved in them follow the tempo without changing pitch. Others keep their own
  length, and go round on the next beat, or part of one, that they've finished by.
- Changes while it plays go over to the new score in 3 ms, from the same beat.
- The music and the studio take turns. The deck stops the studio when the music starts.
- **Overlaps** are settled on the screen, in `planOf`: a later clip in the list is on top, and the engine is only
  sent the parts that can be heard. Moving or dropping a clip puts it last. One whose file has gone hides nothing.
- **Looping a part** is the engine's (`Score::around`). At the end of the part, what's cut off fades over 3 ms while
  what's cut into comes up, and what begins right at the start isn't touched. Finishing ignores the part.
- **Colours** are kept by category and name in `localStorage` (`src/coloured.ts`), the same in every window.
- Codex's review of the timeline is in [docs/codex](codex/2026-12-29-timeline-review.md). Not right, or not changed:
  the sound thread is never the last to let go of a score (`lent` in `studio.rs`), a part that ends where the groove
  does fades for 3 ms as the whole one always has, and gaps under 1.5 ms can't be heard.
- Limits: 5 minutes, 8 tracks, 1,000 clips. A finished sample can be 2 minutes, like any other.
- Codex's review is in [docs/codex](codex/2026-12-28-studio-review.md). Not changed, on purpose: the
  space bar works the tune when the studio is empty, and the limiter and the swap between equalisers
  are as they were, as the faults are too small to hear.

## Ideas for later (none agreed)
- Studio: fades and effects on a track, recording from the pads, and a click to play along to.
- Visuals inside the main window, and recently played.
