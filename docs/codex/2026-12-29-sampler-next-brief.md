# Research: where our sampler should go next

Research only. Do not write application code. Write your findings to `REPORT.md` in this folder.
Use web search, and prefer primary sources: the makers' pages and manuals, source code, papers.
Say plainly when something could not be confirmed. Never fill a gap with a guess.

## The three tools to study
1. **TAL-Sampler** (TAL Software).
2. **Amigo Sampler** (an Amiga-style sampler plugin; confirm who makes it).
3. **PaulXStretch** (extreme time stretching, built on the Paulstretch algorithm).

## Our app, and what it already has
A free Windows music player and DJ app that will be a public download. The sound engine is Rust,
the screen is React and TypeScript (Tauri). It must run well on ordinary 8 GB laptops with built-in
sound. Audio is held as 16-bit stereo at 44.1 kHz.

The sampler today:
- "Grab" takes the last 30 to 120 seconds of whatever just played, including a web browser.
- A waveform with zoom, two trim handles, and a beat grid the handles snap to.
- Volume, fade in and out (one setting for both), loop, reverse, and speed from 0.25x to 4x that
  keeps the pitch (using the Signalsmith Stretch library).
- Eight pads, played by mouse or keys 1 to 8, which can wait for the next beat.
- Saves WAV files with categories. A small multitrack "studio" page arranges the saved samples.
- It hosts the user's own VST3 and CLAP effects.

It has **no** pitch control, filters, envelopes, LFOs, slicing, MIDI input, multisample zones,
lo-fi/vintage emulation or extreme stretching.

## What we want to know

For each of the three tools:
- Every main feature, and the controls on screen for it (name, range, what it does).
- The algorithms behind the sound, in enough detail that we could write our own version: formulas,
  typical constants, and signal order. For example vintage converter and sample-rate emulation,
  Amiga playback (periods and note rates, 8-bit, the fixed and switchable output filters, stereo
  channel panning), interpolation choices, filter models, and the Paulstretch method (window,
  FFT size, phase randomising, overlap) with its spectral processing steps and their order.
- Licence and price. For any source code: the exact licence, and whether we could use it in a free,
  public, closed or permissively licensed app. Separate "the idea or algorithm is free to
  reimplement" from "this code can be copied". Note patents or trademarks worth avoiding.

Then recommend, for our app:
- A ranked feature list, split into three stages that each stand on their own. For each feature:
  what the user gets, the button or control to add (with a plain-English label and sensible range
  and default), rough difficulty, CPU and memory cost, and which of the three inspired it.
- Rust crates or small libraries that would help, with their licences, checked.
- A rough layout for the sampler page that stays simple for a beginner, with the deeper controls
  folded away. Our design must be our own: do not copy these products' looks, artwork or names.
- Risks and traps, such as clicks at loop points, aliasing when pitching, memory use when a sound
  is stretched many times longer, and anything that cannot run in real time.

## Keep it lean
This account has a limited allowance. Use at most about 40 web searches and page reads, and do not
re-read pages. Keep `REPORT.md` under about 3,500 words: tables and short points, with links to
sources.
