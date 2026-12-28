# Research: a simple MilkDrop visual creator for beginners

Sources are linked beside important claims. Suggested control ranges are conservative UI starting points, not engine limits. Defaults vary by preset; these are template defaults.

## 1. What makes a MilkDrop visual

A preset repeatedly samples and transforms its previous frame. **Decay** controls how long old marks remain; **motion** (zoom, rotation, warp, horizontal/vertical shift) moves them so feedback becomes tunnels, swirls, or drifting smoke. The default waveform draws the audio signal or spectrum. Borders frame the image. Custom waves draw audio-driven curves; custom shapes draw polygons and can repeat as instances. Per-frame equations run once per frame, per-pixel equations modify motion across the mesh, and wave/shape equations control their own elements. MilkDrop 2 adds a **warp shader** for transforming the previous image and a **composite shader** for final color/effects. ([Ryan Geiss authoring guide](https://www.geisswerks.com/milkdrop/milkdrop_preset_authoring.html); [beginner guide](https://milkdrop.org/resources/beginners-guide))

Most visible payoff per unit effort: start with decay, zoom, rotation, warp, waveform type/size/color, and one bass-reactive equation. Then add a border or a single repeated shape. Shaders are powerful but require code and portability testing; many presets look distinctive without them. ([beginner guide](https://milkdrop.org/resources/beginners-guide); [Geiss guide](https://www.geisswerks.com/milkdrop/milkdrop_preset_authoring.html))

## 2. How people make presets today

- **MilkDrop’s M menu** edits live and saves .milk; equations and shader editors are available for advanced work. Beginners get instant feedback, but the large menu and math/code make cause and effect hard to understand. ([Geiss guide](https://www.geisswerks.com/milkdrop/milkdrop_preset_authoring.html))
- **MilkDrop 3 / MilkPanel** adds accessible color/effect/wave controls and can create a two-preset .milk2 mash-up without code; it also supports shader and sprite editing. Mash-ups are fun, but combinations can be unpredictable and .milk2 is not a portable single .milk. Mutate can reload a mash-up with new random values; treat it as variation, not deliberate editing. ([MilkDrop 3 README](https://github.com/milkdrop2077/MilkDrop3))
- **projectM** is a cross-platform MilkDrop-compatible renderer and preset ecosystem. Useful for playback and testing; the library itself is not a beginner authoring interface, and compatibility is not exact for every edge case. ([projectM README](https://github.com/projectM-visualizer/projectm))
- **Web editors/playgrounds** can give low-friction live preview. MilkDrop.org provides a browser playground and authoring material, but a browser preview does not prove identical rendering on every engine. ([MilkDrop.org](https://milkdrop.org/resources/preset-authoring); [Butterchurn](https://github.com/jberg/butterchurn))
- **NestDrop** targets live VJ performance: libraries, queues, previews, transitions, and overlays. Its manual says it does not provide preset authoring; users edit/mash up elsewhere. ([NestDrop manual](https://www.nestimmersion.ca/assets/_nestdrop_user_manual_V2.pdf))
- Plain text editors remain common for advanced equations and shaders. They expose the format but provide little immediate help or guardrails.

A beginner creator should offer controlled **mash-up** (combine safe categories, preview, save as new) and **mutate** (bounded random variation with undo/seed), both optional.

## 3. Suggested beginner controls

| Plain name | .milk setting | UI range; starter default | Screen effect |
|---|---|---:|---|
| Trail length | fDecay | 0.90–0.98; 0.94 | Higher keeps feedback longer; near 1 can wash out. |
| Zoom | zoom | 0.96–1.06; 1.00 | Below 1 pulls back; above 1 pushes in. |
| Turn | rot | −0.03–0.03; 0 | Rotates feedback over time. |
| Ripple | warp | 0–0.08; 0.01 | Adds distortion/motion; use gently. |
| Perspective | fZoomExponent | 0.5–2; 1 | Changes how zoom varies from center to edge. |
| Wave style | nWaveMode | choices 0–7; 0 | Chooses built-in waveform; mode behavior can differ by engine. |
| Wave size | fWaveScale | 0.5–2; 1.0 | Enlarges/shrinks waveform. |
| Wave visibility | fWaveAlpha | 0–1.5; 0.8 | Controls waveform strength; high values may brighten. |
| Wave smoothing | fWaveSmoothing | 0–1; 0.6 | Softens waveform movement. |
| Wave color | wave_r, wave_g, wave_b | each 0–1; 0.65 | RGB color of default wave. |
| Wave position X | wave_x | 0.2–0.8; 0.5 | Moves wave horizontally. |
| Wave position Y | wave_y | 0.2–0.8; 0.5 | Moves wave vertically. |
| Outer border | ob_size | 0–0.15; 0.02 | Thickness of outside frame. |
| Border visibility | ob_a | 0–1; 0.25 | Opacity of outer border. |

These ranges/defaults are UI choices informed by the authoring guides, not universal .milk defaults. Decay is called “sustain” in the menu. ([beginner guide](https://milkdrop.org/resources/beginners-guide))

Audio variables are normalized roughly around 1; attenuated forms move more smoothly. Keep the slider as a base and append a small safe equation:

- Bass: zoom = zoom + 0.02*(bass-1);
- Mids: rot = rot + 0.003*(mid-1);
- Treble: wave_alpha = 0.7 + 0.2*(treb_att-1);

Clamp/limit user-facing amounts so loud input cannot cause runaway motion. ([Geiss guide](https://www.geisswerks.com/milkdrop/milkdrop_preset_authoring.html))

## 4. Exporting .milk

A .milk is plain text with one key=value pair per line. A practical MilkDrop 2 header is:

    MILKDROP_PRESET_VERSION=201
    PSVERSION=2
    PSVERSION_WARP=2
    PSVERSION_COMP=2
    [preset00]
    fRating=3.000
    fDecay=0.940
    zoom=1.000

Version 201 is commonly written by MilkDrop; shader version 0 selects the classic fixed-function stage, positive values enable shader blocks. Version 200 uses PSVERSION; 201-style presets can specify PSVERSION_WARP and PSVERSION_COMP. [preset00] is legacy but worth retaining. Use decimal numbers with a dot, finite values, no spaces before =, and consistent decimal precision. ([format anatomy](https://projectm-android.neerdael.nl/authoring/milk-format/))

Code is stored in numbered lines: per_frame_1=..., per_pixel_1=...; shader lines use warp_1=..., comp_1=.... Custom settings use shapecode_0_... and wavecode_0_...; code-line spellings differ: e.g. shape_0_per_frame1, wave_0_per_point1 (no underscore before final number). Keep numbering continuous because readers stop at the first gap. ([format anatomy](https://projectm-android.neerdael.nl/authoring/milk-format/))

For broad compatibility, export a single .milk, use conservative MilkDrop 2 shader versions (or no shaders), avoid external texture dependencies, keep equations simple and numbered continuously, and open-test in MilkDrop 2 and projectM. MilkDrop 3 supports standard presets and has its own .milk2 two-preset format. ([MilkDrop 3 README](https://github.com/milkdrop2077/MilkDrop3); [projectM README](https://github.com/projectM-visualizer/projectm))

Butterchurn is a WebGL2 reimplementation; its API loads preset objects, and a separate converter translates .milk text to Butterchurn JSON. Do not assume pixel-identical parity: shader/legacy parser details and external textures can differ. The exact unsupported-feature list for the target Butterchurn version was not confirmed. ([Butterchurn README](https://github.com/jberg/butterchurn); [converter](https://github.com/jberg/milkdrop-preset-converter))

## 5. Eight starting recipes

These are recipe sketches, not visually verified renders. Kaleidoscope/starfield require details dependent on shaders or custom geometry, so those are explicitly marked.

1. **Soft tunnel** — fDecay=0.95, zoom=1.01, rot=0.001; per_frame_1=zoom=zoom+0.003*(bass_att-1);
2. **Kaleidoscope** — fDecay=0.93, warp=0.03, rot=0.002; mirrored composite shader needed for true symmetry (not verified).
3. **Slow smoke** — fDecay=0.96, zoom=0.998, rot=-0.001, warp=0.01; slowly cycle colors in per-frame code.
4. **Starfield** — fDecay=0.92, zoom=1.015, rot=0; convincing stars need repeated custom points or a shader (not verified).
5. **Bass bloom** — fDecay=0.93, bright default wave; per_frame_1=wave_scale=1+0.15*(bass_att-1);
6. **Treble halo** — spectrum wave, fWaveAlpha=0.8; per_frame_1=wave_r=0.5+0.3*(treb_att-1); clamp color in production.
7. **Orbit rings** — enable a custom shape, shapecode_0_sides=40 and shapecode_0_num_inst=3; animate angle/size in shape code (exact code not verified).
8. **Framed pulse** — ob_size=0.04, ob_a=0.4, fDecay=0.94; per_frame_1=ob_a=0.2+0.2*(mid_att-1);

## 6. Remix credit and licensing

Keep the original author’s name/title where possible, label the new work “remix” or “edit,” add your name and a short change note, and preserve any license/readme supplied with the preset or textures. Check terms before redistribution; credit alone does not grant permission. Do not bundle textures unless their terms allow it. The community commonly identifies multiple authors in remix titles, but I could not confirm one universal license for community .milk files. Butterchurn’s MIT license covers Butterchurn software, not automatically the presets it loads. ([NestDrop manual](https://www.nestimmersion.ca/assets/_nestdrop_user_manual_V2.pdf); [Butterchurn license](https://github.com/jberg/butterchurn))

## 7. Flashing safety

Offer a reduced-flashing mode that avoids hard full-screen black/white or saturated-red alternation, disables strobe-like mutation, and limits sudden whole-screen brightness/color changes. Prefer slow fades and small/local pulses. A commonly cited WCAG threshold is no more than **three flashes in any one-second period**, unless the flash is below the defined size/brightness thresholds; this is not a guarantee for every viewer. ([W3C WCAG understanding](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold))

## Recommended smallest useful first version

1. Start from a small set of original bundled templates.
2. Offer 12 controls from the table, with safe bounds and reset.
3. Preview live against current audio; show undo and before/after.
4. Add three audio-reactive toggles: bass, mids, treble.
5. Let users save named drafts and export single .milk.
6. Validate numbering, numeric values, and shader version at export.
7. Warn when external assets or unsupported shader features are used.
8. Include reduced-flashing mode and conservative defaults.
9. Include recipe presets as one-click starting points.
10. Defer mash-up/mutate and shader editing until the core loop works.

