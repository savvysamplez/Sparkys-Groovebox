# Colours: the plan

Asked for on 29 December 2026: choosing a colour scheme for the whole app, planned first so that it's clear how it
affects the icons. Later that day the owner added colours for tracks, groups and samples, as DAWs have: tied to the
samples, or chosen on their own. **Steps 1 to 4 are built, and haven't been tried in the app yet.** Pictures, each with a `.png` too:
`icons/2026-12-29-colour-schemes.html` and `icons/2026-12-29-studio-colours.html`.

There are two layers. The **theme** colours the app, and **your colours** mark your own things. They're kept
apart, but the theme tunes the second so that the two always go together.

## How it was before

- `src/styles.css` has seven named colours: ground, panel, line, ink, quiet, blue and orange. About 200 more are typed in
  where they're used, a hundred or so different ones, plus plain white and black.
- The waveforms, decks, turntables, knobs, meter and studio lines have theirs in the code (`Booth`, `Controls`,
  `Decks`, `Meter`, `Online`, `Studio`, `Turntables` and `Wave`).
- Orange means three things: the next song, a button that's on, and a warning. Those have to come apart.
- The icons are ready. They have no colours of their own, and take their button's.

## What a scheme is

Six colours, and the app works out the rest (edges, buttons, hover, tints) by mixing them:

| Name | For |
|---|---|
| Ground, panel | What's behind everything |
| Ink, quiet | Writing and icons, and the less important writing |
| Main | What's playing now, what's chosen, the lit area, the main button (Fill pads) |
| Second | The next song, whatever is switched on, the playhead |

**The same in every ready-made scheme:** red for deleting, the colour for warnings and the green meter. Delete and the meter can be changed under
Every colour. The metal of the turntables, the logo and the visuals stay as they are. The pads and tracks have your colours, below.

## How it affects the icons

| The button | The icon |
|---|---|
| Ordinary | Ink |
| Pointed at | Ink, on a lighter button |
| Switched on | Second, with a tint of it behind and an edge of it (B in the picture, agreed) |
| The main one | Ground, on a button filled with Main |
| Can't be used now | Ink at 40% |
| Deletes | Red |
| The pop-up | Ground on ink, so it stands out from everything |

- An icon never has a colour in its drawing, so one drawing does for every scheme.
- Icons have taken the place of switches with words, so "on" has to be plain without relying on colour alone. That's what the
  tint and the edge are for.
- Every pairing has to be readable: a contrast of at least 4.5 to 1. The six trial schemes were checked by script and pass.

## The schemes to start with

Groovebox (as it is today), Ember, Forest, Grape, Mono and High contrast. They're all dark. **Daylight**,
a light one, is now planned too: with a free choice of background, people will pick white, so it has to work. It means everything
drawn as a faint white over dark becomes a faint mix of the writing colour instead.

## Your colours: samples, tracks and groups

**Sixteen numbered colours**, the ones the pads have now. A track remembers "colour 6", not an exact shade, and each theme has its own
version of colour 6. So changing the theme never spoils a groove, and every one can be read in every theme.
This is what makes it different from the usual way, where tracks keep fixed colours that can clash with a new theme.

**Tied together or not.** The studio has a choice, **Colour by: Sample or Track**.
- **By sample:** a sound looks the same on its pad, in My samples, in the wave and in the studio.
- **By track:** everything on a track matches. A track without a colour takes that of the first sample put on it.
- Either way, any one piece can be given its own. **Follow the sample** (or track) puts it back.

**Which wins:** the piece's own, then its sample's or its track's, then its category's or its group's, then the theme's main colour.

- **A category** (Drums, Loops, Voices, Sounds) can have a colour, so new samples come coloured already.
- The sampler's Colours choice gains **From the samples**, beside Multi and the single colours.
- **Choosing one:** right-click anything, and the same small box of sixteen comes up.
- **Always with something else:** names stay on the pieces and tracks, for anyone who can't tell two colours apart.
- **Where it's kept:** tracks, groups and pieces in the groove's own file. Samples and categories in the app's
  settings, by file, so that the user's own sound files aren't changed. It has to follow when a sample is renamed or moved.
  Old grooves without colours open as they do now.

**Groups are new.** The studio has up to eight tracks, with numbers and no names. It would need track names, and then
groups: tracks next to each other with a name and a colour, that fold away and mute together. A volume for
the whole group needs work in the engine.

## What Reaper does

Looked at on 29 December 2026 (version 7.86, from November 2026, so it's old but kept up to date). Only for how it works: nothing
of its is copied.
- Its default theme is 1,435 small pictures and 382 colour and drawing settings. Very flexible, but slow work to make one, and
  each has to be drawn again for bigger screens. Ours is six colours and SVG icons.
- Tracks, items and takes can each have a colour, with settings for which shows. Good idea, and it's in the list above, with fewer choices.
- An add-on colours tracks by their names. Ours does the same job with categories.

## The Theme panel

The owner, 29 December 2026: "I also want a simple to use theming panel building in our options... I want this whole app to be easily
customisable." Bitwig having no themes, and people having to work around it, is what to avoid. Picture:
`icons/2026-12-29-theme-panel.html`. **The owner said "build it" the same day.**

1. **Choose one:** small pictures of each theme, the user's own among them. One click, and the whole app changes.
2. **Make it yours:** background, main colour and second colour, then Contrast, Colour and Corners sliders. The app changes as they move.
3. **Every colour,** folded away: panels, writing, edges, buttons, waves, playhead, delete, meter and the sixteen.

- Along the top: undo, Surprise me, save by name, and open. A theme is one small file, so it can be shared.
- Writing that would be hard to read is nudged until it isn't, in the three main choices. Under Every colour it's
  the user's choice, with a warning beside it.
- A ready-made theme is never changed. Changing one starts a copy.

## Steps

1. **The icons and pop-ups** in the sampler, and the Menu button. *In the code on 29 December 2026, not tried in the app. The
   Menu and Theme icons were approved the same day (`icons/2026-12-29-top-bar.html`).*
2. **Name every colour.** *Built on 29 December 2026.* There are 40 names, not twenty, all worked out from the theme in
   `src/theme.ts`. In the Groovebox theme no colour moved by more than 18 out of 255, and most by 6 or less.
3. **The drawn parts** read the same names, and are drawn again when the theme changes. So do the visuals' and
   maths windows, which are windows of their own.
4. **The Theme panel,** with the ready-made themes, your own, and saving and sharing them. *Steps 3 and 4 were built on
   29 December 2026.* Themes are `.groovetheme` files in `My Themes`, as `.theme` belongs to Windows. A test makes 2,000
   themes at random and checks that all of them can be read.
5. **Colours for samples and tracks:** the box of sixteen, Colour by, categories, and From the samples on the pads.
   *Partly built on 29 December 2026: each sample's colour in the studio and in My samples, the box of sixteen on
   right-click, and a track's stripe from its first sample. Pads keep their own colours for now. Colour by and categories aren't built.*
6. **Track names and groups** in the studio. *Names were built on 29 December 2026. Groups weren't.* The biggest one, as it's a new feature as well as a colour. Needs its own yes.

## Decided, 29 December 2026

The owner said "go for it" to these: a switched-on icon looks like B; all six themes stay; the studio starts with Colour by Sample; sixteen
colours are enough. A saved layout doesn't bring its theme along (recommended, and not objected to).

A later idea: make a theme from a picture, such as a song's cover.
