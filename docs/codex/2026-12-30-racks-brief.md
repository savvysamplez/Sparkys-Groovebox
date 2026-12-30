# Research: device racks and chains in music programs

Write `report.md` in this folder. Research only: no code, no other files. Use web search, and prefer the makers' own
manuals. Keep it small: about 12 to 15 pages read in all, and a report of at most 1,500 words. Give a link for each fact
that matters. Say plainly what you couldn't confirm. Describe how things work in your own words; don't copy text or artwork.

## What it's for
A Windows desktop music program with an audio timeline. It has tracks, nested groups, a mixer with two send buses, and a
simple list of VST3/CLAP effects on each track (reorder, on/off, open the plugin's window, saved with the project). Each
track's plugins run in a separate process. It has no MIDI, note clips or instruments yet. The next step is **racks**, so
people can chain things together and add synths. Users are hobbyists who like things simple and visual.

## Questions
1. **How racks work in each:** Ableton Live (Audio Effect, Instrument and Drum Racks), Bitwig Studio (device chains, FX
   Layer, Instrument Layer, Selector, nested devices), Cubase (Rack Instruments, Track Instruments, insert strip, FX Chain
   presets), and briefly Reaper (FX containers, parallel FX) and Reason or FL Studio Patcher if one adds a useful idea.
   For each: what can be in one, series or parallel, splits by key, velocity or frequency, nesting, and where it shows.
2. **Macros:** how many knobs, how one is linked to a plugin's setting, ranges, and saved variations or snapshots.
3. **The screen:** where the rack is, which way the sound flows, how chains are shown, folded, added, dragged between
   tracks, and grouped. What do people praise, and what do they find confusing?
4. **Synths:** the least a program needs before a plugin synth on a track is useful: a computer-keyboard piano, MIDI
   keyboard input, note clips and a piano roll, recording, freezing. In what order would you add them? What does an
   instrument need from the host that an effect doesn't?
5. **Saving and sharing:** rack presets, and what happens when a plugin is missing.
6. **Traps:** delay compensation in parallel chains, loudness when chains are added together, too many processes or plugin
   windows, automating macros, and undo.

## End with
- A table: feature against program.
- A recommended first version, then stages 2 and 3, each small enough to try alone, with reasons.
- The five decisions the program's owner should make, each with your recommendation.
