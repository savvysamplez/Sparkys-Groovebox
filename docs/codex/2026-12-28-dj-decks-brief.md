# Research: what professional DJ decks and mixers offer today

Web research only. Do not write code. Write your findings to `REPORT.md` in this folder.

## Why
We make an offline Windows desktop music player (Tauri 2, React, a Rust audio engine). It already:
- finds tempo and beats, time-stretches, and mixes each song into the next automatically (beat-matched, or an echo-out for big tempo gaps)
- shows both songs' waveforms with zoom, a draggable fade, and two animated turntables (look only, no controls yet)
- has a 5 or 18 band equaliser on the whole output, a sampler with pads, and a small groove studio
We want to add hands-on decks and a mixer with professional features. It must run well on an ordinary
laptop (i5, 8 GB RAM, normal Windows sound, no ASIO, mouse and keyboard, often only one sound output).

## Find out (current products, as of late 2026)
1. The latest hardware: the current flagship and mid-range players, all-in-one systems, mixers and
   controllers from AlphaTheta/Pioneer DJ, Denon DJ, Rane, Numark, Native Instruments, Allen & Heath,
   Reloop and Hercules. Give model, year if you can confirm it, and what is new about it.
2. The latest DJ software: rekordbox, Serato, Traktor, VirtualDJ, djay, Engine DJ, Mixxx. What is new.
3. The features they share, and those only the best have. Cover at least: jog/scratch/nudge, pitch range and
   key lock, sync and quantize, hot cues, memory cues, loops and beat jump, slip mode, reverse/censor,
   channel EQ and isolator, filter, gain and level meters, crossfader curves, headphone cue, beat effects,
   stems, key detection and harmonic mixing, sampler pads, recording, song structure, MIDI controllers.

## Then judge, for our kind of app
A table: feature | what it does in plain words | who has it | how useful with only a mouse and keyboard |
how hard to build (easy / medium / hard, with the reason) | cost in CPU and memory on that laptop |
must have / nice / skip.
Be frank about: scratching with a mouse and Windows sound delay; headphone cue with only one sound output;
live stem separation (which models, their licences, their speed on a laptop processor, download size);
MIDI controllers on Windows from Rust; key detection methods and licences.
Finish with a suggested order of building in three stages, smallest useful set first, and a suggested
deck and mixer layout for a 1000x680 window and for a 1600x1000 one.

## Rules
- Prefer makers' own pages and manuals. Give a link for every factual claim about a product.
- Say "not confirmed" where you could not confirm something. Never guess a date, price or specification.
- Keep it small: about 25 searches or page reads at most. Use your own words, no copied text.
- Plain English. Keep REPORT.md under 1,800 words, not counting the links.
