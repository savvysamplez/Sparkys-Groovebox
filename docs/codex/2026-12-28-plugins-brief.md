# Research: using VST3 and CLAP plugins in a Windows music player, and a compressor for TV sound

Web research only. No code. Write findings to `REPORT.md` in this folder.

## Why
We make an offline Windows desktop music player (Tauri 2, React, Rust sound engine, cpal/WASAPI shared
output, 44.1 kHz stereo). It will later be a free public download. Users should be able to put their own effect
plugins (VST3, CLAP) on the sound: on the whole output, and later on each DJ deck. It can also "listen to
Windows", using WASAPI loopback, but only to a copy of the sound, to draw visuals and grab samples.
The laptop is ordinary: i5, 8 GB RAM, Windows 11, no ASIO.

## Find out
1. Licences today for a free public app, open or closed source: VST3 SDK (it changed; confirm from Steinberg),
   VST2 (can a new host support it at all?), CLAP. Trademark or logo rules.
2. Rust choices for HOSTING (not writing) plugins: clack, clap-sys, the vst3 crate and any others. Licence,
   last release, whether real hosts use them, what is missing. Compare with a small C++ helper program.
   Is there one route that covers both formats?
3. Safety: how good hosts scan plugins without crashing, run them in a separate process, and what that
   costs in delay. Plugin windows (Win32 HWND, high-DPI) next to a WebView2 app. Saving plugin settings.
   Folders to look in on Windows. 32-bit plugins. Threads the formats insist on.
4. Changing the sound of ANOTHER app (for example a compressor on TV or a film in a browser) and hearing only
   the changed sound. Compare honestly: per-app or device loopback with the original silenced (does muting the
   app also silence the capture?), sending that app to an unused output or virtual cable and playing
   the result on the speakers, an Audio Processing Object as Equalizer APO does, writing our own driver
   (signing, cost). For each: works without extra installs? delay and lip sync? copy-protected video?
   Give the simplest route that is really reliable.
5. What a good "TV / night" compressor needs so speech is clear and loud adverts are tamed: usual ranges
   for ratio, threshold, attack, release, make-up gain, and a limiter.

## Finish with
- A recommendation, and a build order in small steps, each easy/medium/hard with the reason.
- What to build in ourselves (a compressor?) and what to leave to plugins.
- What we must show or include in a public download because of licences.

## Rules
- Prefer official pages, and link every factual claim. Say "not confirmed" when you can't confirm. No guesses.
- About 25 searches or page reads at most. Own words. Plain English. Under 1,600 words, not counting links.
