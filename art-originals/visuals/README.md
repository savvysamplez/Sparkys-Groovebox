# The built-in visuals

`src/visuals` has a file for each category, and `src/builtIn.ts` lists them. Both are written by `pack.mjs`.

- **Groovebox originals** (110) and **Groovebox fractals** (20), made for this app. `tunnels.mjs` has the
  tunnels and `dives.mjs` the fractals you fall into. `worlds.mjs` has the 3D ones and `flats.mjs` the fractals and other
  maths. `build.mjs` turns them into visuals the player can show.
- **Classics**: the 51 that came with version 0.3.0.
- **The other ten** come from projectM's "Cream of the Crop" collection
  (<https://github.com/projectM-visualizer/presets-cream-of-the-crop>), chosen by Jason Fletcher, in its own categories.
  Ones that need a picture we don't have were left out, and so were rude names. The makers' names are in the
  visuals' own names. Most of Sparkle, and all of Supernova and Waveform, went in without being tested.

## The tester

`test` plays each visual to a made-up beat in a hidden browser, using the real graphics chip:

    node convert.mts <project> <collection> <folder>/candidates.json 100    # picks 100 from each category, evenly
    node build.mjs <folder>/own.json
    node test/test.mjs <folder>/candidates.json <folder>/part0.jsonl 0 160  # do it in parts
    node test/test.mjs <folder>/own.json <folder>/own1.jsonl 0 51 130 640
    node test/sheet.mjs <folder>/own.json <folder>/own1.jsonl sheet.png     # small pictures of them all
    node pack.mjs <folder>

`test.mjs` needs `butterchurn.js`, copied from `node_modules/butterchurn/dist`, in `test/page`. `pack.mjs` turns away any
that are broken, black, washed out, frozen, too heavy for a laptop, or that flash hard.

## How ours are drawn

A 3D scene is too much work to draw at full size, so it's drawn about 900 dots wide in a corner of the picture, moved
a hair each time, and mixed with the last one to smooth the edges. The second step spreads it over the screen and adds
the glow. That's why these fade into other visuals (`fade` in `src/show.ts`) and don't blend the usual way.
