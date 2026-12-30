# Research: modulation in Ableton Live and other music programs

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
1. Ableton Live, current version: every way to move a setting by itself. Cover the Max for Live devices (LFO, Shaper, Envelope Follower, Expression Control, Envelope MIDI and any newer ones), which editions include them, how mapping works click by click, Modulate versus Remote Control mapping, what happens to a knob that has been mapped, limits, and how third-party VST knobs are exposed with the Configure button on the plugin device. Also clip envelopes and rack macros, macro variations and randomise.
2. The same, shorter, for: Cubase (its Modulators), Reaper (parameter modulation and links), FL Studio (Fruity Peak Controller, Formula Controller, Patcher), Studio One, Logic (Modulator MIDI effect), Reason (rack and CV), Phase Plant and Snap Heap by Kilohearts, and any other host with a notably good way of doing it.
3. A comparison table: where modulators live, how a mapping is made, how amounts show on the knob, sources per knob, modulating modulators, tempo sync, works on third-party VSTs, polyphonic or not, good point, bad point.
4. Ways of mapping that need the fewest steps and are easiest to understand for a beginner, with reasons. Which picture on screen makes it obvious what is moving what?
5. Musical uses that people reach for most (wobble, sidechain pumping, slow filter movement, rhythmic gating, random humanising, auto-pan) and the modulator and settings each needs. Give starting values.
6. What users praise and complain about, with links.
7. A recommendation for a program with side by side device panels: how a modulator should be added, where it should sit, how it should be mapped and unmapped, and what the first version should leave out.
