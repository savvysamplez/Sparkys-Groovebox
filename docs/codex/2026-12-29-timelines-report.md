# Audio timelines in Live, Cubase and Pro Tools

Windows workflows from five official help pages per program. “Not found” means the pages checked did not establish the detail.

## 1. Side by side

| Feature | Ableton Live 12 | Cubase Pro 15 | Pro Tools current online help |
|---|---|---|---|
| Ruler | Beat ruler above, minutes/seconds/milliseconds below. Named locators mark launchable sections. [L1] | Bars+Beats or Seconds, with primary and secondary time displays and marker jumps. Extra rulers or sections not found. [C1] [C2] [C3] | Main and secondary timebase rulers, plus markers. Bars/beats, clock formats and sections not found. [P1] [P3] |
| Grid | Right-click a lane for fixed or zoom-adaptive spacing. Ctrl+3 toggles triplets, Alt temporarily flips snap. Grooves change clip timing. Swing grid not found. [L1] [L5] | Toolbar Grid Type sets spacing. Musical and time units. Zoom adaptation, triplets, swing and drag bypass not found. [C2] [C3] | Pick an increment from Grid Value. Ctrl-click while editing for temporary Slip. Zoom adaptation, triplets and swing not found. [P3] |
| Snap | Grid, clip edges, locators and meter changes. Relative snap and zero crossings not found. [L1] | Grid, Grid Relative, event edges and snap points, markers, cursor and zero crossings. Relative moves keep their offset. [C2] [C3] | Absolute and Relative Grid. Clips/Markers snaps near clip edges, sync points, markers and selections. Zero crossings not found. [P3] |
| Edit modes | Arrangement edits act on the selection. Comparable edit modes not found. [L1] | Separate or combined object/range tools. Shuffle snap swaps neighbours. [C2] [C3] | Shuffle shifts neighbours, Slip allows free placement, Spot takes an exact position, Grid constrains placement. [P2] [P3] [P4] [P5] |
| Sample drop | Browser drop below tracks creates a track. Preview and occupied-drop result not found. [L2] | MediaBay drag into track list highlights the insertion row. New tracks receive audio at the cursor. Empty timeline and occupied drops not found. [C5] | Explorer or Workspace drop onto a track places the file there. Empty space below or between tracks creates a track. Preview and occupied-drop result not found. [P2] |
| Overlaps | Adjacent clips can crossfade with handles. Optional 4 ms automatic crossfades. Ordinary drop result not found. [L1] | Events stack and the front one plays. Choose which to bring forward. Crossfade not found. [C4] | Slip allows overlaps, Shuffle prevents them. Cut-away, covered-clip retention and crossfades not found. [P4] [P5] |
| Clip handles | Edges trim, fade handles shape fades, Ctrl+Shift drag slips warped audio. Gain, loop and stretch handles not found. [L1] | Toolbar can nudge trim edges. A lower handle chooses a stacked event. Fade, gain, loop, stretch and slip handles not found. [C2] [C4] | Trim tool changes clip ends. Fade, gain, loop, stretch and slip handles not found. [P1] [P4] |
| Selection and time | Click a clip, drag a range, Shift-click across tracks. Loop brace selects the range across tracks. Insert Silence and Delete Time shift the arrangement. [L1] | Object and range selection. Multi-clip, all-track and insert/delete time steps not found. [C2] | Selector and range indicators for start, end and length. Shuffle cut closes the gap on the track. Multi-clip, all-track and explicit insert/delete time commands not found. [P1] [P3] |
| Track headers | Track name, fold and adjustable height. Group tracks fold. Mixer controls include mute, solo, arm, volume and pan. Colour not found. [L1] [L2] [L3] | Track colour and Show Lanes documented. Name, mute, solo, arm, volume and pan placement, height, folding and groups not found. [C1] [C2] [C4] | Arm, solo, mute and automation mode. Vertical zoom scales track heights. Name, colour, volume and pan placement, folding and groups not found. [P1] |
| Playhead | Click to set the start marker. Follow pauses while editing. Loop brace edges resize it, centre drag moves it. [L1] | Project cursor, page scroll or stationary cursor. Optional pause while editing. Left/right locators and Cycle. Start-setting gesture not found. [C2] | Edit insertion and cursor locations shown. Playback-start rule, follow and loop range not found. [P1] |
| Automation | Press A, pick a control, edit points over clips or in a lane below. [L4] | Toolbar read/write, panel and automation-follow controls. Lane placement and editing not found. [C2] | Edit window shows mixer automation and track mode. Lane placement and editing steps not found. [P1] |
| Zoom and scroll | Ctrl+wheel zooms time, Alt+wheel changes track height, Ctrl+Alt drag pans. Drag ruler to scroll or zoom. [L1] | Zoom tool clicks in, Alt-click zooms out. Wheel and manual scroll gestures not found. [C2] | Click horizontal, track-height or waveform zoom buttons. Wheel and manual scroll gestures not found. [P1] |

## 2. What each does best

- **Live** makes the grid easy to change mid-edit and keeps the loop visible while you resize it. [L1]
- **Cubase** keeps covered audio available and offers a quick way to swap neighbouring clips. [C3] [C4]
- **Pro Tools** preserves off-beat timing in Relative Grid and lets you type a precise placement in Spot. [P2] [P3]

## 3. What beginners find hard

- **Live** and **Cubase** — not found.
- **Pro Tools** — beginner-specific evidence not found. Avid flags accidental Shuffle or Grid mode changes for users generally. [P3] [P4]

## 4. Best of the bunch

1. **Drop samples — Live, Pro Tools. Medium.** Preview the clip span at the snapped start. Drop below the tracks to add one, up to eight.
2. **One snap menu — Live. Small.** Default to 1/4 with choices from 1 bar to 1/32 and a triplet toggle for note values. Alt bypasses snap during the drag.
3. **Undo — Cubase. Medium.** Put Undo and Redo on the toolbar. Each completed drag or edit takes one undo step.
4. **Select and move — Live. Medium.** Click a clip header to select it, Shift-click to add clips, or drag across waveforms to select time. Dragging selected headers moves the clips together.
5. **Split — Live. Small.** Ctrl+E splits selected audio at the cursor or both range edges. Keep both sides in place.
6. **Copy, paste and duplicate — Live. Medium.** Paste at the cursor and keep the copied spacing. Duplicate immediately after the selected clip or time span.
7. **Track controls — Live. Small.** Keep an editable name, mute button and volume slider on every track.
8. **Playback and loop — Live. Medium.** Space plays from the start cursor or stops. Drag the loop edges to resize and its centre to move it.
9. **Trim — Live. Medium.** Drag either clip edge to shorten it or restore source audio within the file bounds.
10. **Zoom and scroll — Live. Small.** Ctrl+wheel zooms around the pointer, Shift+wheel scrolls time and plain wheel scrolls tracks.
11. **Recoverable overlap — Cubase. Medium.** The newest drop plays on top. Shade covered audio and reveal it when the top clip moves away.
12. **Clip-edge snap — Pro Tools. Medium.** Offer one optional switch to align a dragged clip edge to a nearby clip edge.

## 5. Leave out

Shuffle and Spot modes, separate snap presets, timecode rulers, swing, warp editing, nested groups and automation lanes. Keep ripple edits out of basic delete.

## 6. Pictures

Direct image addresses not found. The manual figures below show the relevant areas.

- Live — upper timeline and rulers in [Arrangement View §6.1](https://www.ableton.com/en/live-manual/12/arrangement-view/#layout).
- Cubase — track list and event display in the [Project Window overview][C1].
- Pro Tools — timeline above the tracks in the opening [Edit Window figure][P1].

## 7. Sources

- Live — [Arrangement View][L1], [Tracks][L2], [Mixer][L3], [Automation][L4], [Grooves][L5].
- Cubase — [Project Window][C1], [Toolbar][C2], [Snap Types][C3], [Overlapping Audio][C4], [MediaBay Drop][C5].
- Pro Tools — [Edit Window][P1], [Drag and Drop][P2], [Grid][P3], [Shuffle][P4], [Slip][P5].

[L1]: https://www.ableton.com/en/live-manual/12/arrangement-view/
[L2]: https://www.ableton.com/en/live-manual/12/tracks/
[L3]: https://www.ableton.com/en/live-manual/12/the-mixer/
[L4]: https://www.ableton.com/en/manual/automation-and-editing-envelopes/
[L5]: https://www.ableton.com/en/live-manual/12/using-grooves/
[C1]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/project_window/project_window_overview_r.html
[C2]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/project_window/project_window_toolbar_r.html?section=project_window_toolbar_r__nudge
[C3]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/project_window/project_window_snap_types_r.html
[C4]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/track_handling/track_handling_audio_overlapping_handling_t.html
[C5]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/track_handling/track_handling_tracks_by_dragging_files_from_the_mediabay_adding_t.html?contentId=RJyh1mcQXYyooySugfj0cg
[P1]: https://apps.avid.com/ProToolsHelp/versioncurrent/enu/Content/Pro%20Tools%20Reference%20Guide/Part3_Sessions_Projects_Tracks/Edit_Window.htm
[P2]: https://apps.avid.com/ProToolsHelp/versioncurrent/enu/Content/Pro%20Tools%20Reference%20Guide/Part3_Sessions_Projects_Tracks/Importing_Files_with_Drag_and_Drop.htm
[P3]: https://apps.avid.com/ProToolsHelp/versioncurrent/enu/Content/Pro%20Tools%20Reference%20Guide/Part5_Editing/Grid_Mode.htm
[P4]: https://apps.avid.com/ProToolsHelp/versioncurrent/enu/Content/Pro%20Tools%20Reference%20Guide/Part5_Editing/Shuffle_Mode.htm
[P5]: https://apps.avid.com/ProToolsHelp/versioncurrent/enu/Content/Pro%20Tools%20Reference%20Guide/Part5_Editing/Slip_Mode.htm

## What I’m unsure of

- Drop previews, occupied-drop behavior and the clip handles marked “not found.”
- Grid options and mouse gestures marked “not found.”
- Which of the documented workflow hazards beginners actually encounter.
