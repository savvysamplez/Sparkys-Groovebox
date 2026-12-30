# The studio as a DAW: groups, mixer, A and B, master

The owner's order (30 December 2026): groups inside groups first, then an A and a B bus, a master channel, and
panels that dock. "The mixer screen must be able to pop out. Modular everything thats going into the DAW." Mixer
strips are "the same colour as the tracks or the group the tracks go into". Codex's research is in
[groups](codex/2026-12-30-daw-groups-report.md) and [panels](codex/2026-12-30-daw-panels-report.md).

## Built: groups (30 December 2026)
- `src/nest.ts` has the rules, with no screen in it. Tracks stay in one list, each saying how `deep` it is. One with
  deeper ones straight under it is a group, and it can have samples of its own.
- The folder button makes a track a group with the one below in it, or takes a group apart. Ctrl+G groups what's
  picked, and Ctrl+Shift+G takes it apart. Tracks drag into, out of and between groups, and on to another to group the two.
- A group's volume and mute reach everything in it. There can be as many tracks as anyone likes:
  "dont limit us at 32". Sums for 100 tracks took 19% of one core here, with no plugins.
- Each track can have its own height (`tall`), which undo leaves alone. `topsOf` and `rowAt` say where each one is.
- `colouredBy` says whose colour a track shows. The mixer must use it too.

## Built: the mixer (30 December 2026)
Drawing the owner said yes to: [2026-12-30-studio-mixer.png](2026-12-30-studio-mixer.png).
- **Engine** (`console.rs`): a stereo sum for each track and group, which feeds the group it's in, then the master. A and B
  are fed after the faders (or before, in Options), and go straight to the master. They can't feed themselves.
- **Rules** (`src/desk.ts`): what each strip does, solo, pan, and `mixOf`, which makes what's sent to the engine. Everything
  that's done to the mixer is an `Op`, whichever window it's done in.
- **Panels** (`src/MixerPanels.tsx`): the mixer, the transport and the master.
- **Docking** (`src/Docks.tsx`): top, bottom or a side, by dragging the dots or clicking them, or a window of its own.
  A panel in another window sends its `Op`s to the studio, which does them and sends back how everything is. Closing the
  window puts the panel back in the studio. Closing the studio closes them too, and they come back with it.
- **A Reverb and B Delay**: click the effect's name to change it. The master has a clip light, Mono and Dim, and the last
  two are only for listening.
- A new panel needs a line in `AREAS` (`layouts.ts`, `main.rs`, `capabilities/areas.json`), `PANEL_SETS` and `WINDOWS`.

## Built: a tidier transport (30 December 2026)
The owner: it "takes up a lot of room and looks clumsy", "we should be able to drag it on top of the mixer", and no
"Space" under Play. On a side it's now a strip 60 pixels wide. `stTransportAt` can also be `mixer`: it's drawn in the mixer's
top row (`riding` in `Panel`), and goes where the mixer would be while that's away or in another window.

## What's on each track: 1 built, 2 built for tracks and groups, 3 still to do
The owner: "Our tracks have no options. no record/mute/solo, nowhere to add our FX." Drawing:
[2026-12-30-studio-tracks.png](2026-12-30-studio-tracks.png). Icons: [sheet](icons/2026-12-30-studio-tracks.png).
The owner said yes to the four icons and to step 1 on 30 December 2026.
1. **Built: mute, solo and a meter on every track**, and pan from 100 pixels tall (`ROOMY`). They're the mixer's own parts, and
   do the same `Op`s. The record button goes in with step 3.
2. **Built for tracks and groups (30 December 2026); A, B and the master need a yes.** The user's own VST3 and CLAP plugins, in a panel that docks, pops out
   and follows the picked track. It reuses `rack.rs`, but needs a chain for each, everything else held back to stay in time
   with the slowest, and Finish going through the plugins too. Each chain is its own process. No compressor of ours.
   **The trial passed** (30 December 2026, two Kilohearts or Valhalla effects on each track, at real speed, no windows open
   and no visuals running):

   | Tracks | Effects | Memory of their own | Free memory used | One core | Late blocks |
   |---|---|---|---|---|---|
   | 1 | 2 | 65 MB | 24 MB | 3% | 0 |
   | 8 | 16 | 528 MB | 219 MB | 38% | 0 |
   | 16 | 32 | 1,057 MB | 441 MB | 44% | 0 |
   | 32 | 64 | 2,116 MB | 898 MB | 110% | 0 |

   So a process for each track with effects is fine, and one that crashes only takes its own track's effects with it. The
   slowest answer was 2.3 ms, with 11.6 allowed. Handing the sound over took under 2 ms of every 10. All of it comes out 17 ms
   later, plus what the plugins look ahead (128 frames at most here). Finishing works offline: 20 seconds through 16 effects
   in a row took 1.6 seconds.

   **How it's built:** `inserts.ts` (what's saved with the groove, and undone), `TrackEffects.tsx` (the button and
   the names), `RackPanel.tsx` (the panel, whose area is `inserts`; see racks-plan.md) and `Rack.tsx` (the DJ's list, and the finder). In the engine,
   `wires.rs` carries the sound and holds the other tracks back, and `player/src/inserts.rs` looks after the plugins. The studio
   sends the whole list whenever it changes (`setInserts`), and hears back what a plugin's own window changed (`insert-set`).
   Finishing a song opens its own copies of the plugins, and leaves out those on tracks that can't be heard.
3. **Recording:** Record on the transport puts a new sample on each track that's ready. The owner, 30 December 2026: it
   records from **a microphone** or **what you hear**. Instruments come later, with MIDI. It needs the count-in, and lining
   up, as the sound goes through the TV and comes out late. What you hear would have the groove itself in it while that
   plays, so whether to leave it out has to be settled.

## Still to do
- The other panels here (My samples, undo history) could dock the same way. No compressor.
