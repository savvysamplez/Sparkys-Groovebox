# How VirtualDJ and Mixxx look after a song library

VirtualDJ 2026 build 9813 and Mixxx 2.6.1 are the newest stable releases found. The Mixxx 2.6 manual still carries a development banner. [V1][v1] · [M1][m1] · [M2][m2]

## 1. Tempo, key and waveforms

- **VirtualDJ.** Browsing a fresh folder shows tags, with BPM, length and key blank until analysis. The manual implies analysis by first play. The exact deck-load trigger and waveform timing are not found. Right-click one song or Ctrl/Shift-select several and run BPM analysis. A folder batch includes subfolders. Use `isscanned=0` to work through small batches. Fluid Beatgrids handle changing tempo. A forum user saw background work above the browser, and VirtualDJ’s CTO says closing the app stops BPM analysis. In-app pause/stop, analysis switch defaults, core count and limit, fast mode and exact progress display are not found. [V1][v1] · [V2][v2] · [V7][v7]
- **Mixxx.** Import scans for files. First deck load analyzes BPM, beatgrid, key, gain and waveform overview. In Analyze, pick tracks with Ctrl/Shift or choose New or All. You can also analyze a whole playlist or crate. The queue shows percent and queue length. Beat and key detection each default to the whole track. Fast Analysis uses the first minute. Beat settings offer constant tempo (recommended) or a raw grid for changing tempo, plus separate rules for redoing old, changed or imported grids. Key has a reanalysis switch. Other defaults, pause/stop, core count and limit are not found. [M2][m2] · [M3][m3] · [M4][m4] · [M6][m6]

## 2. Duplicates

- **VirtualDJ.** Ideas → Filters → Duplicates offers filename plus file size, tags, or a sound signature. Exact tag fields, duration and sound thresholds are not found. A List Folder’s No Duplicates cleans its shortcuts. For actual files, the song menu offers disk deletion or search-index removal. Built-in List Folders update when tracks move, are renamed or are deleted. Which copy wins, automatic merging, and effects on play counts and cues are not found. [V3][v3] · [V4][v4]
- **Mixxx.** Crates block repeat entries. Ordered playlists allow them. Detection of separate copies by path, tags, duration or sound, and merge rules are not found. Hide is reversible and Unhide restores playlist and crate appearances. Purge keeps the disk file, discards stored cues and grids, and removes list links. What happens to the play count specifically is not found. [M3][m3]

## 3. Song right-click menu

**✓** works on several selected songs. **1** is a one-song action. **?** means batch support was not found. Names are shortened. [V1][v1] · [V2][v2] · [V3][v3] · [M3][m3] · [M5][m5]

| Group | VirtualDJ | Mixxx |
|---|---|---|
| Play and queue | Load to deck (1) · with Automix on, play next, append or mix now (?) | Load to deck, sampler or preview (1) · stem-file choices are full stems, stereo mix or selected stems (1) · add to Auto DJ at top, bottom or replacing queue (✓) |
| Organize | Mark played/unplayed, remove from search, remove from current list when offered (?) | Add to existing/new playlist, toggle existing crate or create one, set/clear color, hide (✓) |
| Edit tags and artwork | Tag editor, lyrics editor (?) | Properties and MusicBrainz lookup (1) · read or write file tags (✓) · pick, clear or reload cover (?) |
| Analyze and fix | Analyze BPM/key/length (✓) · BPM, cue/point, video and track-cleanup editors, precompute stems (?) | Clear BPM/grid, plays, hotcues, gain, waveform or all (✓) · scale BPM or lock/unlock it (✓) · save current deck gain as ReplayGain (1) |
| Files and discovery | Move, copy, delete, rename, show in Explorer · find similar or look up via GeniusDJ (?) | Show in file browser (✓) |

## 4. Song list

- **VirtualDJ.** Move, resize, hide and sort columns including art, title, artist, remix, genre, time, BPM, key, rating, color, play count, waveform, path and Exists. Search the database or current folder. Browse disks, save manual lists or build live Filter Folders. Icons flag missing, new or played tracks. The played mark defaults to over 45 seconds and can be changed. [V3][v3] · [V4][v4] · [V5][v5]
- **Mixxx.** Move, fit and hide columns, with up to three sort keys. Fields include title, artist, BPM, key, duration, rating, Played and waveform overview. Click stars to rate. Set track colors or color-code keys. Search the current view as you type, with field and range filters. The sidebar offers ordered playlists, unordered crates, disk folders and bookmarks. Rescan tries to relocate moved tracks. Missing Tracks keeps their data. Native smart lists are not found. [M1][m1] · [M3][m3]

## 5. Main window

- **VirtualDJ.** Waveforms and decks sit above the browser, with the mixer between the decks. Resize or hide browser panes. Starter is fixed. Essentials, Pro and Performance offer more controls. Performance offers compact or small decks and vertical waves. A separate library-maximize control is not found. [V5][v5] · [V6][v6] · [Performance image source][vp]
- **Mixxx.** LateNight puts parallel waves above decks and a central mixer, with the library below and folders at left. Switch skins, resize parallel waves, hide sections or maximize the library with mini decks. [M3][m3] · [M5][m5] · [LateNight image source][mp]

## 6. Best of the bunch

1. **Import first — Mixxx, medium.** List files and read tags on import. Queue audio analysis only on first load or when asked.
2. **Protect playback — our adaptation of Mixxx, medium.** Run one low-priority batch worker, suspend its work during audible playback and resume when playback stops.
3. **Analyze selected — both, small.** Add a right-click action and an Unanalyzed view so users can prepare just the tracks they need.
4. **Visible queue — Mixxx, medium.** Show completed/total tracks and current percent. Pause or cancel without discarding finished results.
5. **Find copies — VirtualDJ, medium.** Group byte-identical files and flag close title/artist/duration matches for review. Show paths and let users preview each copy.
6. **Hide with undo — Mixxx, medium.** Keep the file, cues, plays and list links while hidden. Restore them with one click.
7. **Fast beat check — Mixxx, medium.** Offer first-minute BPM detection and a whole-track retry per song.
8. **Remember results — Mixxx, medium.** Reuse BPM, key and waveform on reload. Refresh them when the file changes.
9. **Block accidental repeats — VirtualDJ and Mixxx, small.** Add a track once per set list unless the user chooses Add Again.
10. **Quick search — both, small.** Filter the open list by title or artist as the user types. Offer optional BPM bounds.
11. **More library space — Mixxx, medium.** Toggle a large list with mini decks and restore the previous layout on return.
12. **Missing-file repair — Mixxx, medium.** Flag broken paths and let users relink, carrying cues, plays and list links to the new path.

## 7. Leave out

Skip filter syntax, multi-deck skins, stem routing, online recommendations and automatic duplicate deletion. Keep destructive cleanup out of the main song menu.

## 8. Pictures

**VirtualDJ**

- [Main window](https://it.virtualdj.com/images/v2021/screenshots/07_Vertical_waveforms.jpg) — Performance layout and vertical waves. [Screenshots][vp]
- [Library](https://www.virtualdj.com/images/v2020/features/library.png) — folders, columns and side panel. [Features][vl]
- [Right-click](https://virtualdj.com/img/451230/89681/OpenBPMEditor.png) — BPM Editor entry. [BPM Editor][ve]
- [Duplicates](https://virtualdj.com/img/400549/31114/Duplicates%20Filters%20by%20Tag.png) — tag groups. [Official forum image][vd]
- Batch progress image address is not found. The right-click picture shows the analysis command.

**Mixxx**

- [Main window and library](https://mixxx.org/theme/images/2.5/screenshots/Latenight_2decks_basic.png) — two decks, mixer, waves and library in 2.5. [Screenshots][mp]
- [Key analysis settings](https://mixxx.org/images/news/keyfinder-key-detection.png) — fast analysis in an older release. [KeyFinder article][mk]
- [Right-click](https://mixxx.org/images/news/track-colors.png) — color picker and playlist actions in 2.3. [Track colors][mc]
- Duplicates image address is not found.

## 9. Sources

Pages opened or attempted — VirtualDJ [changelog][v1], [analysis][v2], [file list][v3], [smart folders][v4], [browser][v5], [layout][v6], [staff forum][v7]. Mixxx [release][m1], [getting started][m2], [library][m3], [beats][m4], [interface][m5], [key][m6], [waveform settings][m7] (did not open).

Picture source pages from search results — VirtualDJ [screenshots][vp], [features][vl], [BPM Editor][ve], [duplicates forum][vd]. Mixxx [screenshots][mp], [KeyFinder article][mk], [track colors][mc]. Direct addresses are in section 8.

[v1]: https://virtualdj.com/products/virtualdj/changelog.html
[v2]: https://virtualdj.com/manuals/virtualdj/interface/database/analyze.html
[v3]: https://virtualdj.com/manuals/virtualdj/interface/browser/filelist.html
[v4]: https://virtualdj.com/manuals/virtualdj/interface/database/smartfolders.html
[v5]: https://virtualdj.com/manuals/virtualdj/interface/browser.html
[v6]: https://virtualdj.com/manuals/virtualdj/interface/topsection/appcontrols/layout.html
[v7]: https://virtualdj.com/forums/248201/VirtualDJ_Technical_Support/How_to_cancel_background_tasks.html
[m1]: https://mixxx.org/news/2026-12-21-mixxx-2_6-released/
[m2]: https://manual.mixxx.org/2.6/en/chapters/getting_started
[m3]: https://manual.mixxx.org/2.6/en/chapters/library
[m4]: https://manual.mixxx.org/2.6/en/chapters/preferences/beat_detection
[m5]: https://manual.mixxx.org/2.6/en/chapters/user_interface
[m6]: https://manual.mixxx.org/2.6/en/chapters/preferences/key_detection
[m7]: https://manual.mixxx.org/2.6/en/chapters/preferences/waveforms
[vp]: https://it.virtualdj.com/products/virtualdj/screenshot.html
[vl]: https://virtualdj.com/products/virtualdj/features.html
[ve]: https://virtualdj.com/manuals/virtualdj/editors/bpmeditor.html
[vd]: https://virtualdj.com/forums/257091/General_Discussion/Duplicates.html
[mp]: https://mixxx.org/screenshots/
[mk]: https://mixxx.org/news/2021-04-08-new-in-2-3-keyfinder/
[mc]: https://mixxx.org/news/2020-10-24-new-in-2-3-track-colors/

## What I’m unsure of

- VirtualDJ’s exact automatic trigger, waveform work and current progress or cancel controls.
- Both apps’ analyzer core counts, limits and undocumented switch defaults. Mixxx pause/stop.
- Which VirtualDJ matching fields or thresholds apply, and whether either app can merge copies with cues, counts and list links intact.
- Batch support marked **?**, and whether Mixxx’s folder drag-and-drop works in every view. Its release post and library manual differ. [M1][m1] · [M3][m3]
