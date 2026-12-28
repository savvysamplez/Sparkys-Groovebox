# Hands-on DJ decks: the plan

Asked for on 28 Dec 2026: "Our mixer decks should have professional features available."
Research: `docs/codex/2026-12-28-dj-decks-report.md`. Earlier picture: `docs/codex/2026-12-28-dj-view.png`.
**Stage 1 was agreed and built on 28 Dec 2026. Stages 2 and 3 are a to-do list**, each to be built only if it's
found to be needed and the owner says so.

## How it fits
- A switch at the top: **Auto mix | DJ**. Auto mix stays as it is, and is what opens first. In DJ the
  queue stops choosing, and the turntables, the waveforms and a mixer between them become the controls.
- Going back to Auto mix carries on from the louder deck, with no gap.
- Built as `engine/src/booth.rs` (the sound), `player/src/dj/booth.rs` (loading, and handing over) and
  `src/Booth.tsx` (the screen). Both decks with key lock take about 0.5 ms for each 10 ms of sound.

## Stage 1: mix two songs by hand
- Two decks. Drag a song on to either. Play, Cue, and drag the waveform or the record to move or nudge.
- Tempo slider with a choice of range, key lock (speed changes, notes don't), and Sync.
- Mixer: gain, high/mid/low with a kill for each, channel faders, level meters, crossfader (smooth or sharp).
- Both waveforms one above the other, with the beats lining up.

## To-do list, stage 2: perform
- Eight hot cues a song, remembered. Loops, beat jump, and quantise (everything lands on the beat).
- Filter on each deck, and effects timed to the beat, starting with echo.
- Slip and censor. The sampler's pads playable next to the decks.
- Scratching by dragging the record. Try it early and measure the delay: keep it only if it feels right.

## To-do list, stage 3: the professional extras
- USB DJ controllers, with "press a button, then move the knob" to set them up.
- Headphone cue, when there's a second sound output (a USB one, for example).
- Recording the mix. Key detection, and showing which songs go together.
- Stems (vocals, drums, bass, the rest), prepared beforehand and not live. Try on this laptop first:
  speed, memory and download size aren't known, and the licence of the exact model must be checked.

## In the engine
- Today `Deck` plays a finished `Timeline`: the join is worked out ahead (`mix.rs`), so nothing about it
  can be changed by hand while it plays. DJ needs a second, live source beside it in `Deck::render`: two
  players that each read their song at any speed, with their own EQ and faders, then a crossfader. It
  goes through the same equaliser, limiter, Grabber and visuals.
- Both songs are already whole in memory, so cues, loops, reverse and scratching are only a matter of
  where to read from. Key lock needs a live stretcher on each deck (`signalsmith-stretch`, already used).
  It answers late, so scratching and nudging must go round it.
- Commands take effect at an exact frame, so Sync and quantise don't depend on how busy the window is.
- Look at first: how long a click takes to be heard. Measure before promising scratching.
- Key detection: write our own. The known libraries (libKeyFinder, Essentia) have GPL and AGPL licences.
