# What makes MilkDrop presets look spectacular

## Techniques and trade-offs

The named authors are prolific, but the public catalog mainly provides credits and titles, not an indexed technical breakdown of each person’s “signature” effects. The mechanisms below are therefore described as MilkDrop techniques found in the authoring documentation and community practice; assigning any one to a named author without inspecting a specific credited preset would overstate the evidence. The catalog confirms authors including Aderrasi, Eo.S., Geiss, Rovastar, Shifter, Unchained, Zylot, and fiShbRaiN. [MilkDrop preset catalog](https://milkdrop.org/presets/)

Cost and flash-risk ratings are my practical estimates, not claims made by the sources. “Cheap” assumes restrained parameters and a typical modern GPU; resolution, shader model, mesh density, and repetition matter.

| Technique, how it works, and where it lives | GPU cost | Flash risk |
|---|---|---|
| **Reaction-diffusion / liquid feedback.** Repeatedly distort, blur, color, and feed the last frame back into itself to make patterns grow and curl. The persistent recurrence belongs in the **warp shader** (with movement from per-vertex equations); simple feedback is cheap, while multi-sample shader variants are medium/heavy. | Medium–heavy | Medium; high if gain or contrast jumps |
| **Fake 3D lighting: emboss, bump, reflections.** Sample neighboring pixels or blur levels, estimate a brightness gradient, then shade as if a light hits a raised surface; use reflected/blurred samples for sheen. This belongs in the **composite shader**, with blur-gradient methods using `GetBlur1–3`. | Medium | Low–medium |
| **Tunnels / projected 3D.** Map screen coordinates into polar or perspective coordinates, then use radius, angle, and time to sample the prior image as if looking down a tunnel; elaborate raymarch-like distance fields add many per-pixel steps. Put coordinate warping in the **warp shader** and final lighting in **composite**. | Simple projection: cheap; raymarching: heavy | Medium–high |
| **Fractal feedback (Julia, Mandelbrot, IFS).** Iterate a point through a nonlinear transform and color by escape/iteration, or repeatedly transform and stamp the prior frame for an IFS-like image. Use **composite shader** for direct iteration or **textured custom shapes / warp shader** for feedback fractals. | Heavy for many iterations; feedback stamping medium | Low–medium |
| **Glow and bloom.** Add broad blurred color back over the image, often thresholding bright areas first. This is a short **composite shader** using the precomputed blur samplers. | Cheap–medium | Low; medium with audio-driven exposure |
| **Edge detection.** Compare luminance at nearby UVs and brighten strong differences to outline forms. Put the neighbor samples and threshold in the **composite shader**. | Medium | Low |
| **Fluid-like flow.** A smooth vector field bends UV coordinates over time, often mixing radial and swirling terms; the feedback makes the flow feel viscous. Put the field in **warp shader** or per-vertex equations. | Cheap–medium | Medium if flow speed changes sharply |
| **3D custom waves and shapes.** Bend audio samples into ribbons, rings, or meshes; move/color vertices or polygon instances with audio and time. These are **custom wave/shape equations** (per-point/per-frame); textured shapes can carry the prior frame. | Cheap–medium; many instances cost more | Low–medium |
| **Palette mapping.** Turn brightness or a procedural coordinate into a color lookup, often through a 1D-like strip or quantized bands. Apply it in the **composite shader**; a few arithmetic bands are cheap, a texture lookup adds little. | Cheap | Low |

MilkDrop’s guide confirms that warp effects persist through the frame-to-frame feedback loop, while composite effects only affect the displayed frame. It also documents blur samplers, noise textures, and textured shapes capable of realtime hardware fractals. [Preset authoring guide](https://milkdrop.org/resources/preset-authoring)

## Six high-impact, low-effort choices for a slider generator

Ranked by my estimate of visual payoff per implementation effort:

1. **Palette mapping** — a few sliders for palette, contrast, and cycling transform almost any base image.
2. **Glow/bloom** — one blur-based composite pass gives immediate polish and responds cleanly to a strength slider.
3. **Fluid-like flow** — a small number of flow amplitude/speed/twist controls produce strong motion without complex geometry.
4. **Projected tunnel** — radius, twist, depth, and speed sliders create a recognizable scene from a compact coordinate transform.
5. **Custom wave ribbons/rings** — shape, thickness, color, and audio-reactivity are intuitive controls with strong foreground impact.
6. **Emboss/bump lighting** — light direction, depth, and gloss can make existing feedback look dimensional with a small shader.

These rankings are synthesis, not a source’s measured benchmark. For safety, constrain fast controls and peak brightness: per-frame equations can animate parameters, and MilkDrop exposes immediate and attenuated audio values, so an unconstrained mapping can produce abrupt luminance changes. [Preset authoring guide](https://milkdrop.org/resources/preset-authoring)

## Reuse and licences

Sources do not establish a blanket permission to reuse preset code. The projectM preset collection says most presets were published without a specific license, that authors theoretically retain copyright, and then expresses its own assumption that long-free circulation makes them public domain. That assumption is not a license grant from each author. [projectM preset license note](https://github.com/projectM-visualizer/presets-cream-of-the-crop/blob/master/LICENSE.md)

The current MilkDrop 2 Web page likewise says community presets may have their own terms and asks users to preserve author/remix credits and respect supplied terms. [MilkDrop 2 Web](https://www.geisswerks.com/milkdrop2web/index.html) For a generator, the sound course is to write original equations and shader code, keep attribution if studying a preset, and obtain direct permission or a clear license before copying substantial preset code or redistributing an adaptation. Whether a short mathematical idea or recognizable preset structure is protected is not clarified by these sources; check local law or obtain permission for commercial distribution.
