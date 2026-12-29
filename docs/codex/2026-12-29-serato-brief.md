# Research: Serato Sample

Research only. Do not write application code. Write your findings to `REPORT.md` in this folder.
Use web search, and prefer primary sources: https://serato.com/sample, its manual and release
notes. Say plainly when something could not be confirmed. Never fill a gap with a guess.

## Our app
A free public Windows music player and DJ app with a Rust sound engine holding 16-bit stereo at
44.1 kHz, which must run well on ordinary 8 GB laptops. Its sampler grabs the last 30 to 120
seconds of whatever played, and has a waveform with zoom, trim handles, a beat grid, speed change
that keeps the pitch (Signalsmith Stretch), fades, reverse, loop and eight pads.

We are planning, in stages: slicing to pads (at the playhead, even parts, drum hits), a second bank
of eight pads, pitch of up to two octaves, smoother and back-and-forth loops; then 12-bit and 8-bit
grit, a cyclic vintage stretch, tone, resonance, attack and release; then extreme stretching.

## What we want to know
- Every main feature of the current Serato Sample and its controls (name, range, what it does),
  especially how it finds chop points, fills pads, detects tempo and key, matches them, shifts
  pitch and time, edits one pad separately from the rest, and any separating of drums, vocals,
  bass and melody.
- How those work, as far as is published. For each, a way we could build our own, with libraries or
  models we could ship: check each licence, including a model's trained weights, for a free public
  app. Give download size and CPU and memory cost.
- Price and licence of the product, and anything patented or trademarked to stay clear of.
- What should change in our three stages: add, move or drop, with plain-English button labels.
  Our design and names must be our own.

## Keep it lean
This account has a limited allowance. Use at most about 15 web searches and page reads. Keep
`REPORT.md` under about 1,200 words, with links to sources.
