# Research: the user's own pictures in Milkdrop presets

A desktop music player shows Milkdrop visuals with Butterchurn (WebGL) and has a simple screen
that writes `.milk` files. We want people to add their own picture (PNG, JPG or SVG) to a visual
they make: a logo in the middle, a picture that repeats, or one that melts into the trails.

Use web search, at most about 10 searches. Prefer primary sources: the MilkDrop 2 preset
authoring guide, projectM's source and docs, Butterchurn's source, MilkDrop 3's docs. Answer:

1. How does a `.milk` file use a picture from disk? Give the exact shader syntax (`sampler_name`,
   `texsize_name`, the `fw_`/`fc_`/`pw_`/`pc_` prefixes, `rand00`), where the file must be, how
   names are matched, and which file types work. Can a picture be embedded in the file itself?
2. Is transparency kept? Is SVG supported anywhere?
3. Can custom shapes (`textured=1`) show a picture from disk, in MilkDrop 2, MilkDrop 3 or projectM?
4. How does Butterchurn take extra pictures (`loadExtraImages`), and what are its limits?
5. What do MilkDrop 2, MilkDrop 3 and projectM do when the picture is missing?
6. The usual shader tricks for a picture: centred with the right proportions, pulsing with the
   bass, spinning, tiled, and fed into the warp shader so it leaves trails. Short HLSL examples
   you wrote yourself.
7. Safe handling of an SVG somebody else made: turning it into a bitmap, and what to avoid.

Write `REPORT.md`, at most 900 words, plain English, with a source link for each fact. Say what
you couldn't confirm. Don't install anything or write outside this folder.
