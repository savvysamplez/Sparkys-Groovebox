# Sparkys Groovebox

A Windows music player that beat matches songs as it goes. It works offline, and
installs from one `setup.exe`.

![The player](mockup.png)

- Drop in folders of songs, with folders inside them. They show straight away.
- Beats are found in the background, songs that are playing or queued first. The
  results are kept, so only new and changed songs are ever done again.
- Each song mixes into the next. **Mix now** brings the next mix forward, and **Skip**
  changes song at once.
- Your own lists, search, sorting, and a queue you can drag into order.
- Shuffle that favours close tempos, repeat, volume, a 5-band equaliser, and media keys.
- **Visuals** fills the window with Milkdrop visuals that move to the music. There are 51
  built in, and you can drop in your own `.milk` files.
- If a beat was found slightly wrong, right-click the song and choose **Fix the beat**.

## Get the installer

Every push to `main` builds one. On GitHub, open **Actions**, choose the latest
**Windows installer** run with a green tick, and download **Groovebox-installer** at
the bottom of the page. Unzip it and run the `setup.exe` inside. Installing over an
older version keeps your songs and lists.

The app isn't signed, so Windows may say the publisher is unknown. Choose **More
info**, then **Run anyway**.

## Good to know

- MP3, FLAC, OGG, M4A/AAC, WAV and AIFF files play. WMA and Opus files don't.
- Songs longer than 20 minutes are listed but don't play, as whole songs are held in
  memory. Only the song playing and the next one are ever loaded.
- Finding beats takes about 15 seconds a song on a 2022 laptop, so a very big library
  takes hours. It carries on where it left off, and nothing has to wait for it: a song
  whose beats aren't known yet fades in and out instead.
- Visuals: **N** shows the next one, **F** or a double-click fills the screen, and **Esc**
  goes back. Milkdrop files that can't be converted are skipped. MilkDrop 3's `.milk2`
  files aren't supported, and pictures that come with a pack aren't used.
- The library is in `%LOCALAPPDATA%\com.savvysamplez.groovebox`. Your music files are
  never changed.

## How it works

| Part | Where |
| --- | --- |
| Reading songs, finding beats, mixing, equaliser | `src-tauri/engine` |
| Library, queue, choosing and loading the next song, sound output | `src-tauri/player` |
| Window and media keys | `src-tauri/src` |
| The screen | `src` |
| Visuals, and converting Milkdrop files | `src/show.ts`, `src/milk.ts` |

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
pnpm test   # reading Milkdrop files
cd src-tauri
cargo test --release -p groovebox-engine -p groovebox-player
```
