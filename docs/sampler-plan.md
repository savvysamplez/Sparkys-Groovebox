# Sampler plan

Agreed and built on 28 December 2026, in 0.4.0, which isn't released yet. Codex's review of the code:
`codex/2026-12-28-sampler-review.md`. Picture: `codex/2026-12-28-sampler.png`. Research:
`codex/2026-12-28-sampler-report.md`.

## What changed from the plan

- Two minutes are always kept, not one. **Options** has how much a grab takes: 30, 45, 60, 90 or
  120 seconds, with 60 to begin with. Samples can be up to 2 minutes.
- Memory: 21 MB for the two minutes, and up to 21 MB more for the grab being changed.
- Both waveforms, the player's and the sampler's, can be zoomed.
- While a sample is being listened to, what comes back from Windows isn't kept. Pads that are played
  while listening to Windows are.
- Finding the beats in a 2-minute sound took 5.5 seconds on the owner's laptop, in the background.
- From the review, fixed: a file ending `.saving` could be lost, slowing a long sample down could make
  one too long to open, and quick changes to pads, opening two at once, or Stop all just after a pad
  could end up the wrong way round. Left alone: a category that's a link to another folder is
  followed, as only the user could have made it, and three tiny timing slips in the sound.

## What it does

The tool that prompted this is Bird's **Rolling Sampler**. It always keeps the last stretch of
sound (45 seconds unless changed, 15 seconds to 10 minutes), and the user marks a part and drags it out as a WAV.

1. **Grab.** The Groovebox always keeps the last 60 seconds. Pressing Grab, just after hearing
   something good, freezes a copy and opens it in the sampler. There's no need to press record first.
2. **Trim.** Two handles on the waveform mark the part to keep. They can snap to the beat.
3. **Edit.** Volume, fade, loop, reverse and speed. Edits never change the original grab until it's saved.
4. **Play.** Eight pads, by mouse or keys 1 to 8, over the music.
5. **Save.** A WAV in a **My Samples** folder beside the app, with a random name offered and
   categories, the same as My Visuals.

## How it fits what we have

- `engine/src/heard.rs` is already a rolling store that never makes the sound thread wait. It holds
  2,048 frames for the visuals; the grab needs the same thing with 60 seconds.
- Our own music is taken in `deck.rs` before the volume, so turning down or muting doesn't matter.
- Other apps are taken in `listen.rs`, only while Listen to Windows is on. It must be the sound as
  it arrived, not the levelled copy the visuals get. Windows sends nothing in silence, so gaps have
  to be filled by the clock.
- Pads are mixed into the deck's output before the limiter, so loud ones can't distort the sound.
- Our songs' beats are known, so a pad can be started exactly on the next beat. For grabs from
  other apps the beat finder can run on the grab itself.
- Changing speed without changing pitch uses the stretcher the mixes already use.
- Loading, drawing, stretching and saving all stay off the sound thread.

## Small PCs

Sound is kept as 16-bit stereo at 44,100 Hz, which is 176 KB a second.

| | Memory |
| --- | --- |
| Last 2 minutes | 21 MB |
| Last 5 minutes, if ever offered | 53 MB |
| Eight pads of 10 seconds | 14 MB |

Samples are limited to 2 minutes. No ASIO and nothing to install. Measured on the owner's laptop
(8 GB, built-in sound): Windows asks for sound every 10 ms and plays it 28 to 30 ms later. With the
click itself that's roughly 35 to 45 ms: fine for dropping a sample in, not for fast finger
drumming. Starting on the beat hides it.

## Limits to be plain about

- Listen to Windows hears everything that plays, including Windows' own pings.
- Windows lets protected sound be blocked from capture, so some sites may give silence. It has to be
  tried with each site. We won't try to get round it.
- Most streaming services forbid recording in their terms (Spotify's name it). The user's own files,
  their own recordings and royalty-free sounds are safe to use.
- While Windows is being listened to, our pads would be heard and grabbed too. Windows 11 can leave
  one app out of what it hands over; that needs trying.
- Playing our own music turns Listen to Windows off today. Playing a pad must not.

## Order of work

1. Grab, trim, play back and save, for our own music and for Listen to Windows.
2. The eight pads, with keys, stop, loop and volume, over the music.
3. Snap to beat, start on the beat, fade, reverse and speed.

Later, if wanted: more banks of pads, cutting a grab into slices, choosing one app to listen to,
recording a whole performance.

## The three stages (listed 29 December 2026)

Research, all in `codex/`: `2026-12-29-sampler-next-report.md` (TAL-Sampler, Amigo, PaulXStretch),
`2026-12-29-akai-report.md` (S950) and `2026-12-29-serato-report.md` (Serato Sample).
Our own names and look, and our own code: PaulXStretch is GPL, so only its method is used.

**Stage 1: chopping.** Built on 29 December 2026, and waiting for the owner to test it. Codex's review:
`codex/2026-12-29-chopping-review.md`, and a second look at the fixes, `-chopping-review-2.md`. All
fixed but one thing, left as it is: a long **Blend** fades into the sound just before the piece (with Match
tempo on, into the piece's own start turned round), as samplers do, so that the length stays exact.

- 16 pads, in two banks of eight.
- **Fill pads:** chop by itself at the drum hits, or into even parts. **Cut here** cuts by hand,
  and **Undo cuts** takes it back.
- Each pad has its own pitch (up to two octaves either way, higher is also faster), volume,
  reverse, and fade in and fade out.
- **Keep** protects a pad when Fill pads is pressed again.
- A pad either stops when it's let go, or plays to the end of its chop.
- **One at a time:** a pad cuts off the one before, as chopped breaks need.
- **Match tempo:** fits a sample to the speed of the song that's playing.
- Smoother loops: a short blend at the join, forwards or back and forth.

**The look of it** (29 December 2026). The owner sees the sampler as its own thing, so it gets the
whole window. Five pictures by Codex: `codex/2026-12-29-sampler-layout-1-pads-first.png` to
`-5-own-idea.png`, with `codex/2026-12-29-sampler-layouts-report.md`. The owner chose **Sound first** to start
with. Built with Stage 1:

- Four ready-made layouts in the Layouts menu: Sound first, Hardware, Pads first and Three columns.
- Knobs or sliders in any of them, and each remembers which.
- Colours: multi, blue, red, orange, green and purple.

Later, and it needs a yes: switching the panels around by hand.

All 16 pads show at once, with an A/B button for which bank the keys 1 to 8 play. A **Keyboard** switch under
the pads (asked for on 29 December 2026) lets the letters play all 16: Q to I for bank A and A to K for bank B. It
starts off, is remembered, and only works while the sampler is showing. Each pad shows its letter.

Stages 2 and 3 go in a panel called **Change the sound**, for this pad or the whole sample, with tabs for
Grit, Tone, Stretch and Plugins. Two layouts drawn again with it, and a close-up of the tabs:
`codex/2026-12-29-sampler-layout-2-hardware.png`, `-2-sound-first.png` and `-2-change-the-sound.png`. Using the
user's own plugins on one sample is a new idea, and has to be tried before it's promised: the rack is made
for live sound, and everything that plays goes through it together.

**Stage 2: old-school sound.** 12-bit and 8-bit grit with a sample rate control, the jungle time
stretch (amount and cycle length), tone, resonance, attack, release and match key.

**Stage 3: extreme stretch.** Up to 128 times longer, worked out in the background and saved as a
new sample, with a preview, a cancel button and a limit on length.

Not now: splitting drums and vocals apart (too heavy for an 8 GB laptop as far as is known), MIDI
keyboards and wobble effects.

## Where it's got to (29 December 2026)

Stage 1 and its four layouts are written, the automatic tests pass, and the test copy is built. **Nobody has seen
the new screen running yet**, and nothing since 0.4.0 is committed or pushed. The owner is testing it.

What they were asked to try: Fill pads on something with drums, the even parts, Cut here and Undo cuts, both
banks with keys 1 to 8, each pad's settings, Match tempo and One at a time with a song playing, and all four
layouts with knobs, sliders and colours. What to look for: anything squashed, overlapping or cut off (most of
all in a small window), cuts that land late, clicks, and pads that won't stop.

Added since: samples, pads and what's being cut can be dragged to the studio in the same window or another.
Files are never converted for it. A clip has a `cut` (`Cut` in `engine.ts`): which part of the file, and its reverse, speed,
fade and volume. A pad's pitch, fades and back-and-forth repeat don't go along, and the user is told. Only a grab
that hasn't been saved, or a change that can't be made from the file, asks to be saved first, which makes a WAV.

Next, in this order, and each needs a yes first:

1. Fix what the owner finds.
2. The **Change the sound** panel, with Stage 2 in it.
3. Extreme stretch (Stage 3), and the user's own plugins on one sample if a test shows it can work.
4. Moving the panels by hand.

## Testing for now

The owner does the testing until their weekly usage resets. Build a test copy that doesn't share
the installed one's settings, and makes no installer:

`pnpm tauri build --no-bundle --config '{"identifier":"com.savvysamplez.groovebox.test"}'`

It's `src-tauri/target/release/sparkys-groovebox.exe`, and has to be closed before building again.
