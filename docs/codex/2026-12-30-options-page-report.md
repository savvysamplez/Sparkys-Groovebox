# Settings for a desktop music app

Keep the owner's top tabs and global search. Use eight short tabs, with a local section list where a tab needs several pages. Give shared settings such as audio routing a single home. The aim is to make an unfamiliar setting reachable by browsing, searching or following a link from the feature that uses it.

## What other apps do

| App | Navigation, search, changes and reset |
| --- | --- |
| Ableton Live 12 | Settings tabs divide audio, library, plug-ins and other topics. Ableton's Windows reset procedure moves the preferences file aside. Global settings search and a changed-only view are unconfirmed. [Manual](https://www.ableton.com/en/live-manual/12/first-steps/) · [Reset guide](https://help.ableton.com/hc/en-us/articles/209070609-How-to-reset-Live) |
| Bitwig Studio | A top Dashboard tab opens Settings, with pages in a side list. Editing shortcuts exposes a Save button for a named mapping set. App-wide settings search, change tracking and reset are unconfirmed. [Dashboard guide](https://www.bitwig.com/userguide/latest/the_dashboard/) |
| REAPER | Preferences has nested pages such as Audio → Device and Plug-ins → VST. Cockos documents a search that also matches help shown on hover. The results display, change markers and reset behaviour are unconfirmed. [Quick-start guide](https://www.reaper.fm/guides/REAPER%20Quick%20Start.pdf) · [Cockos release notes](https://www.reaper.fm/download-old.php?ver=6x) |
| Cubase Pro 15 | A navigation list opens one settings page at a time. Apply saves without closing, Cancel discards pending edits, and Defaults resets the active page. Preferences can be saved as presets covering selected pages. In-dialog search and change markers are unconfirmed. [Preferences manual](https://www.steinberg.help/r/cubase-pro/15.0/en/cubase_nuendo/topics/preferences/preferences_the_preferences_dialog_r.html) |
| rekordbox 7 | Preferences groups options by category, with tabs inside categories such as View and Controller. Some options depend on the plan or version. Settings search, general change tracking and a reset to defaults are unconfirmed. [Manual, Preferences](https://cdn.rekordbox.com/files/20260409151936/rekordbox7.214_manual_EN.pdf#page=223) |
| Serato DJ Pro | Setup has top tabs such as Audio and Mixer, with MIDI appearing when hardware is connected. Settings search, change tracking and a general reset are unconfirmed. [Setup manual](https://support.serato.com/hc/en-us/articles/234992348-Setup-screen) |
| Traktor Pro 4 | A long left-hand category list opens separate pages and can add hardware-specific pages. Import and export can target selected categories. The manual documents a global reset that also restores layout. Settings search and change markers are unconfirmed. [Manual, Preferences](https://docs.native-instruments.com/pdf-guides/traktor/Traktor-Pro-4-Manual-English-170724.pdf#page=165) |
| VirtualDJ | A Settings sidebar includes Options, which has category buttons and a search field that shows matching settings. Modified rows have an X that restores the individual default. The PDF also shows Show modified and Reset all. [Options manual](https://virtualdj.com/manuals/virtualdj/settings/options.html) · [PDF screenshot](https://virtualdj.com/files/VirtualDJ_User_Manual.pdf#page=238) |
| VS Code | User and Workspace tabs select the scope. A category tree and live search narrow the editable list. Changes apply immediately, with a coloured marker and a Modified filter. The row menu resets a setting, and clearing the relevant settings file resets that scope. [Settings docs](https://code.visualstudio.com/docs/configure/settings) |
| Windows 11 | A sidebar opens category pages with grouped controls or cards. Search surfaces settings, and supported Copilot+ PCs can also match phrases describing a task. A Settings-wide list of changes and reset to defaults are unconfirmed. [Microsoft Support](https://support.microsoft.com/en-us/windows/experience/exploring-windows-settings) |
| IntelliJ IDEA | A searchable category tree opens settings pages. Search shows matching categories and highlights the setting in its page. Apply keeps the dialog open, Cancel discards pending edits, and Restore Default Settings is available in the File menu. A changed-only view is unconfirmed. [Settings docs](https://www.jetbrains.com/help/idea/settings-preferences-dialog.html) · [JetBrains guide](https://www.jetbrains.com/guide/java/tutorials/configuring-intellij-idea/configuring-preferences-settings/) |

This was a desk review. The sources did not establish recurring product-specific complaints or consistently document when edits take effect. The usability evidence below describes problems observed with the patterns themselves.

## What the guidance supports

Top tabs work for a few distinct areas with short names. Hidden overflow costs an extra action and makes tabs easier to miss. NICE advises a single row. There is no fixed count in these sources. Width, labels and text scaling determine what fits. A side list takes horizontal space but accommodates more and longer labels, as Traktor's preferences illustrate. Two levels are enough for this app's proposed structure. Keep the tab and section controls visually distinct so the current location is clear. [NN/g on tabs](https://www.nngroup.com/articles/tabs-used-right/) · [NICE tabs](https://design-system.nice.org.uk/components/tabs/) · [Traktor manual](https://docs.native-instruments.com/pdf-guides/traktor/Traktor-Pro-4-Manual-English-170724.pdf#page=165)

Collapsing specialist options can make a page easier to scan. GOV.UK reports that some people interpret a disclosure as a link away from the page, so keep common controls visible and label the disclosure clearly. VS Code demonstrates a changed-only filter, editable search results and links to individual settings. Baymard's retail search tests support matching alternative names and misspellings. That is a useful analogy for settings search. [GOV.UK Details](https://design-system.service.gov.uk/components/details/) · [VS Code settings](https://code.visualstudio.com/docs/configure/settings) · [Baymard search research](https://baymard.com/research-articles/ecommerce-search-query-types)

## The proposed layout

| Tabs in order | Sections in order |
| --- | --- |
| Audio | Devices, Routing, Latency |
| Library | Music folders, Import, Analysis |
| Groovebox | Auto mix, Transitions, Track selection |
| DJ | Decks, Mixer, Controllers |
| Sampler | Pads, Sample folders, Playback |
| Studio | Recording, Editing, Export |
| Effects | Plug-ins, Scanning, Performance |
| Interface | Appearance and themes, Visuals, Keyboard shortcuts |

Open on Audio the first time, then remember the last tab and section. Keep search above the single row of tabs. Show a short section list on the left and only the selected page on the right, with local scrolling if needed. Skip the list while a tab has just one populated page. At 1000 × 600, give controls most of the width. At larger Windows text scales, move section navigation into a labelled selector above the page if space is tight. If tabs cannot fit at that scale, present the same eight destinations in a vertical list. On a 4K TV, cap the form width and honour Windows scaling so rows stay readable.

Use WAI's tab keyboard pattern with arrow keys, a visible focus indicator and the selected state announced. Give controls accessible labels, announce updated result counts without moving focus and test the full flow with keyboard and Narrator. Links from the app should open the exact setting by a stable ID, reveal its group, focus the control and briefly mark its row. [WAI tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) · [VS Code setting links](https://code.visualstudio.com/docs/configure/settings)

### Search

1. Search every tab as the user types. Match titles, descriptions, paths and aliases such as “sound card” for audio device. Rank exact titles first, then other text and aliases. Use near matches for small slips such as “latncy”.
2. Show each setting's name, location and matched words. For aliases, show a short hint such as “Matched ‘sound card’”. Let people edit simple controls in place. For routing and other controls that need context, offer **Open setting**, using the same focus and highlight as a link from the app.
3. Keep the query visible. For no matches, offer a credible spelling suggestion if one exists, and give people ways to clear the search, remove any active filter or return to browsing.

### Changes and rollout

Save routine edits immediately. Ask for Apply before disruptive audio changes and flag settings that need a restart. Label saved values that differ from their defaults **Changed** and offer a global **Changed only** filter. Show the default alongside the row's reset action. Put specialist controls in a collapsed **Advanced** group where needed, with an explanation of when to use them. Include them in search and in Changed only.

Build the tabs, populated pages, accessible controls, global search with aliases, setting links, per-setting resets and Changed only for the existing 40 settings. Check typical tasks at minimum size and TV scaling. Add typo matching once real queries show where it helps. Add section resets as sections grow, with confirmation showing what will reset. Add a global reset only when needed, with a preview and a way to restore the previous settings.
