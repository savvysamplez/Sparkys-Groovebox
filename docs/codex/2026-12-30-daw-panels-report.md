# Dockable panels and core DAW features

## 1. Which panels move?

- **REAPER** docks the transport, master mixer strip, mixer, Media Explorer, FX browser and chains, and MIDI editor. Right-click a window title or background and choose **Dock in Docker**. Clear it on the tab to float the window or select it again to put it back. Drag tabs between dockers or into the arrange area to create one. The docker’s **!** menu attaches it to any edge. The transport has its own menu for positions above the ruler, below the timeline, at the top or bottom, or in the main docker. View commands and Alt+D hide panels or dockers. Window screensets save layouts. Drag highlight and separate audio clip editor docking are not confirmed. [REAPER guide][R]
- **Ableton Live 12** keeps the transport at the top, browser on the left, and clip and device views in the lower area. Use the view toggles to hide or reopen them or stack the two editors. The mixer toggles on in either main view and contains the Main strip. With a second window, F12 moves Clip View between windows and Tab can swap Session and Arrangement. Dragging Clip View’s border resizes it. Live remembers its internal orientation. Named window layouts are not confirmed. [Live concepts][L] [Clip View][LC] [Mixer][LM]
- **Bitwig Studio** uses display profiles and Arrange, Mix and Edit views to supply tools for each task. The transport stays above the main area. Panel icons show or hide secondary panels such as the device and clip editors. The mixer occupies the center in Mix or a secondary area in Arrange. The browser and output monitoring occupy the right access area. Drag borders to resize. Free floating, drag docking and named custom layouts are not confirmed. [Window body][B] [Mixer][BM]
- **Cubase Pro 15** uses toolbar toggles for fixed zones so the mixer or editor can share one screen with the timeline. The browser and meters occupy right tabs. The bottom holds the transport bar and tabs for the mixer and editor. F3 opens a separate MixConsole, and editor menu commands open separate editors. Use the lower tabs to return. The standalone Transport panel and MixConsole are saved in Workspaces. The selected channel’s effects are available in the Channel tab and MixConsole. Drag-to-dock feedback is not confirmed. [Project window][C] [MixConsole][CM] [Workspaces][CW]
- **FL Studio** lets you reorder or hide transport and monitor controls through the toolbar’s right-click **Edit** menu and save presets. Mixer, Playlist and Piano roll can float outside the main window via **Detached** in their menus. Toggle it to bring them inside. Plugin windows also float and can be closed from View. Drag the Browser header to either side to dock it. **View > Arrange windows** saves a custom arrangement or restores the default. The exact drag highlight and a dockable audio clip editor are not confirmed. [Toolbar][F] [View menu][FV] [Browser][FB]

Live and Bitwig organize fixed panel areas around workflow views. A manufacturer explanation for avoiding free docking in either is not confirmed. [Live concepts][L] [Bitwig window body][B]

## 2. Transport

Controls below follow the manuals’ shown or listed order. The exact layout can vary. [REAPER guide][R] [Cubase transport][CT] [FL toolbar][F]

- **REAPER** — start, end, record, play, repeat, stop, pause. Also shows position and status, tempo, time signature, play rate, selection start/end/length and automation override. [Guide][R]
- **Live** — tempo/sync, meter and click, scale, follow and position, play/stop/record, overdub and automation controls, MIDI capture and Session record, loop and punch. Browser, mapping, CPU and view controls flank these. [Control Bar][L]
- **Bitwig** — Play menu, play, stop, record, optional automation write, CPU/disk meters, BPM, signature, musical position and elapsed time, automation restore, metronome, loop, punch in/out, master meter and master capture. The Play menu includes pre-roll and groove. [Transport][BT]
- **Cubase** — performance and record modes, auto-quantize, locators/range and punch, marker jumps and seek, cycle/stop/play/record, time displays, marker selector, pre/post-roll, tempo/signature, sync, click/count-in, then activity, clipping and output level. [Transport][CT]
- **FL Studio** — pattern/song, play/pause, stop, record, BPM and fine adjustment. Position, metronome and countdown are separate toolbar items. Record options include filters and quantization. [Toolbar][F]

## 3. Master volume

The usual core is a final fader with a stereo meter and peak or clipping indication. Full master strips may also offer pan or mono, effects and bypass, output routing, and automation. Live adds headphone cue level/output and a crossfader. Bitwig adds a master crossfader and separate output monitoring. Cubase exposes output level and clipping in its transport. FL’s toolbar monitor volume affects listening only. Its mixer master fader sets the mix level. [REAPER guide][R] [Live mixer][LM] [Bitwig mixer][BM] [Cubase transport][CT] [FL toolbar][F] [FL mixer][FM]

## 4. Mixer strips, top to bottom

- **REAPER** — inserts/FX controls and sends above the main controls, then pan, track buttons including FX/routing, mute/solo and record, plus fader, meter and label. Theme layouts vary. Folders can fold child strips. Returns are routed tracks. The master can sit at either edge or in its own window. [Guide, chapter 11][R]
- **Live** — header, optional Session clips, input/monitor/output, sends, pan and activator/solo/arm alongside the fader and meter, then optional delay/crossfade controls. Groups fold their members. Returns sit before Main at the right. Effects are in Device View. [Live concepts][L] [Mixer][LM]
- **Bitwig** — header, launcher or large meters, remotes, devices, sends, I/O, arm/solo/mute, peak/pan/fader/meter, crossfade and comments. Group or layer controls can expose members. FX returns sit before the master at the right. [Mixer][BM]
- **Cubase** — routing and processing racks above the panner, channel buttons, fader/meter and name. Group and FX returns are channels alongside tracks and output buses such as Stereo Out. Channels follow track order and can be pinned left or right via Zones. [MixConsole][CM] [Operation manual][C]
- **FL Studio** — in Compact, name, mute/solo, pan and meter/fader, then stereo and utility controls, arm and sends below. The selected strip’s I/O, effects and EQ appear beside the bank. Master sits on the left. Insert tracks can serve as groups or returns. Left/right docks stay visible around the scrolling middle. [Mixer][FM]

## 5. Missing features worth considering

Names show confirmed examples. Other programs are not confirmed for that row.

| Priority | Feature and what it does | Confirmed in |
| --- | --- | --- |
| Must have | Master fader and clip warning keep the mix level visible. | [REAPER][R], [Live][LM], [Bitwig][BM], [Cubase][CT], [FL][FM] |
| Must have | Track pan and meters place sounds and show levels. | [REAPER][R], [Live][LM], [Bitwig][BM], [Cubase][CM], [FL][FM] |
| Must have | Sample browser previews sounds before importing. | [REAPER][R], [Live][LM], [FL][FB] |
| Must have | Insert chains apply EQ, compression or other effects to tracks. | [REAPER][R], [Live][L], [Bitwig][BM], [Cubase][CM], [FL][FM] |
| Must have | Clip gain and pitch match sample levels and tune chops. | [REAPER][R], [Live][LC] |
| Nice to have | Automation changes volume, pan or effects over time. | [REAPER][R], [Live][LC], [Bitwig][BT], [FL][F] |
| Nice to have | Group buses give several tracks one fader and effects chain. | [REAPER][R], [Live][L], [FL][FM] |
| Nice to have | Sends and returns share a reverb or delay across tracks. | [REAPER][R], [Live][LM], [Bitwig][BM], [Cubase][CM], [FL][FM] |
| Nice to have | Audio recording captures a mic or line input to a track. | [REAPER][R], [Live][L], [FL][FM] |
| Nice to have | MIDI note editing programs drum and instrument parts. | [REAPER][R], [Live][LC], [Cubase][C], [FL][F] |
| Later | Clip launching tries beat combinations before arranging. | [Live][L], [Bitwig][BM] |
| Later | Bounce or stem render prints selected parts to audio. | [REAPER][R], [FL][F] |

## 6. Build in this order

1. Master fader and clip warning — catch overloads.
2. Mixer pan and meters — balance beats quickly.
3. Sample browser with preview — find sounds faster.
4. Insert effects — shape tone and dynamics.
5. Clip gain and pitch — fit each chop.
6. Automation — build transitions.
7. Group buses — mix drums together.
8. Sends and returns — share space across tracks.

[R]: https://dlx.reaper.fm/userguide/html/
[L]: https://www.ableton.com/en/live-manual/12/live-concepts/
[LC]: https://www.ableton.com/en/live-manual/12/clip-view/
[LM]: https://www.ableton.com/en/live-manual/12/the-mixer/
[B]: https://www.bitwig.com/userguide/latest/the_window_body/
[BT]: https://www.bitwig.com/userguide/latest/the_window_menus_transport_area/
[BM]: https://www.bitwig.com/userguide/latest/the_mix_view/
[C]: https://www.steinberg.help/api/khub/documents/O4PvzgK5U8lOyn4ANi_gKg/content#page=83
[CM]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/mixconsole/mixconsole_mixconsole_window_r.html
[CW]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/customizing/customizing_workspaces_c.html
[CT]: https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/playback/playback_transport_panel_sections_r.html
[F]: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/toolbar_panels.htm
[FM]: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/mixer.htm
[FV]: https://ww2.image-line.com/fl-studio-learning/fl-studio-online-manual/html/menu_view.htm
[FB]: https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/browser.htm
