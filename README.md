# Sparky's Groovebox

A Windows music player that beat matches songs as it goes. This first version is a
mix test: pick two songs and hear them mixed.

## Get the installer

Every push to `main` builds one. On GitHub, open **Actions**, choose the latest
**Windows installer** run with a green tick, and download **Groovebox-installer** at
the bottom of the page. Unzip it and run the `setup.exe` inside.

The app isn't signed, so Windows may say the publisher is unknown. Choose **More
info**, then **Run anyway**.

## How it works

| Part | Where |
| --- | --- |
| Reading songs, finding beats, mixing | `src-tauri/engine` |
| Window, sound output, saving | `src-tauri/src` |
| The screen | `src` |

- Songs whose tempos are within the limit are beat matched. The next song's speed
  changes without its pitch changing, the bass swaps over halfway, and the next song
  then eases back to its own speed.
- Songs further apart echo out, fade or cut instead.
- MP3, M4A/AAC, FLAC, WAV, AIFF and OGG files work. WMA files don't.

## Working on it

Needs Node 22, pnpm, [Rust](https://rustup.rs), Microsoft's C++ Build Tools, and
LLVM (`winget install LLVM.LLVM`).

```powershell
pnpm install
pnpm app
```

The mixing tests make songs with drums at known times and measure how closely the
mix lines them up:

```powershell
cd src-tauri
cargo test --release -p groovebox-engine
```
