# How modulation works in Bitwig Studio

## One-page summary

**Baseline — Bitwig Studio 6.1.10, full edition on Windows, checked 30 December 2026.** Bitwig's download page lists 6.1.10 as stable. The 6.2 public beta adds Event Modulators, which let notes and audio events drive parameters. The stable workflow below is documented in Bitwig's 5.3-era user guide and supplemented by version 6 release notes. This is a desk study. [Stable download][download] · [Version 6 documentation and beta status][beta]

A **modulator** is a source of movement or control you patch to a knob. An LFO repeats, an envelope follows a note, a sidechain follows the loudness of a signal, and a Macro moves several settings from one knob. You choose where the source lives. A device or hosted plug-in can control its own parameters and the devices nested beneath it. A container can reach across its own branches. A track can reach its devices and mixer, a group can reach its child tracks, and the master can reach the whole project, including selected transport settings. [Unified Modulation System][unified] · [Bitwig's nesting demonstration][intro]

**The basic move takes three actions once a source is loaded.** Click the modulator's little output-arrow button, drag an eligible knob to set a signed amount, and click the arrow again to leave mapping mode. Repeat the drag on more knobs before leaving to map them all from that output. For a plug-in, work on the host's parameter knobs. Turn a control in the plug-in window to find it on Bitwig's last-touched knob, or type its name into the parameter search. The coloured range shows the mapping depth and a separate indicator shows the movement while the main knob shows the base setting. The Inspector can list the route from either end, adjust or bypass it, reshape its response, or let another source scale its depth. [Plug-in parameter panel][plugins] · [Mapping and Inspector][unified] · [Bitwig's routing tutorial][intro]

**VST2 and VST3 provide one effective setting per mapped plug-in parameter.** With a compatible CLAP synth, supported parameters can receive a separate modulation offset for each note. For example, each note in a chord can start its own cutoff sweep while the preset's cutoff remains the common starting point. CLAP support is parameter-specific. VST3 Note Expression and MPE provide ways to articulate individual notes, with their own plug-in support requirements. [Bitwig on CLAP][clapStory] · [CLAP parameter header][clapParams] · [Steinberg on Note Expression][vstNote] · [Bitwig on MPE][unified]

**Build the first release around one reliable mapping workflow.** Start with an LFO, a Macro and rack- and plug-in-level mapping to the knobs already on screen. Make the base setting, the signed depth and the resulting movement easy to tell apart. Follow with ADSR, CLAP per-note modulation and note expressions for live playing, then Steps and an audio follower. Preserve parameter identities, automation and presets when the rack is rearranged or reopened. The inventory below covers all 43 bundled modulators. Its stars indicate practical starting points mentioned in walkthroughs and user reports. Public usage figures were unavailable. [Bitwig edition counts][features] · [Practical modulator walkthrough][polarity]

## Details

### 1. Where a modulator lives and what it can reach

| Where it lives | What it can reach |
| --- | --- |
| Bitwig device or third-party plug-in | Eligible controls on that instance, other modulators' eligible controls there, and eligible controls on devices in its own nested chains. That includes a plug-in's Post FX chain where provided. [Bitwig tutorial][intro] · [Plug-in panel][plugins] |
| Chain or other container device | The container's eligible controls and devices in its branches, including descendants inside another rack. Put a source on the common container to control siblings in parallel branches. The Chain device itself can hold modulators. In other containers, the parent device is the documented place to add a source for its chains. [Nested chains][nest] · [Bitwig tutorial][intro] · [Hierarchy walkthrough, 2022][hierarchy] |
| Track | That track's devices, including their nested devices, and available mixer controls such as volume, pan, mute, send levels and crossfade mode. Open the track's controls from its header in the Device Panel. [Track and project modulation][unified] |
| Group track | Its own and its child tracks' devices and mixer controls. The group is the common parent for mapping across those tracks. [Track and project modulation][unified] |
| Project, via the master track | Eligible device and mixer parameters on all tracks. Project targets also include tempo, global crossfade, Fill, groove on/off and shuffle/accent controls. Version 6 adds modulation of the project's Root Key and other documented key-signature controls. [Track and project modulation][unified] · [6.0 release notes][v60] |

The scope follows ownership. An LFO on a plug-in cannot reach a neighbouring plug-in in the same chain, a parent rack, another track's controls or the track mixer. Add the source at their common parent instead. Audio Sidechain and Note Sidechain let a local source *listen* elsewhere in the project. They still map to destinations within the local source's scope. A plug-in feature must be exposed as an eligible host parameter to be reached by a Bitwig route. The mapping highlights show what is eligible. The KVR example of unaddressable individual step values dates from 2023 and is an example of the distinction between an editable interface element and a modulation target. [Hierarchy walkthrough][hierarchy] · [Modulator reference][mods] · [Plug-in panel][plugins] · [KVR discussion][kvr]

### 2. Map an LFO to a third-party plug-in knob

1. Select the track and bring up the **Device Panel**. Insert the VST from the device browser if needed. If it is absent, check **Dashboard → Settings → Locations** and the preferences for showing multiple plug-in formats. Confirm the instance you insert is the format you want. [Devices][devices] · [Plug-in setup and panel][plugins] · [5.3 user guide][manual]
2. On the plug-in's Bitwig panel, click **Plug-in Parameters** (the knob icon) if the knob list is hidden or the panel is showing a chain. Find the setting in **Parameter Search**. If the list is filtered to automated and modulated settings, clear that filter. Alternatively, click the header's **Plug-in Interface** button, move the desired knob in the floating window and return to Bitwig. The top **joker** knob follows the last plug-in parameter touched when Bitwig receives that change. Check its label before mapping. [Plug-in panel][plugins]
3. Set the starting value on the Bitwig knob. On this plug-in's device header click **Modulators**, then the **+** in an empty slot. Search for **LFO**, choose it and confirm with **OK**. Click the waveform or open its detail pane to set a slow rate. Start in shared mode for a first test. [Modulator devices][unified] · [LFO controls][lfo]
4. Click the LFO's **Modulation Routing** button, drawn as an output jack with an arrow or short cable. With the button flashing, click and drag the target **Bitwig** knob up for a positive amount or down for a negative amount. To add a second destination, drag its knob while the same button is still flashing. [Mapping instructions][unified] · [Routing demonstration][intro]
5. Click the routing button again. Play the instrument or send audio through the effect. Check the movement on Bitwig's parameter knob. Choose a free-running trigger for a test with the transport stopped, or start playback to hear a transport-synced setting. [Routing demonstration][intro] · [LFO controls][lfo]

**CLAP uses the same five steps.** Insert the CLAP entry and map in the same host panel. For a per-note test, choose a compatible CLAP instrument and a parameter known to support polyphonic modulation. Enable **Polyphonic/Per-Voice** on the LFO, via its controls, Inspector or context menu as offered. Choose **Note** restart, map the knob, then hold one note and play a second after a short delay. Listen for independent sweeps. Bitwig's tutorial calls the shared routing colour blue and individual-voice routing green. The plug-in and the source must both support the result. [Plug-ins][plugins] · [Per-voice control][intro] · [LFO controls][lfo] · [Bitwig on CLAP][clapStory]

#### Technical — formats and delivery

| Format | What the host can send |
| --- | --- |
| VST2.4 | Global parameter values. Bitwig documents its host display for VST2 values as 0–100% in the 6.0 notes. A note-triggered LFO can still restart movement of the shared parameter. [Bitwig format support][formats] · [6.0 release notes][v60] · [Bitwig VST mapping][intro] |
| VST3 | Global parameter changes through a queue for each parameter ID. Steinberg's SDK supports offsets within the audio block. This is the SDK's capability. Bitwig's cadence for its ordinary device LFOs was unconfirmed. VST3 Note Expression has a separate note-ID interface for types advertised by the instrument. It does not make arbitrary host-mapped knobs polyphonic. [VST3 SDK parameter queue][vstQueue] · [VST3 Note Expression][vstNote] · [Bitwig format support][formats] |
| CLAP | Separate base-value and modulation events. The plug-in advertises modulation support, including any supported per-note-ID, key, channel or port addressing. A CLAP event can carry a sample offset. For a voice that has both shared and per-voice modulation amounts, the per-voice amount already incorporates the shared contribution under CLAP's event contract. [CLAP parameter flags][clapParams] · [CLAP event header][clapEvents] · [Bitwig on CLAP][clapStory] |

MPE can send expressive gestures to compatible VST instruments, for example by putting notes on separate MIDI channels. This still depends on the instrument's response to those messages. In 6.2 Beta 1, Bitwig specifically documents note-on delivery followed by once-per-block VST updates or CLAP updates every 64 samples or faster for **Event Modulators**. Those figures are for that beta feature. [Bitwig MPE settings][unified] · [Steinberg on MIDI and note expression][vstNote] · [6.2 Beta 1 notes][beta]

### 3. What mapping looks like and how to edit it

- **During mapping.** The source's port flashes. Eligible targets are tinted and existing routes stand out. Dragging shows the selected route's range on the knob. This is a relative span, so the amount can extend beyond the knob's legal range. Hold **Alt** in mapping mode to operate the knob normally, then release Alt to return to setting depths. [Mapping and examples][unified] · [5.0 release notes][v50]
- **After mapping.** The main knob indicates the base setting. Parameter graphics show a separate live indicator, typically a coloured marker or moving dot along a knob's ring. The selected range describes where a source *can* take the control. The moving marker describes the value *now*. In Bitwig's polyphonic tutorial the modulator miniature can show several dots for the sounding voices. [Modulation visuals][unified] · [Parameter ring in the automation guide][autoEditor] · [Polyphonic indicators][intro]
- **One to many and many to one.** One output can have many routes, each with a separate positive or negative depth. A knob can receive several routes. Think of ordinary linear routes as offsets added to the base and to one another. For example, a base of 50% plus 10 percentage points from one route and minus 5 from another gives 55% before limiting. This is a musician's model of the controls, with exact internal parameter domains and processing order left open. Most parameters clip at their limits. In 6.0 and later, selected native phase and pitch-class parameters wrap. [Relative ranges and Destination lists][unified] · [6.0 circular modulation][v60]
- **Polarity and response.** A unipolar source spans zero to positive full output. Positive depth moves up from the base and negative depth moves down. A bipolar source spans negative through zero to positive and can swing either side of the base. Reversing depth flips the response. In the Inspector, the small graph on a route opens transfer functions for linear response, positive or negative halves, absolute magnitude, response towards zero, exponential and logarithmic curves. [Polarity and modulator controls][mods] · [Transfer functions][unified]
- **Find, edit and mute.** Select the device and open the Inspector with the **i** button. **Modulation Sources** lists outgoing routes under each output. **Modulation Destinations** lists incoming routes under each target. Adjust the orange amount there, or re-enter routing mode and drag the knob again. Right-click a source's port or a target knob to find its routes. **Shift-click** an Inspector or source-menu route to bypass it and repeat to restore it. Shift-click the source name in the Inspector to toggle all its routes. The modulator tile's **Active** command bypasses the whole modulator. [Inspector and route menus][unified] · [Inspector location][intro]
- **Scale, move and remove.** To make velocity govern the amount of an ADSR-to-cutoff route, enter mapping mode on the Velocity output of Expressions and drag that ADSR route in the Inspector. This scales just that connection. The transfer curve is applied before scaling. Drag a route name to move it to another source, or hold **Alt** while dropping to copy it. Click the route's **×** in a list or context menu to delete it, or right-click the source port and use **Delete** to clear that output's routes. [Routing operations and modulation scaling][unified]

### 4. All 43 bundled modulators

The eight groups follow Bitwig's reference. The published edition totals are 43 for full Studio, 18 for Producer and 10 for Essentials. **★** marks recurring practical choices in walkthroughs and discussions. I found no reliable usage ranking. [Bitwig's feature list][features] · [Modulator reference][mods] · [Practical uses][polarity] · [Steps walkthrough][steps] · [Random walkthrough][random]

#### Audio-driven (4)

Source for the four entries. [Modulator reference][mods]

- **Audio Rate** — Converts a selected audio waveform directly into a control signal. Gain, optional low-pass cutoff and rectification.
- **★ Audio Sidechain** — Follows a selected audio signal's level. Input, gain, detection mode, high- and low-pass filters, attack and release.
- **★ Envelope Follower** — Follows the host device's incoming audio level. Gain, detection mode, attack and release.
- **HW CV In** — Takes control voltage from an audio-interface input. Gain, smoothing and AC/DC mode.

#### Envelopes (6)

Source for the six entries. [Modulator reference][mods]

- **★ ADSR** — Note envelope with attack, decay, sustain and release, pre-delay and Single Trigger.
- **AHD on Release** — Runs attack, hold and decay after note-off, with segment curves and Single Trigger.
- **AHDSR** — ADSR plus a timed hold between attack and decay, adjustable curves for timed stages, pre-delay and Single Trigger.
- **Note Sidechain** — ADSR whose gate comes from a selected note source. Note source, envelope stages and pre-delay.
- **Ramp** — A slope with direction, curvature, timing and optional loop.
- **Segments** — Drawn note envelope with selectable sustain/loop points, timing, play mode, smoothing, polarity and amount.

#### Interface (9)

Source for the nine entries. [Modulator reference][mods]

- **Button** — One on/off output with optional smoothing.
- **Buttons** — Two independent on/off outputs with shared optional smoothing.
- **Globals** — Outputs for Fill, the bipolar global A/B crossfader and whether the transport is playing.
- **★ Macro** — One continuous knob for a set of linked changes.
- **Macro-4** — Four independent macro knobs with their own outputs.
- **Select-4** — One continuous slider sweeps across four outputs and blends neighbouring outputs.
- **Vector-4** — An XY pad blends four output weights.
- **Vector-8** — An XY pad blends eight output weights.
- **XY** — An XY pad provides one output for each axis.

#### LFOs (7)

Sources for the seven entries. [Modulator reference][mods] · [LFO controls][lfo] · [Wavetable LFO walkthrough][wavetable]

- **Beat LFO** — A beat-locked oscillator with rate, shape, phase, polarity and optional global shuffle.
- **Classic LFO** — Older oscillator with waveform, rate or beat sync, phase, amount, Note Trigger and optional Per-Voice.
- **Curves** — A drawn repeating shape with timebase and rate, phase, trigger, smoothing, polarity and amount.
- **★ LFO** — A general oscillator with rate/timebase, tilt, curve, phase, delay, fade-in, amount, polarity and trigger modes.
- **★ Random** — Generates changing random values, with clock, triggering, smoothing, polarity and optional polyphony.
- **Vibrato** — Performance LFO with rate and amount, with the option to use mod wheel or pressure to set the strength.
- **Wavetable LFO** — Oscillator with loadable Bitwig wavetables and morph position, plus rate, phase and polarity.

#### Modifiers (5)

Source for the five entries. [Modulator reference][mods]

- **Math** — Two input knobs and a choice of multiply, add, subtract, minimum or maximum.
- **Mix** — Two input levels and a crossfader to combine them into one output.
- **Polynom** — Reshapes an input using four controls for offset and the linear, squared and cubed terms.
- **Quantize** — Steps an input onto a value grid, with resolution and four spacing curves.
- **Sample and Hold** — Holds the last sampled input until the clock ticks again, with rate, timebase, smoothing and free/gate/sync modes.

#### Note-driven (7)

Sources for the seven entries. [Modulator reference][mods] · [5.0 release notes][v50]

- **Channel-16** — One output per MIDI channel, with amount, lag and optional release on note-off.
- **★ Expressions** — Outputs for strike velocity, release velocity, timbre and pressure, with smoothing and relative timbre.
- **Keytrack+** — Draws a keyboard-to-value curve, with curve editing and file loading/saving.
- **MIDI** — Extracts a chosen controller, channel pressure or pitch bend from the device's input, with optional smoothing.
- **Note Counter** — Increments with each note, with step count, increment and output scaling.
- **Pitch-12** — One output per pitch class with amount and lag.
- **Relative Keytracking** — Tracks pitch distance from a chosen root, with spread and amount.

#### Sequences (3)

Sources for the three entries. [Modulator reference][mods] · [Steps walkthrough][steps]

- **4-Stage** — A loopable four-stage envelope with adjustable stages, levels, optional tempo sync and polarity.
- **ParSeq-8** — A sequencer with a separate output, enable, hold and bipolar depth for each step.
- **★ Steps** — A single output plays a pattern of step values. Step count, shape, direction, rate, phase, polarity, smoothness and trigger modes.

#### Voice Stacking (2)

Both need a host device with Voice Stacking active. [Modulator reference][mods] · [5.1 release notes][v51]

- **Stack Spread** — Varies each member of a voice stack using one mapping, with 12 spread modes including manual and random distributions.
- **Voice Control** — Provides separate assignable outputs for stack voices 1–16.

### 5. How the main modulators behave

#### Repeating, drawn and stepped movement

| Source | Time, triggering and shape |
| --- | --- |
| **LFO** | Rate in Hz or musical divisions. **Free** keeps running, **Note** restarts at the set phase, **Sync** follows transport phase, **Grv** adds groove and **Rand** starts a note at random phase. Tilt changes the shape's timing, Curve changes its contour, and Phase shifts the starting position. Note Delay postpones the effect and Fade-in brings in the amount gradually. Bipolar and per-voice controls are available; no dedicated one-shot appears in the documented trigger menu. [Modulator reference][mods] · [LFO control walkthrough][lfo] |
| **Beat LFO** | Movement is locked to song beats, with a continuous rate control that can blend between divisions, shape and phase controls, bipolar output option and optional global shuffle. It suits moves that should land with the groove. The sources did not establish a Hz, note-restart or one-shot mode, or a separate smoother. [Modulator reference][mods] · [Beat LFO walkthrough, 2022][beat] |
| **Classic LFO** | The official guide highlights beat sync, note retrigger and optional per-voice operation. A 2022 walkthrough also shows free speed in Hz, phase and amount, key tracking and sine, triangle, pulse, saw, stepped random and smoothed random shapes. Exact 6.1.10 limits and its transport start/stop phase behaviour remain unconfirmed. [Modulator reference][mods] · [Classic LFO walkthrough, 2022][classic] |
| **Curves** | Draw points and bends or use drawing tools for steps, ramps and triangles. Shape files use BWCURVE. Rate and timebase cover Hz, kHz, musical divisions, note pitch and Hold. Phase moves the play position. Free, note restart, transport sync, groove sync and random start on note are selectable. There is optional smoothing with its own time control, a bipolar switch and output amount. Curves is the repeating option. Segments supplies a drawn one-shot. [Modulator reference][mods] · [Curve Editor][unified] |
| **Steps** | Draw step heights for one continuous control stream, with abrupt jumps or smoothed transitions. Choose step count, forward/reverse/ping-pong, uni/bipolar, phase and amount. Time settings include musical divisions and free rates in Hz/kHz. Modes are transport, transport with groove, free-running, note restart, note random position and note advance. In Note Advance the playhead waits for each incoming note. The pattern menu offers generation, transformations, copy and paste. [Modulator reference][mods] · [Steps walkthrough, 2022][steps] |
| **ParSeq-8** | Shares the global pattern controls of Steps according to the manual. Each of its up to eight steps can map a different set of knobs. Moving to the next step normally clears the previous step's changes. The new step's hold switch can retain them. Each step also has an enable switch and bipolar level for all of its own routes. [Modulator reference][mods] |
| **Random** | Draws new values on its clock, with free or beat-based rate and note/sync choices. Use a sharp change for stepped variation or turn up smoothing for gliding movement. It offers uni/bipolar and shared/per-voice modes, with feedback shaping how successive random values relate in the 2022 walkthrough. Here feedback is a control inside Random. The sources did not establish exact reset, seed or repeatability rules in 6.1.10. [Modulator reference][mods] · [Random walkthrough, 2022][random] |

#### Note and audio sources

| Source | Time, triggering and shape |
| --- | --- |
| **ADSR / AHDSR** | Note-on starts the attack, then the envelope decays towards the sustain level. Note-off starts release. AHDSR inserts a timed hold at the top and has independent curves for the timed stages. Both offer note Single Trigger for overlapping notes and a pre-delay in real or musical time. The sustain time follows the note gate. Phase and transport lock are oscillator ideas rather than controls of these envelopes. [Modulator reference][mods] |
| **Segments** | Draw the full shape, including the release. **One-shot** plays through on note-on for as long as the voice is alive. **Hold** sustains at the chosen point. **Looping** or **Ping Pong** repeats between two points during sustain, with the loop end serving as the release start. Set timing in minutes, seconds, milliseconds or musical units, or select note-pitch timing or Hold. The standard shape spans a bar and can be extended. Smoothing time, bipolar output, amount and Single Trigger are available. BWCURVE curves can be shared with Curves. [Modulator reference][mods] · [Curve Editor][unified] |
| **Note Sidechain** | A selected source's notes open and close the envelope gate. ADSR stages shape the result and the pre-delay can be real or musical time. For example, a kick's note stream can trigger a negative gain route on a bass track. It follows note events, so the envelope can run even if the kick makes no sound. [Modulator reference][mods] · [Note Sidechain examples][noteSide] |
| **Audio Sidechain / Envelope Follower** | Both turn audio level into a contour. Attack sets how quickly the output rises and release how quickly it falls, with gain and a choice of detection/averaging behaviour. Audio Sidechain adds a source picker and high- and low-pass filtering of the detector signal. Envelope Follower reads the host device's immediate audio input. Neither relies on a note restart, an LFO phase or a song-position clock. [Modulator reference][mods] · [Reactive modulation example][reactive] |
| **Expressions** | Strike velocity, release velocity, timbre and pressure follow incoming note data and can vary per voice where supported. Inspector options smooth the expressions and can treat timbre at note-on as the reference for later movement. Its timing follows the incoming performance. [Modulator reference][mods] |
| **Keytrack** | The earlier **Keytrack** is now **Relative Keytracking**. Root sets the reference pitch, Spread sets how quickly the output changes with pitch distance, and Amount sets the output scale. **Keytrack+** lets you draw an arbitrary response across the keyboard. Both react to note pitch, with no oscillator or envelope stages. [5.0 release notes][v50] · [Modulator reference][mods] |

#### Performance controls and signal combinations

- **Macro / Macro-4.** One or four manually operated continuous knobs. Each output maps independently to any number of destinations with signed depths. Automate or modulate the Macro control to move all of its assigned parameters. In 6.1 the Macro, Macro-4, Button and Buttons controls start at 100% when inserted, so a new mapping can be auditioned at full depth immediately. [Modulator devices and cross-modulation][unified] · [Modulator reference][mods] · [6.1 release notes][v61]
- **XY / Vector-4 / Vector-8 / Select-4.** XY sends the two pad coordinates as independent outputs. Vector sends four or eight blend weights from one pad position, useful for morphing between sounds. Select-4 sweeps a single fader across four outputs and can crossfade neighbouring ones. These modules use position as their input. Give them motion by playing, automating or modulating their controls. [Modulator reference][mods] · [Processor and interface overview][unified]
- **Math / Mix.** Map sources to Math's two operands and choose multiply, add, subtract, minimum or maximum. Multiplication can make one source vary the strength of another. Mix crossfades between two input values, and the blend can itself be moved. Both are signal processors without their own clock. [Modulator reference][mods] · [Modulating modulator controls][unified]

### 6. Modulators controlling modulators, and feedback

A slow LFO can control a faster LFO's rate. A Macro can change an envelope's decay and sustain together. These are normal assignments to another modulator's controls. Modulating a route's depth in the Inspector is a separate operation. It changes that one connection while leaving the source's other routes available at their own depths. [Cross-modulation tutorial][intro] · [Modulation scaling][unified]

Three meanings of feedback matter. You can modulate a plug-in's exposed **Feedback** knob with a normal route. Bitwig also demonstrates real audio feedback in delays and The Grid. A third case is a cycle in the host modulation graph, such as LFO A changing B's rate and B changing A's rate, or a source driving itself. The sources establish cross-modulation, but I could not confirm whether 6.1.10 accepts those cycles, how it schedules them or whether it inserts a delay. For the proposed host, reject cyclic routes at first with a short explanation. Add an explicit delayed feedback stage only if a musical use calls for it. [Cross-modulation tutorial][intro] · [Bitwig feedback tutorial][feedback]

### 7. Hand movements, automation and the plug-in's own window

**The base can move while a modulator is running.** Turn the host knob to move the base of the sweep. When absolute automation is playing, its value normally provides that base. If you grab an automated knob during playback, Bitwig temporarily hands you control of the automated setting. **Restore Automation Control** (default shortcut **R** in 6.0) returns it to the automation. To capture a hand move, use automation recording and its Touch, Latch or Write mode. An LFO route is a live control signal, so drawing or recording a base automation lane does not write out its waveform. Automating the LFO's rate or a Macro controlling its strength is a way to arrange the movement while keeping the modulator live. [Bitwig automation guide][automation] · [Relative automation][autoEditor] · [6.0 automation changes][v60]

Bitwig also has additive and multiplicative **clip automation**. Its documented order *within automation* is absolute, then additive, then multiplicative. That description does not establish the order between multiplicative clip automation and independent device modulation, so take a combination of both to a listening and measurement test before relying on it. [Relative automation][autoEditor]

**Use the Bitwig panel to read the result.** The knob in the plug-in's own window belongs to the plug-in. Its animation and which value it shows can depend on the format, the plug-in's controller and the host. Steinberg's SDK provides for updating the VST3 processor and controller separately. A CLAP plug-in can retain a single base knob while different notes receive different offsets. Bitwig's 5.0 notes also describe CLAP parameter indications for automation and hardware mapping. How Bitwig 6.1.10 and individual VST3 plug-ins show and retain modulated settings in the plug-in window needs a hands-on check, especially when changing internal presets. [Bitwig's plug-in panel][plugins] · [Steinberg parameter documentation][vstParams] · [CLAP event contract][clapEvents] · [5.0 CLAP indications][v50]

### 8. Remote control pages for plug-ins

1. Open **Remote Controls** on the plug-in's device header. Use the **Remote Control Pages** menu to choose a page or **Add New Page** for a preset page. A page normally has eight soft controls. The editor's page-title context menu offers **Allow 9 Slots**. A CLAP plug-in can supply its own banks if it implements the feature. [Remote Controls manual][remotes] · [5.0 release notes][v50] · [CLAP remote-controls header][clapRemote]
2. Click the empty slot's wireless-shaped assignment icon, then click the desired Bitwig plug-in parameter. Use the parameter search or last-touched knob to find it first. Assign the slots in the order you want to play them. Double-click a slot label to rename it, or leave the parameter name as the label. Click the **×** visible in editor mode to clear an assignment. [Remote Controls manual][remotes] · [Plug-in parameter panel][plugins]
3. Open **Remote Controls Editor** to manage pages. Drag a page within its section to reorder it. **Alt-drag** duplicates it there. Double-click the page name to rename it. Pages stay within their section. **Preset Pages** apply to the current instance or saved preset and edits are stored immediately. Save the Bitwig preset to reuse them in other projects. **Device Pages** apply to that device or plug-in type across the installation and need **Save and Apply**, or confirmation on closing the editor. **Modulator Pages** belong to their modulator and are read-only in the editor. [Remote Controls manual][remotes] · [Bitwig device and preset workflow][devices]

A remote is a convenient handle for an existing control. You can map it to cutoff for direct access to the base setting, to LFO rate for hands-on timing, or to a Macro which has its own separate routes to cutoff, resonance and effects mix. No remote page is required to map an LFO. If you need one playable knob to change several destinations with different depths, expose a Macro as the remote. Group, track and project pages use the same basic remote controls workflow. [Remote Controls manual][remotes] · [Cross-modulation and routes][unified]

### 9. What users praise, what gets in the way

- **Praise.** MusicRadar's review of the 6.0 beta singles out flexible routing and faster access to automation. In a 2025 Bitwig walkthrough, Polarity shows why reusable sources are useful for everyday ducking, variation and performance controls as well as for sound design. A 2023 KVR discussion praises being able to attach stock sources directly to device parameters while building more complex patches. [MusicRadar's 6.0 review][review] · [Polarity's walkthroughs][polarity] · [KVR discussion][kvr]
- **Complaints.** KVR users have pointed out the gap between the broad promise of modulation and ineligible controls, such as individual step values in a step-sequencer device. A 2021 user describes hunting through roughly 500 poorly named ShaperBox parameters. That report predates 6.1.10, but the current guide still describes the searchable host list and last-touched knob as the ways to reach the desired control. With deeply nested rigs, tracing where a source goes is another practical problem. Bitwig specifically advertises clearer highlighting of hidden destinations in the 6.2 beta. [KVR on target limits, 2023][kvr] · [KVR on plug-in parameter discovery, 2021][kvrDiscovery] · [Current plug-in panel documentation][plugins] · [6.2 beta overview][whatsNew]
- **Where a newcomer can get lost.** A grey knob can mean it is in another branch or that it is ineligible. Moving the knob in mapping mode edits depth, while moving it normally edits the base. A synth that plays chords can still have a single shared parameter. Choosing a beat division sets a musical *rate*, while choosing transport sync controls where the cycle *starts and stays aligned*. A remote exposes a control, while a Macro can drive multiple routed offsets. Those distinctions explain why a first assignment can appear to do very little despite looking connected. [Hierarchy walkthrough][hierarchy] · [Mapping and Inspector][unified] · [Per-voice tutorial][intro] · [LFO controls][lfo] · [Remote Controls manual][remotes]

### 10. Recommendation for the proposed Windows rack

| Order | Deliver | Why |
| --- | --- | --- |
| 1 | **Mapping plus LFO and Macro.** Use the existing full-height host knobs. Put a source's mapping button in its panel, highlight valid destinations in view, and mark branches that contain hidden destinations. Add signed depths, bipolar/unipolar, base and live values, and one clear route list with bypass and delete. Support one-to-many, many-to-one, plug-in and common-rack scope from day one. Give the LFO Hz and musical divisions, phase, simple shapes and free, transport and note restart. Give each Macro a name. | This covers tremolo, filter sweeps, rhythmic effects and performance morphs with the same gesture. Bypass and the route list make a patch diagnosable. Hierarchy gives a musician a predictable place to patch two sibling instruments. [Bitwig workflow][unified] · [LFO controls][lfo] |
| 2 | **ADSR with a local note gate, then CLAP per-note modulation and basic Expressions.** Start the envelope from incoming live notes without relying on the transport. Add velocity and pressure. Show clearly which plug-in parameters can respond per note, and provide a deliberate shared mode for global targets. | A keyboard player can give effects and synths an attack and release. Independent CLAP sweeps on overlapping notes are a substantial benefit for a live synth rack. [Modulator reference][mods] · [CLAP parameter flags][clapParams] |
| 3 | **Steps, followed by an Envelope Follower with a selectable audio input.** Include smoothing for both, provide beat-locked steps and keep attack/release on the follower. Add a track-level source entry point for whole-rack or mixer moves when those targets are in scope. | These cover rhythmic patterns, pumping and sound that reacts to the arrangement. One follower with an input picker covers the two main audio-envelope uses. [Modulator reference][mods] · [Reactive modulation example][reactive] |
| 4 | **Random and drawn curves when needed.** Start Random with rate, note/free/sync choice, smoothing and a repeatable seed option. A shared curve editor can later support a repeating mode and a played envelope mode. Add per-route scaling and basic utility inputs before a larger catalogue of specialist modulators. | These extend variation, phrasing and complex assignments while building on the same transport, live notes and mapping controls. Dedicated variants such as Beat LFO, Macro-4 and the Vector tools can follow demand. [Modulator reference][mods] · [Modulation scaling][unified] |

**Technical implementation choices for this rack.** Give each instance and parameter a stable identity so routes can survive panel reordering, duplicate display names and save/reopen. For VST3 use the stable parameter ID and normalized values, with the base stored independently of the computed value sent to processing. For CLAP honour parameter flags and send a separate offset when native modulation is advertised. Treat exposed value-only parameters as a shared effective value only where the plug-in permits host updates. Define the application's clamp, unit conversion and stepping policy explicitly. Keep note/transport clocks and modulation evaluation in the Rust audio engine. Send the screen rate-limited readings and accept knob gestures from it. Test overlapping voices, repeated presses of the same pitch, preset reload while a route is live, and knob movement during automation. Keep web rendering outside the path that determines audio timing. These are proposals for the new host. [Steinberg parameter documentation][vstParams] · [CLAP parameters][clapParams] · [CLAP events][clapEvents]

## Open questions

1. Does 6.1.10 allow direct self-modulation or two-source dependency cycles? If it does, how much delay is involved and what happens with several per-note voices?
2. What cadence and interpolation does 6.1.10 use for ordinary modulation in VST2, VST3 and CLAP at different buffer sizes? When an absolute lane, additive and multiplicative clip automation and several modulators coexist, what is the exact ordering around parameter limits?
3. With matching VST3 and CLAP editions of a synth, which host and plug-in knobs move during a sweep, during touch automation and during plug-in preset changes? Does the base survive save/reopen mid-sweep in both formats? Test CLAP with both global-only and per-note targets.
4. Does every selectable branch expose a source slot independently, or does a particular chain type require inserting a Chain device? What happens to assignments when a device is moved out of the source's subtree and then moved back?
5. Confirm the exact 6.1.10 timebase and shape ranges where the manual gives only an overview. In particular, check Classic LFO transport starts, Random's reset/seed behaviour, ADSR/AHDSR pre-delay choices, and whether every smoothing option described for Steps is shared by ParSeq-8.
6. Which sources do working musicians actually reach for most in plug-in-heavy live racks? The report's stars reflect examples and tutorials. A small set of real rack patches would help order the second release.

[download]: https://www.bitwig.com/download/
[whatsNew]: https://www.bitwig.com/whats-new/
[beta]: https://downloads.bitwig.com/6.2%20Beta%201/Release-Notes-6.2-Beta-1.html
[v60]: https://downloads.bitwig.com/6.0/Release-Notes-6.0.html
[v61]: https://downloads.bitwig.com/6.1/Release-Notes-6.1.html
[v50]: https://downloads.bitwig.com/5.0.5/Release-Notes-5.0.5.html
[v51]: https://downloads.bitwig.com/5.1.5/Release-Notes-5.1.5.html
[manual]: https://www.bitwig.com/media/bitwig_userguide/pdf/Bitwig_Studio_User_Guide_English_XfuP7Nz.pdf
[features]: https://www.bitwig.com/feature-list/
[formats]: https://www.bitwig.com/modern-foundations/
[devices]: https://www.bitwig.com/userguide/latest/introduction_to_devices/
[plugins]: https://www.bitwig.com/userguide/latest/vst_plug-ins/
[nest]: https://www.bitwig.com/userguide/latest/advanced_device_concepts/
[unified]: https://www.bitwig.com/userguide/latest/the_unified_modulation_system/
[mods]: https://www.bitwig.com/userguide/latest/modulator/
[remotes]: https://www.bitwig.com/userguide/latest/midi_controllers/
[automation]: https://www.bitwig.com/userguide/latest/automation/
[autoEditor]: https://www.bitwig.com/userguide/latest/the_automation_editor_panel/
[intro]: https://www.bitwig.com/learnings/an-introduction-to-modulators-45/
[feedback]: https://www.bitwig.com/learnings/modular-concepts-lets-build-an-everything-42/
[clapStory]: https://www.bitwig.com/stories/clap-the-new-audio-plugin-standard-201/
[clapParams]: https://github.com/free-audio/clap/blob/main/include/clap/ext/params.h
[clapEvents]: https://github.com/free-audio/clap/blob/main/include/clap/events.h
[clapRemote]: https://github.com/free-audio/clap/blob/main/include/clap/ext/remote-controls.h
[vstParams]: https://steinbergmedia.github.io/vst3_dev_portal/pages/Technical%2BDocumentation/Parameters%2BAutomation/Index.html
[vstQueue]: https://steinbergmedia.github.io/vst3_doc/vstinterfaces/classSteinberg_1_1Vst_1_1IParamValueQueue.html
[vstNote]: https://steinbergmedia.github.io/vst3_dev_portal/pages/Technical%2BDocumentation/Change%2BHistory/3.5.0/INoteExpressionController.html
[lfo]: https://w.atwiki.jp/bitwig/pages/187.html
[beat]: https://polarity.me/posts/bitwig-guides/2022-05-02-beat-lfo-bitwig-modulator-guide/
[classic]: https://polarity.me/posts/bitwig-guides/2022-04-22-classic-lfo-bitwig-modulator-guide/
[random]: https://polarity.me/posts/bitwig-guides/2022-08-02-random-bitwig-modulator-guide/
[steps]: https://polarity.me/posts/bitwig-guides/2022-08-08-steps-bitwig-modulator-guide/
[wavetable]: https://polarity.me/posts/bitwig-guides/2023-04-11-wavetable-lfo-bitwig-modulator-guide/
[hierarchy]: https://polarity.me/posts/bitwig-guides/2022-04-12-the-modulation-system-bitwig-modulator-guide/
[polarity]: https://polarity.me/topics/bitwig-modulators/
[noteSide]: https://polarity.me/topics/note-sidechain/
[reactive]: https://polarity.me/posts/polarity-music/2024-02-21-reactive-modulation-in-bitwig/
[review]: https://www.musicradar.com/music-tech/daws/bitwig-studio-6-review
[kvr]: https://www.kvraudio.com/forum/viewtopic.php?start=15&t=605116
[kvrDiscovery]: https://www.kvraudio.com/forum/viewtopic.php?p=8128487
