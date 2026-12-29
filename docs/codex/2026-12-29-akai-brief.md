# Research: the Akai samplers of early jungle and drum and bass

Research only. Do not write application code. Write your findings to `REPORT.md` in this folder.
Use web search, and prefer primary sources: service and operator manuals, measurements, source code
of open emulations. Say plainly when something could not be confirmed. Never fill a gap with a guess.

## The question
Someone remembers "a small Akai sampler used in jungle production" but not its name. We believe it
is most likely the **S950**. Check that, and briefly say how the S900, S1000, S01 and S20 compare,
so the right one can be picked.

## What we want to know, mainly about the S950
- What made its sound: bit depth, variable sample rate and bandwidth, how pitch was changed (clock
  rate against interpolation), converters, anti-alias and output filters (type, slope, range), and
  noise. Give numbers and formulas where known.
- Its time stretch, and the S1000's: how the cyclic method cuts and repeats the sound, the settings
  a user had (cycle length, stretch percentage, modes, crossfade), and why it sounds metallic. Give
  enough detail that we could write our own version.
- How jungle producers used it: chopping breakbeats, pitching up, stretching vocals.
- Which buttons and controls a modern sampler would need to give that sound.

## Our app
A free public Windows app with a Rust sound engine holding 16-bit stereo at 44.1 kHz. It has a
sampler with a waveform, trim handles, a beat grid, speed change that keeps the pitch, and eight
pads. It has no pitch control, filters, slicing or lo-fi emulation. We will write our own code and
design, so note any licence, patent or trademark matters for anything you suggest we use.

## Keep it lean
This account has a limited allowance. Use at most about 12 web searches and page reads. Keep
`REPORT.md` under about 900 words, with links to sources.
