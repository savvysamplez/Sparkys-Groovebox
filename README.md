# Sparkys Groovebox

A Windows music player that beat matches songs as it goes. It works offline, and
installs from one `setup.exe`.

![The player](mockup.png)

- Drop in folders of songs, with folders inside them. They show straight away.
- Songs you play or load on a deck have their beats found as they're needed. For all of them at once, press **BPM**
  above the song list, and press it again to stop. Or select some, right-click and choose **Find BPMs**. To have every new song done without asking, turn on
  **Find BPMs by itself** in the DJ tab of Options. The results are kept, so only new and changed songs are ever done again.
- **Filter**, above the song list, shows only the songs of some lengths or BPMs, or the ones that can't play. **Remove**
  beside it takes everything it's showing out of the library, such as all the samples under 10 seconds that came with a
  folder. It asks first, and no files are deleted.
  **Save** keeps a filter in the list on the left, to use again. Right-click it there to rename or delete it.
- When you add a folder, files under 10 seconds are left out. **Leave out short files** in Options changes how short, or
  keeps them all. A file you add by itself always stays.
- Right-click a song to **Open in the Sampler** (up to 2 minutes long, and always as a copy), to **Show in folder**, or to
  go to another list it's in.
- **Remove duplicates** finds every song you have more than once and takes the extra ones out, with one question for
  all of them. You can look through them first, and click a song to keep or remove it. Its button is above the song
  list, and it's in Options and on right-click for songs and lists too. One of each always stays, and no files are deleted.
- Each song mixes into the next. **Mix now** brings the next mix forward, and **Skip**
  changes song at once.
- Your own lists, search, sorting, and a queue you can drag into order.
- Shuffle that favours close tempos and matching keys, repeat, volume, an equaliser with 5 bands or 18, and media keys.
- **Move the fade** between two songs by dragging the middle of it, or stretch it by dragging
  either end. **Reset** lets the Groovebox choose again. If the tempos are too far apart to
  match, stretching the fade turns the echo into an ordinary fade.
- **Drag a song** from the list, or a file from a folder, on to the deck that's playing to
  play it now, or on to the other deck to play it next.
- **DJ**, the tab beside **Auto mix** above the queue, gives you two decks and a mixer to work by hand. The song
  that's playing stays on its deck. Drag another on to the other deck, press **Sync** to put its beats in step,
  then **Play**, and slide the crossfader across. **Auto mix** carries on from the louder deck.
- **Auto mix** shows the same decks working themselves: the records, tempo, bass knobs and crossfader all move with the mix.
  Play and Pause work, and **Play** on the other deck starts mixing into it. Press **DJ** at any time to take over: the song
  stays on its deck.
- **Options** has a section for **Auto mix**: what plays next, how songs mix (beat matched, a plain fade or back to back) and for
  how long, the most time each song gets, keeping two singers apart, and more. To choose where a song comes in or goes out,
  right-click the small wave on its deck. That's remembered for every mix.
- On a deck, drag the wave or turn the record to move the song, or hold **-** and **+** to nudge it.
  **Cue** marks a place while the song is stopped. Hold it to play from there, and let go to go back.
  **Key lock** keeps the notes the same when the tempo changes.
- **Hot cues** are the eight numbered buttons on each deck. Press one to mark a place, and press it again to jump back there.
  They're kept with the song. Right-click one to clear it. While the song is stopped, hold one to hear it from there.
- **Loop** goes round the number of beats beside it, and pressing it again carries on. **-** and **+** halve and double it, even
  while it's going round. For any other length, press **In** where it should start and **Out** where it should end.
- The small arrow on the decks' waves folds away the records and mixer, to make room below.
- The mixer has gain, high, mid and low for each deck. Press **High**, **Mid** or **Low** to cut that
  part out. Double-click a knob or slider to put it back in the middle.
- **Menu**, at the top, has the turntables, layouts, visuals and options.
- **Most buttons in the sampler are pictures.** Point at one, and its name pops up with what it does.
- **Turntables** (in the Menu) shows a record for each song. The arm starts at
  the outside edge and works its way in, and can be picked up and put down somewhere else.
  Songs take turns on the two, and can be dropped on either.
- **Zoom** in and out of the waveform with the mouse wheel, or the buttons beside it.
- **Make everything in a window bigger or smaller** with **Ctrl and the mouse wheel**, or **Ctrl** with **+** and **-**.
  **Ctrl+0** puts it back. Each window remembers its own.
- **Options** has a tab for each part: Groovebox, DJ, Sampler, Studio and Visuals. Search looks in all of them, **Changed** shows
  only what you've changed, and a right-click puts one back. More than 50 of them are for the DJ decks and mixer.
- **Options, then Groovebox**, chooses how it opens and closes, which speakers it plays through, which columns the song list has
  (key, date added, file type and folder too), how knobs turn, and more. **Files** there saves every option to a file, opens one,
  or puts them all back to how they started.
- **Choose your own keys** in Options, where each tab has a **Shortcuts** section. Start from the usual keys of Bitwig, Ableton Live,
  Reaper or Cubase if you know those, and change any you like. All of them are in [keyboard shortcuts](docs/keyboard-shortcuts.md).
- **Turn the mouse wheel over any knob or slider** to change it, and hold **Shift** to go slowly. **Double-click** one to put it back.
- **Grab** takes the last part of whatever just played, so there's no need to press record
  first. Drag the ends to the part you want, which catch on the beat when they're close to it, then repeat it, turn
  it round, fade it, or change its speed or volume. It works on your songs, and on your browser
  and other apps once **Other apps** at the top is switched on, or while listening to Windows.
- A **grid** over the sample shows its bars and beats, which the ends can snap to. **Grid** above it
  changes it to bars, half beats or quarter beats, or turns it off.
- Zoom in on a sample to cut it exactly. If the beats aren't quite right, drag the orange tab
  under one and they all move. The **left and right keys** move whatever
  was touched last, which turns blue. Hold **Shift** to go slowly, or **Ctrl** very slowly.
  Those work with the mouse too, dragging anywhere on the sample.
- The **part you clicked last is outlined in blue**, and a small "Space" tag shows which Play button
  the space bar works: the tune's, or the sample's or groove's in the sampler's or the studio's window,
  or the deck's you touched last in DJ.
- **Double-click along the top** of the songs, queue or equaliser, or on a turntable, to
  give it the whole window. Do it again, or press **Esc**, to go back.
- **Drag the small bars** between areas to make them bigger or smaller. Double-click a bar to put it
  back. The arrows beside Library and Queue fold them away.
- **The three pictures beside the Menu are the DJ, the Sampler and the Studio.** The DJ is always the main window,
  and the other two open in windows of their own. Samples can be dragged from one window to another.
- **The 18-band equaliser and the queue can have a window of their own too**, for another screen. The button is
  beside the one that makes them bigger. **Three screens**, in Layouts, puts the DJ, sampler and studio on one each.
- **Layouts** (in the Menu) has some ready to use, and Back to normal. **Save this layout** keeps
  your own under a name.
- **Sixteen pads**, in banks A and B, play what you've saved over the music. Click them, or press **1** to
  **8** for the bank that's lit up. With the **Keyboard** switch on, the letters play them too: **Q** to **I**
  are pads 1 to 8, and **A** to **K** are 9 to 16. They can wait for the next beat, cut each other off (**One at a time**),
  and go at the speed of the song that's playing (**Match tempo**).
- **Fill pads** cuts a sample up and puts the pieces on the pads: at the drum hits, into even parts, or
  wherever you've pressed **Cut here**. **Undo cuts** takes it back, and pads set to **Keep** are left alone.
- **Each pad** has its own pitch, volume, fades, reverse and repeat. Click a pad to see them, and
  double-click a slider or knob to put it back.
- **The sampler has four layouts** in the Layouts menu, with sliders or knobs, and a choice of colours.
- **Studio** is for making something new out of your samples. Drag them on to the tracks, where they
  catch on the beat and follow the tempo, or below the tracks for a new one. **Play**
  loops it while you change it, and **Finish** makes it a song in your library, or a new sample.
- **Tracks go in groups, and groups go in groups.** Drag a track's name on to another, press the folder on it, or pick
  several with Ctrl and a click and press **Ctrl+G**. A group's volume and mute work on everything in it, it folds away,
  and its tracks take its colour unless you give them their own with a right-click.
- **Drag the bottom edge of a track** to make it taller or shorter. If several are picked they all go, and Ctrl and a drag
  does every track. **Alt and +** or **Alt and -** do the same from the keyboard.
- **Every track has mute, solo and a meter** by its name, and one that's tall enough has pan as well. They're the same
  ones as in the mixer.
- **The studio has a mixer** along the bottom: a strip for each track and group in its own colour, with a fader, pan,
  mute, solo (the headphones), and knobs that send it to **A** (a reverb) and **B** (a delay). Click **Reverb** or **Delay** to
  change them. The **Master** has a light for when it's too loud, **Mono**, and **Dim**.
- **The mixer, the transport and the master go where you like.** Drag one by the dots at its top left to any side of the
  studio, or out of it for a window of its own. The transport can also go **on the mixer**, in its top row. The buttons over the tracks show them and put them away, and so does
  **Ctrl+M** for the mixer.
- **Play your own synths in the studio.** Press **+ Synth** in a track's rack, then the keyboard button over the tracks. All
  four rows of keys play notes, like two pianos, and **+** and **-** go up and down an octave. Press it again to have the
  usual shortcuts back.
- **Tracks and groups in the studio have a rack for your own plugins.** Click the plug on a track to show it, then **+ Synth** or
  **+ Effect**. Each plugin's own knobs show in the rack: turn them there, right-click one to put it on a page called
  **My knobs**, or press the window button for the plugin's own window. The arrow folds one to a strip with its name up the side, and the light
  turns it off. Drag them by the name into the order you want, and press **+** between two to add one there. **Side by side**
  makes a rack with several chains, and racks can go inside racks. **+ Modulator** turns their knobs for you: a wave goes up and
  down in time with the song, and one big knob turns several. Press **Map** on it, then drag on the knobs it should move. **Saved racks…** keeps one to use again. They're saved with
  the groove, Undo covers them, and finished songs have them in. The other tracks wait for them, so everything stays in time.
- **The studio has a metronome**, which can count you in, and bars of 3 to 7 beats: right-click the numbers along
  the top. **Double-click a sample** to open it in the sampler. It keeps a **safe copy** of unsaved work every
  5 minutes, under **Open**. Options, then Studio, changes all of those and about 30 more.
- **Drag from the sampler to the studio**: any of My samples, a pad (drag off its edge), or what you're cutting
  (the dotted button beside Save). If the studio isn't open, a **Studio** strip shows along the top while you drag.
  Let go on it, and the studio opens with the sample on a track.
  Samples aren't copied or converted: the studio plays the part you chose from the same file.
  What you make is called a groove, and **Save** keeps it to change later.
- **Snap to** in the studio chooses where samples can land: 1 bar, 1/2, 1/4 (a beat), 1/8, 1/16, 1/32, triplets, or anywhere.
  **Sample edges too**, in the same menu, lets samples catch on each other as well.
  Hold **Shift** or **Ctrl** while dragging to ignore both once. A line shows the bar and beat before you let go.
- **Trim a sample in the studio** by dragging either edge. Pull the right edge past the end and it goes round again.
- **Loop just a part**: drag along the thin strip over the bar numbers. Drag the blue bar's ends or its middle to change it,
  or double-click it to go round all of it again. **Finish** always saves the whole groove.
- **Pick several samples** with **Shift** and a click, or **Ctrl+A** for all of them. Then they move, copy and delete together.
- **When samples overlap on a track, the newest one plays.** Stripes show what's under it, which comes back when you
  move the top one away. To hear both, use two tracks.
- **Tracks have names**: click on one to change it. **Each sample has its own colour**, the same in the studio and in
  My samples. Right-click a sample to choose another.
- In the studio, **Delete** takes a sample off, **Ctrl+D** puts another after it, **Ctrl+Z** undoes
  and **Ctrl+Y** redoes, and the arrow keys move it. Shift and Ctrl go slowly, as they do in the sampler.
- **Click on a sample in the studio and press Ctrl+E to split it there.** The halves sound just as they did until
  you move one. **Ctrl+C**, **Ctrl+X** and **Ctrl+V** copy, cut and paste, at the dashed line where you last
  clicked. They're all in the right-click menu too.
- **Presets**, beside the bands, has nine standard settings such as Bass boost and Clear voices.
  **Save this one** keeps your own under a name.
- **18 bands**, under the equaliser, opens a bigger one for shaping the sound exactly. The five
  sliders and the eighteen each remember their own settings. Moving one of the eighteen takes the
  ones around it along: **Nearby** a little, **Wide** a lot, or **One** to move it by itself.
  The equaliser is only for the music. It isn't on the screen in the sampler or the studio, and what they
  play, and what you grab, go without it. Only a grab with **Effects** on has both.
- **Effects**, in the middle of the mixer, runs your own VST3 and CLAP plugins on your songs, and on other apps you
  play through the Groovebox. The sampler and the studio go without them, as tracks in the studio have their own. It opens in a window of its own, which
  stays in front of the decks unless you change that in Options. Pick one to add it and its own window opens. Drag them into the order you
  want, switch each on or off, and keep a set under a name with **Saved**. The list can be filtered by
  type and maker, and sorted by the day they were added. Plugins run separately, so if one crashes the
  music carries on. It's for effects, not instruments, and none come with the Groovebox.
- **Options** (in the Menu) has choices such as hiding the arm, and how much a grab
  takes: from 30 seconds to 2 minutes.
- **Size of writing and buttons**, in Options: they grow as you make a window bigger, so they're easy to
  read on a TV. Choose how much, or always have the size you like.
- **Theme**, at the top of Options, changes how the whole app looks. Pick one of seven, or make your own
  from three colours and three sliders: contrast, colour and corners. **Every colour** has the rest.
  Writing is kept easy to read. Save yours under a name, or open one that a friend has sent you.
- **Visualiser**, the kaleidoscope button at the top, opens a window of Milkdrop visuals that move to the music. There are 828
  built in, sorted into 13 categories. **Which visuals**, or a right-click, picks one of those, such as
  Fractal or Hypnotic, or shows them all. You can drop in your own `.milk` files too.
  A right-click also sets how long each one stays, from 30 seconds to the whole song.
- **Groovebox originals** are 110 of our own, all done up as a 90s rave, with lasers, kaleidoscopes
  and everything jumping to the beat: spaceships coming in to land, bouncing blocks and balls,
  a moon with teeth, a clock inside a clock, and 20 tunnels to fly down.
- **Groovebox fractals** are 20 more of ours that you fall into, deeper and deeper.
- **Right-click a visual** to make it a favourite, which can then come up more often. Options, then Visuals, has which kinds
  come up, how hard they move to the music, the picture, names and the window.
- **Make a visual** lets you build your own with sliders while the music plays. Start from
  a look, press **+** on others to work them in, or press **Surprise me**. It thinks up a
  name for you, and you can sort what you make into categories.
- Thirteen **effects** to turn on together, each with its own strength: Liquid, Currents,
  Fractal, Mandelbrot, Wormhole, Horizon, Globe, Glass, 3D light, Neon edges, Light rays,
  Clouds and Rainbow. There are nine kinds of fractal, and two can grow into each other.
- **Add a picture** (PNG, JPG or SVG) puts your own picture into a visual, so that it's
  mirrored and leaves trails like the rest of it, or sits on top like a logo.
- The arrows beside the picture hide the panels at the sides, to leave more room for it.
- **Maths**, under the picture, is for writing your own equations: a curve, how the picture
  moves, what happens every frame, and your own fractal formula, such as `z^2 + c`. It has
  six short lessons to try, says what's wrong in plain words, and shows the whole Milkdrop
  file behind any visual. The names are Milkdrop's own, so what you learn works elsewhere.
- **Online** opens music sites such as Spotify, TuneIn, YouTube and SoundCloud in a window of
  their own, where you sign in to your own account. You can add other sites too.
- **Listen to Windows** moves the visuals to whatever the PC is playing, such as a radio
  station in your web browser. Pause and Skip work on it too, if it allows them.
- If a beat was found slightly wrong, right-click the song and choose **Fix the beat**.

## Install it

You need 64-bit Windows 10 or 11, and about 35 MB of space.

1. On GitHub, open **Releases**, at the right of the project's front page, and choose the latest one.
2. Under **Assets**, download the file ending in `setup.exe`.
3. Run it. The app isn't signed, so Windows may say the publisher is unknown. Choose **More info**,
   then **Run anyway**.
4. Open **Sparkys Groovebox** from the Start menu.

To update, close the Groovebox and install the new one over it. Your songs, lists, samples, grooves
and visuals are kept. To remove it, use **Installed apps** in Windows Settings.

## Get started

1. Drop a folder of songs on the window, or press **Add folder**.
2. It opens on the two DJ decks. Double-click a song to put it on a free one, then press **Play**.
3. To have songs chosen and mixed for you, press the **Auto mix** tab above the queue and double-click a song. **Mix now** starts
   the next mix early. It opens next time with whichever of the two you used last.
4. **Sampler** and **Studio** are the pictures beside the **Menu** at the top. **Effects** is in the mixer, **Online** is in the list
   on the left, and **Visuals** is in the **Menu**.

To use your own plugins, open **Effects** in the mixer and choose one from the list. The first look takes a few
seconds. It finds 64-bit VST3 and CLAP effects in the usual Windows folders. The older VST2 kind
doesn't work. To use one on a film or TV app, also turn on **Play other apps through the Groovebox**
in **Options**.

## Good to know

- MP3, WAV, AIFF, FLAC, M4A (AAC and Apple Lossless), OGG, Opus, WMA, CAF, MP2, MKA, WavPack and Monkey's Audio (APE)
  files all open, as songs, in the sampler and in the studio. WMA needs Windows' own decoder, which its "N" editions
  only have once Microsoft's Media Feature Pack is added. Musepack, DSD and copy-protected files don't open.
- Songs longer than 20 minutes are listed but don't play, as whole songs are held in
  memory. Only the song playing and the next one, or those on the two DJ decks, are ever loaded.
- Finding beats takes about 3 seconds a song on a 2022 laptop when it keeps one steady tempo, as most electronic
  music does. It listens to a few short parts and works out the rest. Songs played by hand, or that change, are
  listened to all through, which takes 10 to 15 seconds. It carries on where it left off, and nothing has to wait
  for it: a song whose beats aren't known yet fades in and out instead.
- Visuals open in their own window, which can be dragged to another screen such as a TV.
  **F11**, **F** or a double-click fills that screen and goes back, **N** shows the next one,
  and a right-click or **F2** opens the options. Milkdrop files that can't be converted are skipped. MilkDrop 3's `.milk2`
  files aren't supported, and pictures that come with a pack aren't used.
- Maths can have its own window too, with the button at its top right, to have the writing
  on one screen and the picture on another. Ctrl with + and - changes the size of the writing.
- The visuals you make are `.milk` files in `My Visuals`, inside the folder the Groovebox is
  installed in (normally `%LOCALAPPDATA%\Sparkys Groovebox`), with a folder for each
  category. Updating or uninstalling leaves them alone. Files you put there yourself show
  up too. Deleted ones go to the Recycle Bin.
- A Milkdrop file only has the name of its picture. The pictures are PNG files in
  `My Visuals\Pictures`, so to share a visual that has one, send both files. Other Milkdrop
  players look for it in their own `textures` folder.
- Samples are WAV files in `My Samples`, beside `My Visuals`, with a folder for each category.
  WAV and other sound files of up to 2 minutes can be put there too.
- Grooves are in `My Grooves`, also beside `My Visuals`, with the songs you make from them. A groove
  only has the names of its samples, so deleting a sample leaves a gap in it. Grooves can be up
  to 5 minutes long, with as many tracks as your PC can play. What your plugins are set to is kept in the groove too.
- Racks that you save in the studio are `.grooverack` files in `My Racks`, also beside `My Visuals`. They have what
  the plugins are set to, but not the plugins, so another PC needs those too.
- Themes are small `.groovetheme` files in `My Themes`, also beside `My Visuals`. The turntables' metal and
  whatever is over a visual look the same in every theme.
- The last 2 minutes of sound are always kept in memory for Grab, which takes about 21 MB. They
  aren't saved unless you save them, and they go when the Groovebox closes.
- A grab from Windows has every sound the PC made in it, including pings. Some sites may block it,
  which gives silence. Many music services don't allow recording, so check before sharing one.
- Other apps, such as a browser or a TV app, can play **through** the Groovebox, so its volume and
  equaliser change them. Press **Other apps** at the top; the little green display beside it lights up
  while their sound is coming through. In Options each app has a switch of its
  own. Up to 6 can come through at once, and there's nothing else to install.
  - The sound comes out about a tenth of a second later than usual, so leave games switched off.
  - It works by turning the app down to almost nothing and playing a copy of it. Its own volume goes
    back when you turn this off, close the Groovebox or shut down the PC, and even if the Groovebox
    crashes. After a power cut, open the Groovebox if an app is silent, and it puts it right.
  - Films that Windows won't let be copied play as usual, and Options says so.
- Without that, music from online or from other apps can only be listened to: the volume and
  equaliser don't change it. The Groovebox listens to a copy of the sound on its
  way to the speakers, which is part of Windows, so there's nothing else to install. Nothing is
  saved unless you grab it. It stops by itself after 15 minutes of silence.
- Sites can't reach the player or your files. What they remember, such as who's signed in, is
  in `Online`, beside the library. **Sign out of all sites** deletes it. If a site won't let
  you sign in, the arrow beside it opens it in your web browser instead.
- The library is in `%LOCALAPPDATA%\com.savvysamplez.groovebox`. Your music files are
  never changed.

## How it works

| Part | Where |
| --- | --- |
| Reading songs, finding beats, mixing, equaliser | `src-tauri/engine` |
| Library, queue, choosing and loading the next song, sound output | `src-tauri/player` |
| Window and media keys | `src-tauri/src` |
| Moving the fade, and dragging songs on to the player | `src/fade.ts`, `src/Decks.tsx`, `src/Drag.tsx` |
| The decks and mixer while Auto mix works them | `src/automix.ts`, `src/AutoDecks.tsx` |
| Auto mix's options, and marking where songs mix | `src/AutoMixOptions.tsx`, `src/points.ts`, `src-tauri/player/src/choose.rs` |
| Hearing a song's key, and where someone is singing | `src-tauri/engine/src/ears.rs`, `docs/voices-model.py` |
| The turntables: how they move, and drawing them | `src/turntable.ts`, `src/Turntables.tsx` |
| The DJ decks and mixer | `src-tauri/engine/src/booth.rs`, `src-tauri/player/src/dj/booth.rs`, `src/mixer.ts`, `src/Booth.tsx` |
| Grabbing, cutting up and playing samples | `src-tauri/engine/src/grab.rs`, `snippet.rs` and `pads.rs`, `src-tauri/player/src/sampler.rs`, `src/Sampler.tsx` |
| The studio's mixer, transport and master | `src/desk.ts`, `src/MixerPanels.tsx`, `src/Docks.tsx`, `src-tauri/engine/src/console.rs` |
| Racks on the studio's tracks | `src/inserts.ts`, `src/movers.ts`, `src/RackPanel.tsx`, `src/TrackEffects.tsx`, `src-tauri/player/src/inserts.rs`, `src-tauri/player/src/moves.rs`, `src-tauri/engine/src/wires.rs` |
| The studio: where samples go, and playing them | `src/groove.ts`, `src/Studio.tsx`, `src-tauri/player/src/studio.rs`, `src-tauri/engine/src/score.rs` |
| The equaliser | `src-tauri/engine/src/eq.rs`, `src/Bands.tsx` |
| Areas of the window, and layouts | `src/layouts.ts`, `src/Area.tsx` and `src/Edge.tsx` |
| Themes: the sums, putting one on, and the panel | `src/theme.ts`, `src/themed.ts`, `src/ThemePanel.tsx` |
| Zooming in on a waveform | `src/span.ts`, `src/Zoom.tsx` |
| Listening to Windows, and the online page | `src-tauri/player/src/listen.rs`, `src-tauri/src/outside.rs`, `src/Online.tsx` |
| Playing other apps through the Groovebox | `src-tauri/player/src/cable.rs`, `src-tauri/engine/src/cable.rs` |
| Your own plugins | `src-tauri/player/src/rack.rs`, `src-tauri/engine/src/rack.rs`, `src/Effects.tsx`, `src/plugins.ts` |
| The screen | `src` |
| Visuals, and converting Milkdrop files | `src/show.ts`, `src/milk.ts` |
| Making a visual: the screen, and writing the Milkdrop file | `src/Creator.tsx`, `src/create.ts`, `src/pictures.ts` |
| Writing maths: the panel, reading and checking it, and the lessons | `src/MathsPanel.tsx`, `src/MathsWindow.tsx`, `src/maths.ts`, `src/lessons.ts` |

- Songs whose tempos are within the speed limit are beat matched. The next song's speed
  changes without its pitch changing, the bass swaps over halfway, and the next song
  then eases back to its own speed.
- Songs further apart echo out, fade or cut instead.

## Working on it

Needs Node 22, pnpm, [Rust](https://rustup.rs), Microsoft's C++ Build Tools, and
LLVM (`winget install LLVM.LLVM`).

```powershell
pnpm install
pnpm app
```

The tests make songs with drums at known times and measure how closely the mix lines
them up, then run the whole player on a folder of them, listening for gaps:

```powershell
pnpm test   # the screens' rules: grooves, groups, options, shortcuts, visuals and more
cd src-tauri
cargo test --release -p groovebox-engine -p groovebox-player
```
