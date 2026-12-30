# Racks and synths in the studio: the plan

**Stage 1 and the first half of stage 2 were built on 30 December 2026. The owner has tested the synth. The new look, built the
same day, and the racks are still to be tested. Drawn notes, recording and stage 3 need a yes.** Asked for on 30 December 2026: "We now need Racks. Ableton Bitwig cubase etc all
have racks so we can chain things together and add Synths etc." Drawing: [2026-12-30-racks.png](2026-12-30-racks.png).
Codex's research: [report](codex/2026-12-30-racks-report.md). It read the makers' manuals, and says what it couldn't confirm.

## What's known already
- `plughost` 0.7.1, which we use, has calls for sending notes to an instrument, and for reading and setting a plugin's own
  knobs. The owner's synths were tried with it on 30 December 2026: see stage 2.
- Its chains only go one after another. Chains side by side need our own splitting and adding up, inside the track's process.
- The owner's PC has Vital, Kontakt 8, Decent Sampler, sfizz and some Korg plugins.

## Stage 1: the rack (built)
The owner's words: "Im happy with the basic rack images but make sure theyre collapsable too so plug in can be open then
collapse and the name goes down the side", and "we may need for example a synth with 2 effects attached and outside of that
we could have other effects etc so we should be able to have Racks within Racks".
- The Effects panel is now the Rack: left to right along the top or bottom, and a list down a side. It docks and pops out.
- **Racks in the rack:** a box with a name for effects that go together, with others before and after it. Any chain can have
  more racks in it, as far in as you like.
- **Side by side:** a rack with several chains. They each get the same sound and are added together, each with a name,
  volume, mute and solo. Quicker chains are held back to match the slowest. New ones start at 50%, as two at 100% come
  out about 6 dB louder.
- **Folding:** any plugin or rack folds to a strip with its name down the side. It isn't something to undo.
- Dragging by the name along the rack, in and out of chains, and on to another track in the studio or the mixer. Its dots, or
  a right-click, have the same in a menu, which is how it's done from a window of its own.
- **Saved racks…** keeps a whole rack in `My Racks`, and one thing in it can be saved from its menu. On a track that has
  something already, a saved one comes in as a rack by its name. A missing plugin keeps its place and settings.
- Not yet: splitting by pitch, or free wiring.

**The look**, asked for with pictures of Bitwig and Ableton, and drawn first: [2026-12-30-racks-look.png](2026-12-30-racks-look.png).
- Each plugin is a panel the full height of the rack: a bar down the left with its light, its name reading upwards and an
  arrow to fold it, and its own knobs beside that. Each kind has its own colour, and in a chain they have the chain's.
- **The knobs are the plugin's own** (`knobs.ts`, `PluginKnobs.tsx`). They follow its window, undo and its presets. The wheel
  turns them and a double-click puts them back. `insert_knobs`, `watch_knobs` and `turn_knob` in the app do it, straight in the
  process that the plugin is in, and `insert-knobs` says when one has turned.
- A plugin only gives a list, which is 5 for one and 902 for Vital. `pagesOf` leaves out those that are only for MIDI, puts the
  ones that go together on a page, and gives a big synth a Main page. The picture of the note's shape is drawn from its attack,
  decay, sustain and release. Other makers' own graphs can't be had.
- **My knobs:** a page of the user's own pick, from "Choose its knobs…" or a right-click on one. The last one that was turned
  in the plugin's own window can be added too.
- A **+** after each one adds something right there. A rack side by side shows its chains, and what's in the one that's picked.
- A rack has a light too: off, only the plain sound goes through it, and what was off inside it stays so.
- `knobs`, `page`, `shows` and `off` in `inserts.ts` are what's kept of all that.

**How it's built:** a track's `effects` in `inserts.ts` is a list of plugins and boxes, and boxes have chains with lists of
their own. The engine lays each unbroken row of plugins out as a node (`wires.rs`), and each has a process of its own. It's
known by the track's id, or the key of the chain it starts or of the box it comes after, so all of those are different.
**What it costs:** each of those rows is a process, and adds its own short delay. The rest of the song waits for it, so
that's only felt when playing live. Stage 2 should measure it, and could join up a rack that has one chain at full volume.

## Stage 2: a synth on a track
**Built:** a synth in the rack, played with the computer's keys. The owner's words: "we should be able to play the notes from
the keyboard on the laptop for now. This can be activated from a little keyboard icon on the top of our DAW", and "i want to be
able to have all 4 rows of the keyboard to use with the ability to move up or down ocatves activated by the + and - keys".
- **+ Synth** in the rack, or in any chain, puts it before the effects. What's on the track goes beside it, so samples still
  play. A second one goes side by side with the first, and they both play.
- **The keyboard button** over the tracks switches the keys on, for the track that the rack shows. They're two pianos: Z to /
  with the row above, and Q to ] with the numbers. It's always off when the studio opens, and it works in the windows of the
  studio's panels as well. They play while a plugin's own
  window is in front too (`src-tauri/src/fingers.rs`), unless there's a box being typed in or Ctrl, Alt or the Windows key is
  down. Windows gives that window the keys, so the app looks at just these keys itself, and only then.
- A synth with its window open is never left to rest, so its own keys can be played with the mouse. After five minutes with
  nobody at the PC it rests anyway (`see_windows` in the player's `inserts.rs`).
- A synth isn't given any sound (`Layout::None`), as most won't open otherwise. It's always first in its row (`synthsFirst`).

**The trial:** nine were tried (Vital, KORG M1, Kontakt 8, Decent Sampler, sfizz and sfizz-multi, Aeolus, Ample Bass P Lite,
Ample Guitar M Lite). They all open in 0.1 to 1.9 seconds, use 2 to 9% of a core, stop when they're let go of, and keep their
settings. Kontakt, Decent Sampler and Aeolus are silent until something is loaded in them.

**How late it is**, in the synth's own process, before Windows adds its 22 ms or so: 12 to 14 ms with pieces of 160 frames
and 3 behind (`QUICK` in the player's `rack.rs`), next to 14 to 17 with an effect's 256 and 2. 256 and 1, or 128 and 3, drop
sound, as Windows asks for 441 frames at once. The track that's played doesn't wait for slow effects on others (`hurry` in
`wires.rs`).

**Taking the speakers over** ("Faster sound") was tried on 30 December 2026 and taken out again, as the owner was happy with
the normal sound. On the laptop's own speakers it was no quicker: 68 to 116 ms of sound was waiting that way, and 37 ms the
usual way.

**Not yet:** a MIDI keyboard (the owner hasn't one), notes drawn on the track (a drawing of the screen first), and recording
what's played.

## Modulation (a wave and a big knob built, to be tested)
Asked for on 30 December 2026: "I would like you to see how Bitwig uses Modulation." See [modulation-plan.md](modulation-plan.md).

## Stage 3: the big knobs
- Four named knobs on each rack, each turning as many plugin knobs as you like, each with its own lowest and highest.
- Wheel and double-click work as on every other knob.

## Later
- Opening MIDI and MusicXML files, then PDFs made by music programs, then clean scans, with no AI.
- Turning a synth track into plain sound to save the processor.
