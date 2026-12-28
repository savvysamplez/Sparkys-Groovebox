# Professional DJ decks and mixers, December 2026

## Hardware

Models are grouped by role. A year is shown where the sources confirm it. Other launch years and any unlisted tier leaders are **not confirmed**.

| Maker | Flagship and mid-range gear | Sources |
|---|---|---|
| AlphaTheta / Pioneer DJ | Flagship **CDJ-3000X** player and **XDJ-AZ** four-channel all-in-one. The compact **CDJ-1500X**, club-style **XDJ-AN** all-in-one and four-channel **DJM-A7** mixer launched in 2026. The A7 inherits the **DJM-A9** layout. The **DJM-V5** is another current mixer. **DDJ-FLX10** is the upper-tier controller reference. **DDJ-GRV6** brings drum-loop replacement to a four-channel controller. | [Lineup](https://alphatheta.com/en/) · [Launches](https://www.alphatheta.com/en/information/) · [AZ manual][az] · [FLX10 guide][ser] · [GRV6][grv] |
| Denon DJ | Flagship **SC6000 PRIME** media player has two playback layers. **X1850 PRIME** is the matching club mixer. Flagship **PRIME 4 G2** adds onboard stem rendering, display jogs and multi-zone pads. Mid-range **SC LIVE 4** has speakers and doubles as a computer controller. | [PRIME range](https://www.denondj.com/products/prime-series.html) · [SC6000](https://www.denondj.com/sc6000-prime.html) · [G2](https://www.denondj.com/prime-4-g2.html) · [SC LIVE 4](https://www.denondj.com/sclive4) |
| Rane | **SYSTEM ONE** standalone gained onboard four-part rendering in 2026. Serato lists **PERFORMER**, **FOUR** and **ONE MKII** controllers, **TWELVE MKII** control deck and **SEVENTY-TWO MKII** / **SEVENTY** mixers. Controller tier order and revision details are not confirmed. | [Engine announcement](https://enginedj.com/news/articles/introducing-engine-dj-5-0) · [Serato hardware guides][ser] |
| Numark | **Mixstream Pro Go** is the battery-powered standalone with speakers. **NS4FX** has four mixer channels, **Mixtrack Platinum FX** has display jogs and layered deck controls, and the compact **MixTrack Go** adds stem buttons and Fade FX. **Scratch** mixer is listed by Serato. | [Pro Go][num] · [NS4FX](https://www.numark.com/product/ns4fx) · [Platinum](https://www.numark.com/product/mixtrack-platinum-fx) · [Go](https://www.numark.com/new/mixtrack-go/) · [Scratch][ser] |
| Native Instruments | **Traktor MX2** is the newer two-channel controller. **Kontrol S3** offers four channels. **Z1** is a mixer controller with audio, and **X1** is a modular controller. Current flagship tier not confirmed. | [Traktor lineup](https://www.native-instruments.com/pages/traktor) |
| Allen & Heath | **Xone:96** has dual USB audio and analogue mixing. **Xone:92 Mk2** has separate booth and record outputs and split monitoring. **Xone:K3** adds USB-C and configurable MIDI layers. | [96 guide](https://www.allen-heath.com/content/uploads/2023/06/AP11255_XONE_96_QSG_Web_060618.pdf) · [92 guide][xone] · [K3](https://support.allen-heath.com/hc/en-gb/articles/39744774067985-Xone-K3-User-Guide) |
| Reloop | **RP-8000 MK2** turntable adds MIDI pads and pitched platter play, with **RP-7000 MK2** below it. **RMX-95** club mixer has reworked beat effects and dual USB. **Mixon 8 Pro** combines display jogs, USB-C and standalone mixing. **Ready** is listed by Serato. | [8000][rp] · [Turntables](https://www.reloop.com/djing-with-turntables) · [95][rmx] · [Mixon][mixon] · [Ready][ser] |
| Hercules | **DJControl T10** gained VirtualDJ support in 2026. **Inpulse T7** offers motorized platters and stem buttons. The **Inpulse 500 Silver Edition** and **300 MK2** sit below it, with beatmatching guidance on the 300. T10 hardware changes not confirmed. | [VirtualDJ log][vdj] · [T7](https://eshop.hercules.com/en_us/djcontrol-inpulse-t7.html) · [Lineup](https://www.hercules.com/en/dj-controllers/) |

## Software

| Product | Latest confirmed and what changed |
|---|---|
| rekordbox | **7.3.0** synchronizes OneLibrary and Device Library on the same USB drive. [Release notes](https://rekordbox.com/en/support/releasenote/) |
| Serato DJ Pro | **5.1.0** confirmed. Recent updates include PRIME 4 G2 support and opening Spotify tracks from the library menu. [Downloads and notes](https://serato.com/dj/pro/downloads?download=true&os=win) |
| Traktor Pro | **4.6.0** listed. Recent additions include permanently visible stem mutes and the simpler Traktor Play edition. [Update history](https://community.native-instruments.com/discussion/43) |
| VirtualDJ | **2026 build 9813** fixes MP4 tag writing. Recent builds add lower latency for motorized controllers, CDJ export improvements and Apple Music. [Changelog][vdj] |
| djay Pro | **6** brings offline TrackSense section detection and key changes over time to Windows and Mac. [Windows notes](https://www.algoriddim.com/djay-pro-windows/releasenotes) · [Launch][djay] |
| Engine DJ | **5.4.0** listed. Recent desktop changes simplify playlist reimports and block Sync Manager exports during stem rendering. [Downloads and notes](https://enginedj.com/downloads) |
| Mixxx | **2.6.1** fixes a library regression in **2.6**, which added stem-file playback with per-part controls and improved waveforms. [Release][mixxx] |

## What to build

Examples show where features are documented. CPU and RAM costs are engineering estimates for two decks, in addition to today's playback. Transport, cue pads and basic EQ already show up on affordable hardware. Higher-end examples go further with full band kills, assignable beat effects, motorized platters, onboard stem rendering and phrase-aware analysis. [Mixstream][num] · [RMX-95][rmx] · [T7](https://eshop.hercules.com/en_us/djcontrol-inpulse-t7.html) · [PRIME 4 G2](https://www.denondj.com/prime-4-g2.html) · [djay 6][djay]

| Feature | What it does | Who has it | Mouse and keyboard | Build difficulty | CPU / RAM | Priority |
|---|---|---|---|---|---|---|
| Transport, jog, nudge | Start, pause, seek or briefly push a beat forward/back | [Pro Go][num] | High with nudge keys and waveform seek | Easy, reuse transport and tempo engine | Low / tiny | Must |
| Scratch | Drag audio forward and backward under a virtual needle | [XDJ-AZ][az], [RP-8000][rp] | Poor with mouse | Hard, responsive reverse playback and speed changes | Medium / small cache | Skip |
| Pitch range, key lock | Set maximum tempo change and keep the original musical pitch | [Pro Go][num], [Traktor][tr] | High with fine steps and reset | Medium, smooth the existing stretch at changing rates | Medium / small buffers | Must |
| Sync, quantize | Match speed and beat position, snap actions to the beat grid | [Traktor][tr] | High | Medium, schedule actions against the audio clock | Low / tiny | Must |
| Hot cues, memory cues | Jump instantly with pads or browse saved start markers | [XDJ-AZ][az], [Mixon 8 Pro][mixon] | High with numbered keys | Easy, save markers per track | Low / tiny | Must for hot cues, nice for memory cues |
| Loop, beat jump | Repeat a beat span or move by whole beats | [Traktor][tr] | High | Medium, handle loop seams and bad grids | Low / small buffer | Must |
| Slip, reverse, censor | Keep a hidden timeline while looping or scratching, play backward, or reverse briefly and rejoin | [XDJ-AZ][az] | Medium with hold keys | Hard, coordinate two positions and reverse reads | Low–medium / small cache | Nice for slip and censor |
| Channel EQ, isolator, filter | Shape each track, kill a frequency band or sweep away highs/lows | [RMX-95][rmx] | High with drag and reset | Medium, smooth coefficients and gain | Low / tiny | Must for EQ/filter, nice for full kill |
| Trim, meters, faders, curves | Balance input levels, see peaks and choose gradual or sharp fades | [RMX-95][rmx], [Xone:92 Mk2][xone] | High | Easy, measure peaks and ramp gains | Low / tiny | Must for levels and blend, nice for adjustable curve |
| Headphone cue | Hear a deck before sending it to the room | [Pro Go][num], [Xone:92 Mk2][xone] | High with separate routing | Hard, handle devices and clock drift | Low / small buffers | Nice |
| Beat effects, sampler pads | Time effects to beats and trigger short sounds | [XDJ-AZ][az], [Mixon 8 Pro][mixon] | High with keys | Medium, reuse echo and sampler with beat scheduling | Low / delay and sample buffers | Must for echo, nice for more |
| Stems | Mute or mix vocals, drums, bass and other parts | [Serato live](https://support.serato.com/hc/en-us/articles/14187272465295-SLAB-Quickstart-Guide-for-Serato-DJ-Pro), [Mixxx files][mixxx] | High with buttons | Hard, separate, cache and synchronize parts | High / high during separation | Skip live, nice prepared |
| Key, harmony, song structure | Suggest compatible keys and mark sections for transitions | [djay 6][djay], [Mixxx key](https://mixxxdj.github.io/libkeyfinder/) | High for browsing | Medium for key, hard for reliable sections | Background CPU / small for key | Nice |
| Recording | Save the master mix | [Xone:92 Mk2 record out][xone] | High, one button | Medium, buffered file writing | Low / small queue, disk grows | Nice |
| MIDI | Map physical buttons, knobs and faders | [RMX-95][rmx] | No direct benefit | Medium, mapping and reconnects | Low / tiny | Nice |

## Windows and offline analysis

**Scratch and cue.** Mouse motion, UI scheduling and queued audio all add delay. Shared WASAPI can request a smaller driver-supported buffer. Measure pointer-to-sound latency under load. One stereo output can carry mono master on one side and mono cue on the other with a stereo-to-dual-mono breakout. A normal headphone Y-adapter duplicates both channels. Independent stereo cue needs another output pair or a USB audio device. [Microsoft WASAPI](https://learn.microsoft.com/en-us/windows-hardware/drivers/audio/low-latency-audio) · [Split monitoring example][xone]

**Stems.** Start with preparation on demand, one track at a time. Deezer's MIT-licensed Spleeter weights offer two or four parts. The four-part model is reported around 146 MB. One port measured 54 seconds for three minutes on a two-vCPU Windows test machine after warmup, with a 39-second first call on a cold snapshot disk. The MIT-labelled HTDemucs ONNX port lists 166 MB half-precision weights or 316 MB full-precision weights, both running in FP32. It reports about 22 seconds for three minutes on an Apple M4 Pro CPU. Target i5 speed, peak RAM and full installer size are not confirmed. Keep inference off the audio thread and bound the cache. Four stereo stems at 44.1 kHz in 32-bit PCM take about 242 MiB for three minutes. Confirm the exact weight licence before shipping. [Spleeter paper](https://www.theoj.org/joss-papers/joss.02154/10.21105.joss.02154.pdf) · [Windows port test](https://github.com/origami-research/fl-studio-agent/blob/main/docs/research/stem-split-2026-11-25.md) · [Size comparison](https://www.youtube.com/watch?v=L8gt8xVJzLw) · [ONNX model notes](https://github.com/StemSplit/demucs-onnx/blob/main/docs/models.md)

**MIDI and keys.** Rust's midir supports WinMM. Start with MIDI Learn for notes and control changes. Save mappings per device and test unplug/replug. Treat proprietary jog and display protocols as separate integrations. For keys, accumulate pitch-class energy, compare major/minor profiles, cache confidence and allow corrections. libKeyFinder is GPL-3.0-or-later. Essentia's HPCP extractor is AGPL. An independent implementation avoids taking either library as a dependency. [midir](https://github.com/boddlnagg/midir) · [libKeyFinder](https://mixxxdj.github.io/libkeyfinder/) · [Essentia paper](https://mtg.upf.edu/system/files/publications/essentia_acmmm13.pdf)

## Build order and layout

1. **Complete one manual transition.** Load A/B, play and cue, sync, nudge, show levels and mix with channel faders and a crossfader. Keep Auto Mix one click away.
2. **Shape the transition.** Add tempo range and key lock controls, quantized hot cues, loops, jumps, channel EQ/filter and timed echo. Map existing sampler pads to keys.
3. **Extend performance.** Add recording, cached key analysis, MIDI Learn and cue routing when outputs support it. Trial prepared stems after measuring playback under load.

**1000×680.** Stack waveforms across the top with a shared playhead. Put compact A/B controls around a central two-channel mixer, crossfader underneath, and library in a bottom drawer. Use the waveform for seeking. Keep platters compact and secondary.

**1600×1000.** Keep stacked waves on top. Give each deck space for a platter, tempo fader, cue pads and loops. Put full-height meters, faders and EQ in the center, and a persistent library below.

[az]: https://downloads.support.alphatheta.com/manuals/XDJ_AZ_DRI1936B_manual.pdf
[grv]: https://alphatheta.com/en/product/dj-controller/ddj-grv6/black/
[ser]: https://serato.com/dj/pro/downloads
[num]: https://www.numark.com/product/mixstream-pro-go
[xone]: https://www.allen-heath.com/content/uploads/2024/10/Xone92-Mk2-User-Guide.pdf
[rp]: https://www.reloop.com/reloop-rp-8000-mk2
[rmx]: https://www.reloop.com/reloop-rmx-95
[mixon]: https://www.reloop.com/reloop-mixon-8-pro
[vdj]: https://virtualdj.com/products/virtualdj/changelog.html
[djay]: https://www.algoriddim.com/press_releases/462-algoriddim-unveils-groundbreaking-tracksense-music-intelligence-that-understands-every-song-in-djay-pro-6
[mixxx]: https://mixxx.org/news/2026-12-21-mixxx-2_6-released/
[tr]: https://docs.native-instruments.com/pdf-guides/traktor/Traktor-Pro-4-Manual-English-170724.pdf
