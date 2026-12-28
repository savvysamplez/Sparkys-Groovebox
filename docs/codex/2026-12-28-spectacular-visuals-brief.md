# Research: what makes the best Milkdrop presets look spectacular

Use a little web search (at most 6 searches, at most 8 pages opened). Write `REPORT.md` in this folder, under 900 words, plain English, with source links.

Milkdrop 2 presets (.milk) have: per-frame and per-vertex equations, custom waves, custom shapes, a warp shader and a composite shader (HLSL ps_2/ps_3), blur textures (sampler_blur1-3), noise textures, and a feedback loop.

Answer:
1. Which techniques do well-known authors (Flexi, Geiss, martin, Rovastar, Aderrasi, Zylot, Stahlregen, Eo.S., shifter, ORB, cope, amandio c, Unchained, fiShbRaiN) use for their most striking looks? Name the technique, how it works in 2-3 sentences, and in which part of the preset it lives. Cover at least: reaction-diffusion / liquid feedback, fake 3D lighting from blur gradients (emboss, bump, reflections), tunnels and raymarched or projected 3D, fractal feedback (Julia, Mandelbrot, IFS), glow and bloom, edge detection, fluid-like flow, 3D custom waves and shapes, palette mapping.
2. For each: is it usually cheap or heavy for a graphics card, and does it carry a risk of rapid flashing?
3. Which 6 give the most visual impact for the least work, for a generator that writes .milk files from sliders? Rank them and say why.
4. Licences: may preset code be reused, or should we write our own? Say what is actually stated by sources, and what is unclear.

Say clearly where something is your own knowledge and not from a source. Do not copy preset code.
