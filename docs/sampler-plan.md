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
