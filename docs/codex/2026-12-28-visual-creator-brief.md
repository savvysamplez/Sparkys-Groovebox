# Research: a simple Milkdrop visual creator for people who know nothing about Milkdrop

A Windows desktop music player (web technology for its screen, works offline) already shows
Milkdrop visuals with the Butterchurn library (WebGL2) and can read `.milk` files. We want to
add a creator so a complete beginner can make their own visual, see it move to the music as
they change it, save it, and export it as a `.milk` file that other Milkdrop players open.

Keep this job small: at most about 12 web searches or page reads. Prefer primary sources
(the MilkDrop preset authoring guide by Ryan Geiss, the Butterchurn source, the projectM
source and docs, the MilkDrop 3 docs). Don't install or download anything, and write only in
this folder. Don't write app code.

Write `REPORT.md`, at most 1,500 words, in plain English, answering:

1. How a Milkdrop visual is made: the parts (feedback/decay, motion, waveform, custom shapes
   and waves, borders, per-frame and per-pixel equations, warp and composite shaders), and
   which parts give the most visible result for the least effort.
2. How people make them today: the tools that exist (MilkDrop's own menu, MilkDrop 3,
   projectM editors, web editors, NestDrop and so on), what each does well, and what beginners
   find hard. Mention mixing two presets ("mash-up") and random changes ("mutate").
3. The 12 to 16 settings best shown as sliders or choices to a beginner. A table: plain name,
   the real `.milk` setting name, sensible range, default, what it does on screen. Say which
   settings can follow bass, mids or treble, with a one-line example equation for each.
4. The `.milk` file format needed to export: header lines, version numbers, line naming
   (`per_frame_1=`, `shapecode_0_...`, `wavecode_0_...`), number format, what MilkDrop 2 and
   projectM need to open it, and known differences in Butterchurn.
5. Eight simple starting recipes (such as tunnel, kaleidoscope, slow smoke, starfield), each
   with the few settings or equations that make it. Mark anything you haven't verified.
6. Licence and credit points when a user remixes someone else's preset.
7. Safety: practical ways to limit fast flashing, with the commonly cited threshold.

Give a source link beside each important claim, and say plainly what you could not confirm.
End with your recommended smallest useful first version, in 10 lines or fewer.
