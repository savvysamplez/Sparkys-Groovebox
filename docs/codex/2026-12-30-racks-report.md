# Device racks for a Windows audio timeline

Start with a collapsible audio rack in the existing device list. Add parallel mixing next, then a playable instrument track that can record and edit notes.

## How the programs work

**Ableton Live.** In the selected track’s Device View, signal travels left to right. An Audio Effect Rack holds audio effects. An Instrument Rack accepts note effects, then an instrument, then audio effects in each chain. Devices within a chain run in series, while chains run in parallel and their outputs sum. Instrument chains can overlap or split by key and velocity, with fade ranges. Instrument and Audio Effect Racks also have chain-selector zones. Frequency splits can be built with filters inside audio chains. Drum Rack assigns chains to individual notes, shows them as pads, and has its own optional sends and returns. [Live 12 rack manual][live]

Group devices with Ctrl+G. Drop devices into the chain list or onto drum pads. Select a chain to see its devices. Macros, chains and devices fold independently. Racks nest, and selecting one highlights its boundary. Drag its title bar to another track in Session or Arrangement View. [Live 12 racks][live] · [Moving devices][livefx]

**Bitwig Studio.** The track’s Device Panel runs left to right. Chain wraps a serial sequence, FX Layer mixes parallel audio chains, and Instrument Layer mixes parallel instrument chains. Each layer has mixer controls. Selectors route new input to a chosen layer. The Instrument Selector can switch by keyswitch or round robin, among other modes, and lets already sounding notes finish. Put a Note Filter before each instrument for key or velocity splits, or use Multiband FX-2/3 for audio crossovers. Plug-ins and native devices can nest, including in a device’s own Pre, Post, Wet or Feedback FX slots where provided. [Containers][containers] · [Nested chains][nested] · [Note Filter][filter]

Select a layer to show its devices. Add with plus and double-click a header to fold. Drag to reorder, Ctrl-drag to copy on Windows, or Shift-drag one device onto another to create a layer. In Mix View, drag top-level devices between tracks or unfold supported containers into mixer strips. [Devices][bitui] · [Mix View][bitmix] · [Nested chains][nested]

**Cubase Artist 15.** A Rack Instrument lives in the VST Instruments window and can receive several MIDI tracks, useful for a multitimbral synth. A Track Instrument combines the MIDI track, synth and audio channel. Audio runs through ordered insert slots in the Inspector and MixConsole. The Channel Strip contains mixer processors. Add an insert from a slot and drag inserts to reorder or copy across channels. An FX Chain Preset recalls insert effects and settings, replacing the destination inserts. Groups and sends handle shared processing or parallel returns. The instrument rack and insert preset offer no built-in branch editor for nested chains or key, velocity or frequency zones. [Cubase operation manual][cubase] · [Inserts][inserts] · [FX Chain Presets][cubpreset]

**REAPER 7.** The track or item FX window lists devices in processing order. Group selected FX into a nestable Container, add FX inside it, or use the context command to run an FX in parallel with the previous one. Pin routing supports custom splits and merges. The guide also describes parallel MIDI FX with event merging. Key, velocity and frequency splits require filters or routing choices in this workflow. [REAPER 7 guide][reaper] · [Cockos release history][reaperrel]

**FL Studio Patcher.** In a Channel Rack or Mixer slot, the Map wires generators and effects in series or parallel with separate audio, event and parameter links. Drop plug-ins onto the Map or Shift-drop Patcher onto an existing plug-in to wrap it. VFX Keyboard Splitter supplies key zones. I couldn’t confirm built-in velocity or frequency zones or nesting from this manual page. The idea worth borrowing is its separate Surface tab, which keeps performance controls accessible while the wiring is out of view. [Patcher manual][patcher]

## Macros, saving and usability

- **Live** defaults to eight knobs and supports 16 in Live 12. Enter Map mode, select an exposed plug-in parameter and assign it to a macro. One knob can drive several targets with individual min/max ranges. Variations store named sets of macro values. Live 13 beta documentation describes 32 knobs, mapping curves and an offset mode. [Live 12 rack manual][live] · [Live 13 beta notes][beta]
- **Bitwig** offers eight Remote Controls per page by default, with an optional ninth. Assign slots to parameters or expose a Macro modulator that drives several targets with individual depths. Preset pages save assignments. I couldn’t confirm a built-in bank of macro-value snapshots. [Remote Controls][remotes] · [Modulation][mod]
- **Cubase** provides eight Track Quick Controls. Choose or learn an automatable parameter per slot and save the assignments as a preset. I couldn’t confirm per-target range editing or rack-style value snapshots in that workflow. **REAPER** exposes mapped child parameters at the container. **Patcher** lets users add controls and wire them to exposed parameters, with formula modules for custom response curves. I couldn’t confirm knob limits or native macro snapshots for either. [Cubase Quick Controls][quick] · [Cockos release history][reaperrel] · [Patcher manual][patcher]
- **User feedback.** REAPER users praised running parallel FX in one window and also valued the visibility and faders of tracks. The REAPER guide treats pin routing as advanced. Live’s manual points out how to tell which devices belong to which nested rack. [REAPER discussion][reaperusers] · [REAPER guide][reaper] · [Live manual][live]
- **Sharing.** Live saves racks, Bitwig saves nested devices with their parent, Cubase saves insert lists, and Patcher saves patches. Bitwig flags missing and older plug-ins in its Project Panel. I couldn’t verify missing plug-in state retention across a save and reopen in each host. Use a visible placeholder that passes audio for missing effects and outputs silence for missing synths. Offer rescan and relink. [Live][live] · [Bitwig nesting][nested] · [Project Panel][project] · [Cubase][cubpreset] · [Patcher][patcher]

## Instrument hosting and mixing

Start with an armed, monitored track and a toggleable computer-keyboard piano. Add MIDI keyboard input with sustain, then note clips and a piano roll, then recording into clips. A synth needs note-on/off events with velocity at offsets within each processing block, plus audio outputs that can run without audio input. Supply transport and tempo, and release held notes on stop, seek or input loss. Add freeze after reliable playback and render. Render tails and retain notes and device state for unfreeze. [VST3][vst] · [CLAP][clap] · [Cubase freeze][freeze]

For parallel audio, delay faster branches to match the slowest before summing, including dry and bypass paths. Recalculate when reported latency changes and test the effect on live monitoring. Two identical unity-gain paths sum to about +6 dB. Provide branch trims and an output meter. Keep branches in the existing track process and open editors on demand with a Close All command. Give each macro a stable automation ID, define which control owns a mapped parameter during playback, and make each macro gesture or rack edit one undo step. Restore routing, state and mappings together on undo. [VST3 processing][vst] · [CLAP latency][clap] · [Live monitoring][livefx] · [Cubase plug-in windows][cubase]

## Feature comparison

| Feature | [Live 12][live] | [Bitwig][containers] | [Cubase 15][cubase] | [REAPER 7][reaper] | [Patcher][patcher] |
|---|---|---|---|---|---|
| Series / parallel | Devices / rack chains | Chain / Layers | Inserts / sends | FX list / parallel command | Map wiring |
| Note / frequency split | Key, velocity, pads / filters | Note Filter / Multiband FX | Track MIDI routing / insert processing | Note filters / pin routing with filters | Keyboard Splitter / unverified |
| Nesting and view | Racks in Device View | Devices in Device Panel | Insert slots and VST Instruments window | Containers in FX window | Map and Surface tabs |
| Control and recall | 16 macros, variations | Paged remotes, modulator depths | 8 Quick Controls, assignment presets | Container parameter mappings | Custom Surface controls |

## Three releases

1. **First version — serial audio rack.** Group existing inserts, fold or expand, reorder, copy across tracks, save a preset and reopen it with placeholders. Try it on a vocal chain. This tests organization and reuse with today’s audio engine.
2. **Stage 2 — parallel audio.** Add an explicit branch list, Add Chain, mute/solo, trims, latency alignment and four automatable macros. Try dry plus compressed drums with a high-latency compressor to check timing and levels.
3. **Stage 3 — one synth per track.** Add input, monitoring, note clips and recording in the order above. Try recording and editing a short part, then reopening it. Follow with freeze once the render is reliable.

## Five owner decisions

1. **Routing model.** Use ordered devices and explicit parallel branches. Defer free-form wiring and nested racks.
2. **Editor location.** Expand the rack inside the selected track’s device list. Show the parent name and highlight the drop destination.
3. **Macro contract.** Start with four named knobs, multiple targets, reversible min/max ranges and macro-owned automation. Defer snapshots.
4. **Instrument model.** Couple one synth and its post-effects to one note track. Defer shared instruments, drum pads and key/velocity layers.
5. **Preset portability.** Save topology, state and mappings in a versioned preset with a dependency list. Keep unresolved plug-in state through subsequent saves.

[live]: https://www.ableton.com/en/live-manual/12/instrument-drum-and-effect-racks/
[livefx]: https://www.ableton.com/en/live-manual/12/working-with-instruments-and-effects/
[beta]: https://www.ableton.com/en/release-notes/live-13-beta/
[containers]: https://www.bitwig.com/userguide/latest/container/
[nested]: https://www.bitwig.com/userguide/latest/advanced_device_concepts/
[filter]: https://www.bitwig.com/de/userguide/latest/note_fx/
[bitui]: https://www.bitwig.com/userguide/latest/working_with_devices/
[bitmix]: https://www.bitwig.com/userguide/latest/the_mix_view/
[remotes]: https://www.bitwig.com/userguide/latest/midi_controllers/
[mod]: https://www.bitwig.com/userguide/latest/the_unified_modulation_system/
[project]: https://www.bitwig.com/userguide/latest/the_project_panel/
[cubase]: https://www.steinberg.help/api/khub/documents/T5ttKObCpFWiKd6dZ6c9fw/content#page=785
[inserts]: https://www.steinberg.help/api/khub/documents/T5ttKObCpFWiKd6dZ6c9fw/content#page=405
[cubpreset]: https://www.steinberg.help/api/khub/documents/T5ttKObCpFWiKd6dZ6c9fw/content#page=463
[quick]: https://www.steinberg.help/api/khub/documents/T5ttKObCpFWiKd6dZ6c9fw/content#page=812
[freeze]: https://www.steinberg.help/api/khub/documents/T5ttKObCpFWiKd6dZ6c9fw/content#page=795
[reaper]: https://dlx.reaper.fm/userguide/WhatsNewReaper7Summary_r2.pdf#page=17
[reaperrel]: https://www.reaper.fm/download-old.php?ver=7x
[patcher]: https://www.image-line.com/fl-studio-learning-content/fl-studio-online-manual/html/plugins/Patcher.htm
[reaperusers]: https://www.reddit.com/r/Reaper/comments/1abcn1m/
[vst]: https://steinbergmedia.github.io/vst3_dev_portal/pages/Technical%2BDocumentation/API%2BDocumentation/Index.html
[clap]: https://github.com/free-audio/clap/blob/main/README.md
