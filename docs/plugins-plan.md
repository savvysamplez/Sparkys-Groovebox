# Using your own VST3 and CLAP plugins: the plan

Asked for on 28 Dec 2026: "I also see no reason why we can't allow it have access to our VST and Clap
plugins", and to use a compressor "when watching some tv". The Groovebox **doesn't get a compressor of
its own**: "Kilohearts etc have good ones already available to us." It only runs the ones people have.
Research: `docs/codex/2026-12-28-plugins-report.md`. **All three stages are built (28 Dec
2026).** Only the to-do list at the end is left, and that needs a yes.

## What was checked
- Licences allow a free public download: the VST3 kit and CLAP are both MIT now (read in their own
  licence files, 28 Dec 2026). Their notices go in with the app. VST2, the old kind, can't be offered:
  Steinberg gives no new permission for it. JUCE is left out, as it's AGPL or paid.
- The owner's PC has 47 VST3 plugins and no CLAP ones. They include Kilohearts Compressor, Dynamics,
  Compactor and Limiter, and Valhalla Supermassive, so there's plenty to test with.
- `plughost` runs both kinds from Rust (MIT or Apache-2.0). It's only three months old, so it must
  prove itself first. If it doesn't, `vst3-host` and `clack-host` do one kind each.

## How it looks
- An **Effects** page: a short rack that the sound goes through from top to bottom, next to the plugins
  that were found. Those can be searched, filtered by type and maker, and sorted by type, maker or the
  day they were added, either way up. Each one in the rack has an on/off switch, a button to open its own window,
  and a handle to drag it up or down. The rack is remembered, and can be saved under a name.
- Only effects at first. Instruments such as Vital, Kontakt and Decent Sampler make their own sound
  from notes, which nothing here sends yet.

## Stage 1: does it work here? (a trial, not in the app)
- It passed. Kilohearts Compressor started in 0.13 s, was never late, and used 2.3% of one processor
  core and 54 MB. Supermassive used 2.65% and 21 MB. Their settings came back in a new process.
- When the plugins' process was killed on purpose, the sound carried on plain and they were back in 0.12 s.

## Stage 2: effects on the player's sound
- The rack goes after the equaliser and before the limiter, so songs, DJ decks, samples and grooves
  all go through it, and Grab and the visuals get the result.
- Plugins run in a process of their own, which is the same app started another way. If they crash, the
  plain sound carries on and they're opened again. One that does it twice in a minute is left out, or
  the effects are turned off if it isn't known which it was. Plugins that give no sound back for 4
  seconds have stuck, and are closed and opened again.
- They add about 17 ms, and more if a plugin needs to look ahead. If this PC can't keep up, they're
  given more time. With no plugins there's no delay at all, and no extra process.
- Each plugin is opened once to see what it is, which took under 10 seconds for 47, and that's kept
  in `plugins.json` beside the library. Only new or changed ones are opened after that.
- The code is in `src-tauri/player/src/rack.rs`, `src-tauri/engine/src/rack.rs` and `src/Effects.tsx`.
- 64-bit only, looked for in the usual folders, and only when the page is first opened.

## Stage 3: effects on the TV
- **The cable is built** (28 Dec 2026), inside the Groovebox: "Build it inside our groove box so it can
  be free." There's no driver, and nothing to install or pay for. It turns the app down to 1/16,384, which
  is silent, asks Windows for a copy of what it plays, and turns that up by as much. The code is in
  `src-tauri/player/src/cable.rs` and `src-tauri/engine/src/cable.rs`, and the switches are in Options.
- That sound already goes through the equaliser, volume and limiter, so the rack from stage 2
  changes it too.
- Measured on this laptop: about 101 ms later than usual. 70 ms of that is the last step to the
  speakers. Skipping the sound card's own effects there and keeping less sound ready would save about
  28 ms, but needs a second sound output. Only do it if lips look out of step. Plugins add their own delay.
- Not known until it's tried: which streaming apps won't let their sound be copied.

## On the studio's tracks
Built for tracks and groups on 30 December 2026, apart from the DJ's: see [the studio's plan](studio-mixer-plan.md).

## To-do list, only if they're wanted
- A rack for each DJ deck. Playing instruments from the studio.
