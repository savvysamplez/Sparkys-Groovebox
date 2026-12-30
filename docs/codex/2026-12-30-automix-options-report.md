# Auto mix options for a Windows music player

## 1. What other players offer

| Option | Who has it | What it does | Choices or range |
| --- | --- | --- | --- |
| Transition style and length | VirtualDJ Automix | Chooses how tracks meet and what gets trimmed. | Smart (about 4–8 s), fade with intro/outro removed, silence removed or nothing removed, radio-style fade-out/cut-in, or back-to-back. Fade length is adjustable in seconds. [Manual](https://autoupdate.virtualdj.com/manuals/virtualdj/interface/browser/sideview/automix.html) |
| Tempo, track coverage and play limit | djay Pro for Windows | Controls speed changes, overlap and how much of each song plays. | Automatic, Constant Tempo, Blend Tempo or Off. Maximum overlap is Auto or 1–32 bars. Playback range is Automatic, Maximum Range or Full Song. Play limit is optional and set in seconds. Tempo Off gives a seconds-based crossfade (0 for gapless) and optional trimming. [Settings](https://help.algoriddim.com/user-manual/djay-pro-windows/settings/automix) |
| Sequential autoplay | Serato DJ Pro | Starts the next track in the selected crate when the current one ends. | On/Off, automatic in offline mode. No overlap or beat-matched blend. [Autoplay](https://support.serato.com/hc/en-us/articles/224969667-Autoplay), [mixing help](https://support.serato.com/hc/en-us/articles/202304934-Can-Serato-DJ-auto-mix-my-songs) |
| Playlist playback | rekordbox Automix | Plays a chosen list and loads tracks onto decks. | Repeat, random and deck-loading settings. Fade length controls couldn't be confirmed. [Manual, p. 173](https://cdn.rekordbox.com/files/20261125175011/rekordbox7.3.0_manual_EN.pdf#page=173) |
| Mix mode and queue refill | Mixxx Auto DJ 2.6 | Fades at marked sections or track boundaries and can keep the queue supplied. | Full Intro + Outro, Fade At Outro Start, Full Track, Skip Silence, or Skip Silence with full-volume entry. Boundary fades are set in seconds, including 0. Optional refill from selected crates or the library at a chosen queue size. [Manual](https://manual.mixxx.org/2.6/en/chapters/djing_with_mixxx#auto-dj) |
| Mix points and fade time | Traktor Cruise mode | Crossfades through a playlist or collection. | Optional per-track fade-in/out markers. Pro 2 documents an adjustable crossfade time. Its range couldn't be confirmed. [Cruise](https://docs.native-instruments.com/ni-tech-manuals/traktor-pro-manual/en/advanced-operation-of-traktor), [markers](https://docs.native-instruments.com/ni-tech-manuals/traktor-pro-manual/en/advanced-usage-tutorials), [Pro 2 fade setting](https://support.native-instruments.com/support/solutions/articles/69000879534-traktor-using-the-traktor-cruise-mode-for-automatic-playback-of-your-tracks) |
| Song transitions | Apple Music | Picks a transition dynamically or uses a fixed fade. | AutoMix for subscription tracks, Crossfade with a seconds slider, or Off. Slider bounds couldn't be confirmed. [Apple Support](https://support.apple.com/en-us/105067) |
| Playback transitions and playlist editing | Spotify | Blends tracks during playback or lets you edit transitions for a playlist you create. | Crossfade slider, Automix toggle for select playlists, gapless toggle. Playlist Mix offers Auto, presets such as Fade and Rise, and per-pair volume, EQ and filter edits. [Playback](https://support.spotify.com/ca-en/article/tracks-transitions/), [playlist Mix](https://newsroom.spotify.com/2025-08-19/mix-your-favorite-playlists-seamlessly-by-adding-your-own-transitions/) |

## 2. Ten additions, best first

1. **Transition style** — Automatic (default, current behavior), Plain crossfade, Back-to-back. Plain uses original tempos and skips effects. Back-to-back has zero overlap. Existing data.
2. **Transition length** — Auto (default), 1/2/4/8 bars for beat-matched fades, or 1/2/4/8/12 seconds for plain fades. Shorten when usable audio runs out. Existing bars and sound boundaries.
3. **Song playback** — Trim silence (default), Keep file edges. Use detected sound boundaries or the full file. For an untouched ending, pair Keep file edges with Back-to-back. Existing data.
4. **Mix points** — Automatic (default), Set start/end, Reset. Save per track and honor exact points in plain or back-to-back playback. Manual input, no new analysis.
5. **Match loudness** — On (default) or Off. Use measured track loudness and leave room for peaks during overlap. Existing loudness data.
6. **Tempo after blend** — Current behavior (default), Glide to original. Apply only to beat-matched mixes and stay within the existing speed cap. Existing BPM and beat data.
7. **When queue ends** — Stop (default) or Refill from chosen playlist. Respect Don't replay and let Repeat take precedence. Existing queue and tempo data plus a playlist choice.
8. **Max time per song** — Off (default), 60/90/120/180 s. Begin the transition by the limit, using an earlier bar when needed. Existing timing data.
9. **Prefer compatible keys** — Off (default) or On. Use as a shuffle preference. Needs musical-key detection.
10. **Avoid overlapping vocals** — Off (default) or On. Shorten or move the overlap when both tracks are singing. Needs time-based vocal detection.

## 3. The 300 px panel

Show **Transition style**, **Transition length**, **Song playback** and **Match loudness** in one column beside the queue controls. Put the other six behind **More**, with a shortcut to **Mix points** from the next track.

## 4. Complaints and fixes

- **Missing first beats or endings.** Show the planned cut, allow exact markers, and offer full-file playback with zero overlap. [VirtualDJ thread](https://virtualdj.com/forums/254254/VirtualDJ_Technical_Support/Automix_bug__missing_the_start_of_the_track.html)
- **Unwanted speed changes or effects.** Give plain fades their own style and honor saved markers in that mode. [djay thread](https://community.algoriddim.com/t/djay-6-automix-tempo-syncing-and-crossfader-fx/43942)
- **Fades feel abrupt or leave a quiet hole.** Offer a persistent length and preview. Start the incoming track before the echo dies away. [Fade length thread](https://virtualdj.com/forums/256778/General_Discussion/Automix_lenght_too_fast_.html), [quiet outro thread](https://virtualdj.com/forums/224797/Wishes_and_new_features/Automix_transition_based_on_song_volume.html)
