# Research (technical): how a host modulates the settings of VST3 and CLAP plugins

## How to work
- Use web search. Go to primary sources first: the makers own manuals, release notes, help pages, SDK documentation and header files. Then respected reviews, tutorials and user forums for what people like and dislike.
- Be thorough, but keep to this brief. Open and read the pages; do not rely on search snippets or memory.
- Give a link for every fact that matters. Say which version of the program it is about. If you could not confirm something, say so plainly instead of guessing.
- Do not copy artwork, code or long passages. Describe ideas in your own words.
- Write in plain British English for a reader who makes music but is not a programmer, except in sections marked technical.
- Write the result to REPORT.md in this folder and nothing else. Start with a one-page summary, then the details, then a list of open questions.

## What it is for
A desktop music program (Windows, Rust sound engine, web-technology screen) has tracks with racks of the user's own VST3 and CLAP plugins. Devices sit side by side as full-height panels with real knobs for the plugins' own settings. Racks can hold chains side by side, and racks inside racks. It has a tempo, bars and beats, and synths that are played live. It has no modulation yet. We want to design our own.

This one is for a programmer, so technical language is fine. The host uses the Rust crate plughost 0.7.1 (plugins run in a helper process; the audio thread sends blocks of 128 to 512 frames to it). Look up its public documentation on docs.rs and its repository if they exist, and say what it offers for sample-timed parameter changes, notes and events. If you can not find it, say so and describe what to look for.

## Answer these
1. VST3: how a host sends parameter changes during processing (IParameterChanges, IParamValueQueue, sample offsets, linear ramps between points), what the edit controller must be told (setParamNormalized) and from which thread, and what that does to the plugin'"'"'s own window. beginEdit, performEdit and endEdit coming the other way, and how to tell a user'"'"'s hand from an echo. Limits on how often values should change. Which parameters must not be modulated (flags: kCanAutomate, kIsReadOnly, kIsProgramChange, kIsBypass, kIsList, hidden).
2. CLAP: CLAP_EVENT_PARAM_VALUE versus CLAP_EVENT_PARAM_MOD, CLAP_PARAM_IS_MODULATABLE and the per-note, per-key and per-channel flags, gesture events, parameter cookies, and flushing while not processing.
3. The base value problem: with VST3 there is no separate modulation offset, so how do Bitwig, Reaper, Ableton and others keep the user'"'"'s own value, combine it with the modulation, save the project with the unmodulated value and put it back when modulation is removed or playback stops? What goes wrong with getState while a parameter is being modulated, and what do hosts do about it?
4. Rates and smoothing: control rate versus audio rate, typical block sizes for control signals, zipper noise, which plugins smooth by themselves.
5. Timing: keeping an LFO locked to song position with loops, seeking and tempo changes; free-running and note-triggered phases; doing it identically in live playback and in offline rendering; compensating for plugin latency.
6. An envelope follower or sidechain between tracks when plugins run in other processes: added delay and how to order the graph.
7. Undo, automation recording and plugin-reported edits while modulated.
8. Known bugs and quirks in common plugins and in hosts, with links to issues or forum threads.
9. A recommended design for this host: data model for sources, mappings and amounts; where to compute; what to send and when; what to save; how to test it with free plugins. Include short pseudocode of our own, and a list of risks in order of seriousness.
