# Research: how modulation works in Bitwig Studio

## How to work
- Use web search. Go to primary sources first: the makers own manuals, release notes, help pages, SDK documentation and header files. Then respected reviews, tutorials and user forums for what people like and dislike.
- Be thorough, but keep to this brief. Open and read the pages; do not rely on search snippets or memory.
- Give a link for every fact that matters. Say which version of the program it is about. If you could not confirm something, say so plainly instead of guessing.
- Do not copy artwork, code or long passages. Describe ideas in your own words.
- Write in plain British English for a reader who makes music but is not a programmer, except in sections marked technical.
- Write the result to REPORT.md in this folder and nothing else. Start with a one-page summary, then the details, then a list of open questions.

## What it is for
A desktop music program (Windows, Rust sound engine, web-technology screen) has tracks with racks of the user's own VST3 and CLAP plugins. Devices sit side by side as full-height panels with real knobs for the plugins' own settings. Racks can hold chains side by side, and racks inside racks. It has a tempo, bars and beats, and synths that are played live. It has no modulation yet. We want to design our own.

## Answer these
1. The whole idea: what a modulator is, where it lives (on any device, on a plugin, on a chain or container, on a track or project), and what it can reach from each of those places, including devices nested inside. What can not be reached?
2. The exact steps to modulate a knob of a third-party VST with an LFO, click by click, including anything needed to make the plugin'"'"'s settings show up. The same for CLAP plugins. What differs between VST2, VST3 and CLAP, including per-voice (polyphonic) modulation?
3. What it looks like while mapping and afterwards: the button that starts mapping, how amounts are set and shown on the knob (coloured ring, range, moving dot), how one source goes to many knobs, how many sources on one knob add up, bipolar and unipolar, how a mapping is changed, scaled, muted and removed, the list of mappings.
4. Every modulator that comes with the current version, grouped by what it does, with one line on each and its main controls. Mark the ones people use most.
5. Details of the key ones: LFO, Beat LFO, Classic LFO, Curves, Steps, ADSR and AHDSR, Audio Sidechain and envelope follower, Random, Macro, Macro-4, Expressions, Keytrack, Note Sidechain, XY, Vector, Math, Mix, Select, ParSeq-8, Segments. What are their timing choices (Hz, beats, one-shot, retrigger on a note, transport sync), shapes, phase, smoothing?
6. Modulating a modulator, and feedback.
7. How modulation, automation and the user turning the knob by hand work together. What happens to the knob on the plugin'"'"'s own window?
8. The remote control pages (knob pages) for plugins: how they are chosen, ordered, named and saved, and their link with modulation.
9. What users praise and complain about, with links, and what a newcomer finds confusing.
10. A recommendation: the smallest set of modulators and behaviours that would give most of the value, in order, with reasons.
