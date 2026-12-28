# A modular layout for the music player

Keep Standard as the default, with Modular available from the existing window menu. In Modular, keep Pause, Mix now, Skip and Volume within reach on a fixed bar. Put **Standard layout** on that bar in both listening and Arrange mode. One click restores the familiar view and playback continues.

## Three directions

### 1. Snapping grid · Medium build

In Arrange, choose **Add module**, then click a highlighted space. Grab a panel by its header to move it, or drag its corner to resize it in grid steps. A preview shows its exact footprint. Use the header menu to **Remove** it or **Pop out** into a separate window. Closing that window returns the panel to the grid.

The waveform and Songs can stay wide with Queue beside them. Narrow gaps can be unusable, and a big panel can run out of room. Give panels minimum sizes, keep their neighbours still, and offer a new row when no slot fits. [Snapping grid screenshot](2026-12-28-modular-layout-1.png)

### 2. Dock and split · Big build

Choose **Add module** and click an edge of an existing pane to split it. Move a panel by dragging its header to a highlighted edge. Drag the shared divider to resize both neighbours. **Remove** gives the space back to the neighbouring pane. **Pop out** opens a separate window and closes the gap. **Return to main window** restores the previous split where it fits.

The layout fills the window and lets Songs take most of the space. One split or resize can squeeze several panels, and deep splits are hard to undo by hand. Limit nesting and show the resulting panel boundaries before a drop. [Dock and split screenshot](2026-12-28-modular-layout-2.png)

### 3. Full-width rack · Small build

**Add module** puts a strip at the bottom. Drag its left grip to an insertion line between strips. Pick **Compact** or **Tall** in its header to resize it. **Remove** closes the gap. **Pop out** opens a separate window. Closing it puts the strip back in order.

The order is easy to read and a move never changes a neighbour’s size. Full-width controls waste space, and Songs and Queue can end up a scroll apart. It suits a listening view with a few strips. [Full-width rack screenshot](2026-12-28-modular-layout-3.png)

## Pick the snapping grid

It keeps the table and transition waveform big while squeezing short controls into useful side space. A visible drop footprint and fixed neighbours make each edit easy to predict. The same grid can support a quiet listening layout and a library-heavy one.

## First modules

- **Decks** keeps the joined waveform, track titles and tempos together. Split out **Mix countdown** as a small panel.
- Split Library into **Folders** (including Add folder) and **Lists**. Keep **Songs** as the searchable, sortable table with status and tempo. Keep **Queue** with drag reordering. Queue dragging still works when the layout is locked.
- Split Play options into **Playback rules** (shuffle, don’t replay, repeat) and **Speed limit**. Keep the five-band **Equaliser** and Flat button, **Beat analysis** progress, and **Visuals** as a panel or pop-out.
- Add two modules. **Now and next** gives titles and tempos in a compact space without the waveform. **Recently played** helps find the track that just finished.

Leave out free-floating overlays inside the main window, third-party widgets, duplicate panels and manual DJ controls.

## Starter layouts

- **Everyday mix** for someone trying Modular. Decks above Songs, Queue beside it.
- **Library work** for someone sorting a large collection. Wide Songs, with Folders, Lists and Beat analysis close by.
- **Just listening** for someone who wants a quiet window. Now and next, Mix countdown and a short Queue.
- **TV visuals** for someone listening across the room. Visuals pop out to the TV, with Decks and Queue on the computer. With one screen, Visuals opens inside the main window.

## Save and recover

Start with a preset or a saved layout. **Save as** makes a named copy and **Rename** changes its name. Arrange opens a draft. **Done** saves and locks it, **Cancel** discards the edits, and **Undo** reverses one layout action at a time, including a reset. **Reset layout** reloads the starting preset into the draft. A panel menu offers keyboard-accessible move and size actions alongside dragging.

At 1000 × 680, put panels that need width on their own rows and stack side panels below. Scroll vertically with the transport bar pinned. Restore the wider arrangement when the window grows. If a screen disconnects, bring its panels back into the main layout and show a brief notice. Remember their saved screen positions and offer **Restore pop-outs** when the screen returns.

## Lessons from other apps

- **OBS Studio.** A user said the lock reliably prevented undocking, but users reported sizes changing after restart or a dock squeezing neighbours. Save sizes as well as positions. [OBS forum](https://obsproject.com/forum/threads/docks-resize-doesnt-lock-on-lock-ui.134790/)
- **foobar2000.** Users share distinct setups for browsing and listening, while newcomers ask how to begin editing splitters. Offer presets and a visible Add module button. [Layout examples](https://www.reddit.com/r/foobar2000/comments/1hbpz6u) · [Setup discussion](https://www.reddit.com/r/foobar2000/comments/1p7ijx1)
- **Blender.** Docking testers praised fast rearrangement and opening new windows, while others struggled to predict the resulting split. Preview the full footprint. [Blender developer forum](https://devtalk.blender.org/t/more-evaluation-required-for-screen-area-docking/33458) · [Tester feedback](https://devtalk.blender.org/t/testers-wanted-for-area-docking/26925)
