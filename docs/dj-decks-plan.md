# Hands-on DJ decks: the plan

Asked for on 28 Dec 2026: "Our mixer decks should have professional features available."
Research: `docs/codex/2026-12-28-dj-decks-report.md`. Earlier picture: `docs/codex/2026-12-28-dj-view.png`.
**Stage 1 was agreed and built on 28 Dec 2026, and hot cues and loops on 30 Dec. The rest of stages 2 and 3 is a
to-do list**, each to be built only if it's
found to be needed and the owner says so.

## How it fits
- Two tabs above the queue: **Auto mix | DJ** (moved there from the top on 30 Dec 2026, when the owner asked). They're in the **Menu** too. The decks are what opens first (changed 30 Dec 2026, when the owner asked for the first
  page to look like a DJ workstation), unless Auto mix was on last. Auto mix shows the same decks and mixer, working themselves (30 Dec 2026, when the owner asked), and whatever is playing stays on its deck when DJ takes over. In DJ the
  queue stops choosing, and the turntables, the waveforms and a mixer between them become the controls.
- Auto mix's settings are all in Options, under **Auto mix** (30 Dec 2026, when the owner asked): the four that were under the
  queue, and ten more from `docs/codex/2026-12-30-automix-options-report.md`. As they come, everything works as it did before.
  Keys are only looked for while Shuffle and Matching keys are on, and singing only in the songs about to be mixed.
- Going back to Auto mix carries on from the louder deck, with no gap.
- Built as `engine/src/booth.rs` (the sound), `player/src/dj/booth.rs` (loading, and handing over) and
  `src/Booth.tsx` (the screen). Both decks with key lock take about 0.5 ms for each 10 ms of sound.

## Stage 1: mix two songs by hand
- Two decks. Drag a song on to either. Play, Cue, and drag the waveform or the record to move or nudge.
- Tempo slider with a choice of range, key lock (speed changes, notes don't), and Sync.
- Mixer: gain, high/mid/low with a kill for each, channel faders, level meters, crossfader (smooth or sharp).
- Both waveforms one above the other, with the beats lining up.
- Laid out again on 30 Dec 2026 like a DJ program: big records with a ring for how far through they are, tempo sliders
  down the side of each, lit Play buttons, large meters, and the time left at each end of the waves. The records and mixer
  fold away for the sampler, studio and other pages when nothing's playing. Picture, with made-up songs:
  `docs/2026-12-30-dj-first-page.png`.

## Options for the decks

Built 2026-12-30. What the user chose is kept in `view.set` (only what differs), and `src/settings.ts` has them all.
`rulesOf` picks out what the engine needs, which goes as `Press::Rules` and then `Act::Rules` (`Rules` in the engine's
`booth.rs`). The mixer that's sent is worked out by `sent` in `mixer.ts`, so what's on the screen stays as it was set.
Not built yet: a play button that waits for the next beat, leaving a loop at its end, nudging by turning the record,
cover pictures, and five for Auto mix. `docs/options-list.md` has every one.

## To-do list, stage 2: perform
- **Built 30 Dec 2026:** eight hot cues a song, remembered in the library (`cues` table). Pressed while the song is playing
  they're marked on the nearest beat, and while it's stopped exactly where it is. Pressing one that's set goes there. While
  the song is stopped it plays for as long as it's held. Right-click or Delete clears it.
- **Built 30 Dec 2026:** loops of a quarter of a beat to 32 beats, starting on the nearest beat, or any length with In and
  Out. The engine goes back a whole loop at a time, so it keeps time exactly, with a short fade so it doesn't click.
  Jumping out of a loop leaves it. Sync lets go while a loop is part of a beat, and lines up again afterwards.
- Beat jump, and a quantise switch (so that hot cues also jump on the beat).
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
