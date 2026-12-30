# Track groups, returns and master channels

A **summing group** combines its children's main outputs. A **send** taps some signal for a second path, commonly shared reverb or delay. The **master** combines the final mix. Live also uses A and B for DJ crossfader assignments. Bitwig has a similar A/B mix selector. These assignments are independent of effects sends. [Live mixer][live] · [Logic sends][logic-send] · [Bitwig mixer][bit-mix]

## REAPER 7

- **Groups.** Click the small folder-state button on a track above its children and mark the last child with the same kind of button. You can also drag track headers onto the middle of the parent header, or right-click and use **Move tracks to folder**. Drag across the folder boundary to move tracks out. Create a folder on a child to nest it. The guide specifies no depth limit. Children indent, and the arrow cycles through expanded, minimized and collapsed views. The parent lane shows optional faint combined peaks. Tracks can have their own colours. [REAPER guide, §5.13][reaper]
- **Sound.** Children feed the parent, which has volume, mute, solo and effects. Muting the outer folder silences the nested mix. Soloing the folder plays its contents, and default Solo in Place includes sends. Clicking the folder-state button back to ordinary removes the folder status and keeps the tracks. Child solo with a muted ancestor and populated-folder deletion are **not confirmed**. [REAPER guide, §§2.14, 5.13 and 6.24][reaper]
- **Returns and master.** Make ordinary tracks as returns, so there are no dedicated A/B returns to start. Drag **Route** to the destination or add a send in its routing window. Mixer send knobs control level. Default tap is post-fader/post-pan, with two pre-fader choices. Groups and returns can send to other tracks. Factory send gain is **not confirmed**. The master is in the mixer and can be pinned at the top of Arrange via **View > Master Track** (`Ctrl+Alt+M`). It has a fader, meters with peak indication, FX and mono/stereo. Dedicated dim is **not confirmed**. [REAPER guide, §§1.11, 2.24 and 17][reaper]

## Ableton Live 12

- **Groups.** Select tracks or existing groups and use **Edit > Group Tracks** (`Ctrl+G`). Drag headers in or out. The fold button hides the indented children, and Arrange shows a clip overview. A menu command applies the group's colour to its tracks and clips. Maximum depth is **not confirmed**. Delete removes the contents. **Ungroup Tracks** keeps them. [Tracks manual][live-tracks]
- **Sound.** The group has mixer controls and effects. Tracks with custom output routing can bypass it. Parent mute cuts the summed path. A pre-mixer send can stay audible after the sending track is switched off. Solo generally isolates the selected path and Solo in Place keeps returns audible. Exact nested solo and mute precedence is **not confirmed**. [Tracks][live-tracks] · [Mixer][live]
- **Returns and main.** The factory set has two returns. The manual shows A Reverb and B Delay. Returns and Main sit at the right of Session and bottom of Arrangement. Clip tracks and groups have send knobs, post-mixer by default, with a Pre/Post switch per return. Return-to-return sends are disabled initially and can be enabled. Exact starting send gain is **not confirmed**. Main has a fader, meter and effects. Dedicated mono, dim and a clip light are **not confirmed**. [Factory set][live-default] · [Mixer][live]

## Bitwig Studio

- **Groups.** Use **Add > Add Group Track** or select tracks and press `Ctrl+G`. Drag track headers to move them. Groups can contain groups. Maximum depth and exact drag boundary are **not confirmed**. The folder icon folds the children, tracks have editable colours, and the group lane shows editable clip summaries. `Ctrl+Shift+G` unpacks the group. Ordinary group deletion is **not confirmed**. [Tracks][bit-tracks] · [Arranger][bit-arrange]
- **Sound and outputs.** Groups have a device chain and mixer controls. Exact nested mute and solo rules are **not confirmed**. Add FX tracks for shared effects. Mixer knobs on tracks and groups start in **Auto**, following the return's default post-fader setting. You can choose Pre or Post. FX tracks can send to other FX tracks. Factory FX count and initial send gain are **not confirmed**. The crown-marked Master has volume, metering and devices in the Mixer. Native mono, dim and clip light are **not confirmed**. [Tracks][bit-tracks] · [Mixer][bit-mix] · [FX sends][bit-fx]

## Cubase Pro 15

- **Groups.** Use **Add Track > Folder**, drag tracks or folders in or out, and use the expand/collapse button. Folder colour inheritance is optional. The closed lane can show blocks or event details. Enable **Group Channel** to add summing, inserts and a group fader. The lane can then show automation. Plain folders mute or solo their contents. With a group channel enabled, routing matters. Disabling it keeps the folder and sends enclosed outputs to Main Mix. The depth limit, populated-folder deletion and exact nested solo precedence are **not confirmed**. [Folder tracks][cub-fold] · [Pro manual, pp. 222–224 and 544][cub-pro]
- **Returns and master.** Add Effect Channels in the project or Audio Connections. In MixConsole, select a destination, switch the send on and adjust the slot level. Groups and effect channels can send. Pre/post is selectable and the default send level is configurable. Factory gain and initial FX count are **not confirmed**. Stereo Out is in MixConsole with a fader, meters and inserts. Control Room handles monitor mono and dim. A dedicated Stereo Out clip light is **not confirmed**. [Pro manual, pp. 44–45, 434–492 and 520–558][cub-pro]

## Logic Pro for Mac

- **Groups.** Select tracks and use **Track > Create Track Stack** (`Shift+Command+D`). Drag headers in or out. Either stack type can nest inside either type. The disclosure arrow hides the indented tracks and leaves a combined overview. A Folder Stack links volume, mute and solo. A Summing Stack routes through an aux with fader, mute, solo, effects and sends. Folder mute preserves child states. Nested child-solo precedence and ordinary deletion are **not confirmed**. **Flatten Track Stack** keeps children and can retain processed aux routing. Users report a two-stack depth limit. [Stack overview][logic-stack] · [Editing][logic-edit] · [Nesting discussion][logic-forum]
- **Returns and master.** Choose a numbered bus on a Mixer send knob. Aux strips can send onward. Choose Pre Fader, Post Fader or Post Pan. Initial aux count and send gain are **not confirmed**. The Mixer has output strips for level, meters, peaks and inserts. The separate Master strip has overall level and Dim. Dedicated mono is **not confirmed**. [Sends][logic-send] · [Channel controls][logic-controls]

## What to copy for the Windows app

1. Put a folder button on the track row and offer **Group Selected** with `Ctrl+G`.
2. Allow nested drag-and-drop with a clear insertion line and indentation preview.
3. Fold with a chevron and show a dim, read-only clip overview.
4. Give every group a name, volume, meter, mute, solo and inserts. Feed the immediate parent automatically.
5. Solo a child through its ancestors and returns. Solo a parent to hear its unmuted subtree.
6. Parent mute stops its subtree's dry sound and new sends, preserving child settings.
7. Ungroup promotes children one level. Confirm deletion of the whole subtree.
8. Provide two post-fader knobs on tracks and groups, initially off (−∞ dB).
9. Label the returns **A Reverb** and **B Delay**. Use fully wet effects and route both straight to Master.
10. Pin Master above the timeline. Give it a fader, inserts, stereo meter and resettable clip light, plus monitor mono and dim.

## Mistakes and complaints to design around

- **REAPER.** Dropping just outside the folder's target can reorder tracks instead of nesting them. Preview the destination before release. [REAPER guide, §5.13][reaper]
- **Live.** Delete takes the children with it. Enabled return sends can create runaway feedback. Make both actions hard to trigger accidentally. [Tracks][live-tracks] · [Mixer][live]
- **Bitwig.** Users reported losing returns when soloing. Keep the soloed signal's effects audible. [User report][bit-forum]
- **Cubase.** A user reported that a rendered track still looked grouped but escaped group solo after its output changed. Show the actual destination. [Steinberg forum][cub-forum]
- **Logic.** The nesting alert confused a user, and Flatten can leave the mix routed through an aux. Explain both depth and routing changes in the action itself. [Nesting discussion][logic-forum] · [Editing][logic-edit]

[reaper]: https://dlx.reaper.fm/userguide/html/
[live]: https://www.ableton.com/en/live-manual/12/mixing/
[live-tracks]: https://www.ableton.com/en/live-manual/12/tracks/#group-tracks
[live-default]: https://help.ableton.com/hc/en-us/articles/209067189-Default-Set-and-Template-Sets
[bit-tracks]: https://www.bitwig.com/userguide/latest/intro_to_tracks/
[bit-arrange]: https://www.bitwig.com/userguide/latest/arranger_clips_and_the_browser_panel/#meta-clips-and-group-tracks-in-the-arranger
[bit-mix]: https://www.bitwig.com/userguide/latest/the_mix_view/
[bit-fx]: https://www.bitwig.com/userguide/latest/other_mixing_interfaces/#inspecting-fx-tracks-and-fx-track-sends
[bit-forum]: https://www.kvraudio.com/forum/viewtopic.php?start=30&t=628579
[cub-fold]: https://www.steinberg.help/api/khub/documents/LYynavgUIPL5PnoeHbRthg/content#page=152
[cub-pro]: https://www.steinberg.help/api/khub/documents/O4PvzgK5U8lOyn4ANi_gKg/content#page=45
[cub-forum]: https://forums.steinberg.net/t/folder-group-routing-question/1029020
[logic-stack]: https://support.apple.com/my-mm/guide/logicpro/lgcp9bc4b63d/mac
[logic-edit]: https://support.apple.com/en-euro/guide/logicpro/lgcp5bafa811/mac
[logic-send]: https://support.apple.com/en-asia/guide/logicpro/lgcp8ea0091c/10.7/mac/11.0
[logic-controls]: https://support.apple.com/en-qa/guide/logicpro/lgcpbc219210/mac
[logic-forum]: https://www.logicprohelp.com/forums/topic/163003-maximum-track-stack-nesting-level-reached/
