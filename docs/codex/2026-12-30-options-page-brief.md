# Research: how modern programs lay out very long settings

We're redesigning the options page of a Windows desktop music program (a web page inside a desktop window). It's a music
library, an automatic mixer, two DJ decks, a sampler, a small DAW-like studio, an effects/plugin host, visuals, themes and keyboard
shortcuts. It has about 40 settings now, all on one long page, and could have several hundred later.

The owner's idea: tabs along the top, one for each part of the program (Groovebox, DJ, Sampler, Studio and so on), a system inside each
tab so that nobody faces a long page, and a search box at the top.

Do a SMALL job: at most 12 web searches and about 15 pages. Prefer official manuals, official design guidance and usability research.

Find out:
1. How these lay out their settings, and how they cope with hundreds: Ableton Live, Bitwig Studio, REAPER, Cubase or FL Studio;
   rekordbox, Serato DJ Pro, Traktor Pro, VirtualDJ; and VS Code, Windows 11 Settings, one JetBrains IDE or Blender.
   For each: tabs, side list, tree or pages; whether it has search and how that shows results; how changed settings and resets work.
   Say what users complain about, if there's good evidence.
2. What design guidance and usability research say about: tabs along the top against a list down the side, and how many tabs fit;
   two levels of sections; collapsing groups; basic and advanced; search inside settings; showing what was changed; deep links from
   the rest of the program to a setting; keyboard and screen reader use.
3. How good settings searches work: other words people use for things (synonyms), small spelling slips, showing where a result lives,
   highlighting it, changing it straight from the results, and what to show when nothing is found.

Then recommend ONE layout for us, for a window from 1000x600 up to a 4K TV:
- the tabs, by name and in order, and the sections inside each
- how someone moves around inside a tab without a long scroll
- how search behaves, step by step
- how changed settings, resets and advanced settings work
- which of the owner's ideas to keep as they are, and anything you'd change and why
- what to build first, and what can wait until there are more settings

Write REPORT.md in this folder, in plain UK English, under 1,500 words, with a link beside each claim that comes from a source.
Say plainly what you couldn't confirm. Don't write any code or make any other files.
