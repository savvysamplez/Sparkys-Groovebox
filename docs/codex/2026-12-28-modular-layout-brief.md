# Ideas wanted: a modular layout for a desktop music player

Design ideas only, no code. Keep the job small: at most 4 web searches. Finish in one go.

## The player
A Windows desktop app (web page in a native window, React). Used by ordinary people at home, and by
one keen user who wants to customise it. It plays a library of about 2,000 songs and beat matches each
one into the next by itself. Dark, calm look: near-black panels, thin lines, blue for the song that's
playing, orange for the next one. Smallest window 1000 x 680. It can already open extra windows, so
things can be on a second screen or a TV.

## The parts today, in a fixed layout
- Top bar: name, Pause, Mix now, Skip, volume, buttons for visuals.
- Decks: the wave of the playing song crossing into the next one, titles, tempo, countdown to the mix.
- Library: all songs, the user's lists, add folder.
- Equaliser: 5 bands and a Flat button.
- Songs: a big table with search, sort, status, tempo.
- Queue: drag to reorder.
- Play options: shuffle, don't replay, repeat, speed limit.
- Progress of finding beats.
- Visuals: Milkdrop style, in their own window now. Could also be a panel.

## What's wanted
An optional "Modular" layout for advanced users. The standard layout stays the default and must not get
more complicated. No bloat. It must be very hard to get into a mess, and one click to get out of it.

## Please write REPORT.md (under 900 words, plain English)
1. Three clearly different directions for how modular could work (for example snapping grid, docking and
   splitting, a hardware rack, or something better). For each: how a user adds, moves, resizes, removes
   and pops out a module, what's good, what goes wrong, and how hard it is to build (small, medium, big).
2. Which one you'd pick for this app and why.
3. Which modules to have first, including splitting today's parts smaller, and up to 6 new modules that
   earn their place. Say which ideas to leave out.
4. Ready-made layouts to start from, up to 5, each with who it's for.
5. How saving, naming, locking, resetting and undoing layouts should work, and what happens on a small
   window or when a second screen is unplugged.
6. Lessons from up to 4 existing apps with movable panels: what people like and what they complain about,
   with links.

Also make one picture for each of the three directions with your built-in image tool: 16:9, a flat, realistic
screenshot of the player's main window in that layout, in "arrange" mode so the way of moving things is
visible, with made-up song names and no brand name. Save them here as direction-1.png, direction-2.png
and direction-3.png.
