# Keys and mouse shortcuts

The record of every key the Groovebox uses. **Look here before giving something a key, and change this in the
same piece of work as the key.**

## Keys people can change

They're changed in Options, where each tab has a Shortcuts section. The list is in `src/actions.ts`, with the sets to start from.
A new action goes there, and what it does goes in `doing` in `App.tsx`, or `does` in `Studio.tsx` or `Wave.tsx`.
Buttons and menus are told which action they do, and show whatever its key is now.

- The same key can't do two things that can be reached at once. The studio and the sampler can each have their own use for one.
- The user's own keys come first, then the set's, and then the Groovebox's where they're still free.
- A set only has keys that the program's own makers list. Where each came from is in `daw-keys`, and the thinking is in
  [keyboard-shortcuts-plan.md](keyboard-shortcuts-plan.md).
- While the sampler's Keyboard switch is on, letters play pads, so a shortcut that's a letter by itself needs Shift too.
- While the studio's Keyboard switch is on, the four rows of keys play the synth, so shortcuts that are one of those by
  itself, or + or -, wait until it's off. Those with Ctrl or Alt, the space bar, the arrows and Delete still work.
- The number pad does what the usual keys do, unless it has a use of its own.

- The decks' keys don't work in the sampler's or the studio's window, as the decks aren't there. The keys for the queue
  and the eighteen-band equaliser do nothing there either.

A test checks that these tables match the list.

### Everywhere

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Play or stop | `Space` | `Space`, `P` | `Space` | `Space` | `Space` |
| Grab | · | · | `F9` | `Ctrl+R` | `Numpad *` |
| Other apps on or off | · | · | · | · | · |
| Mix into the next song | · | · | · | · | · |
| Skip to the next song | · | · | · | · | · |
| Mute everything | · | · | · | · | · |
| Search your songs | `Ctrl+F` | `Ctrl+F` | `Ctrl+F` | `Ctrl+F` | `Ctrl+F` |
| Go to your songs | · | · | · | · | · |
| Go to the studio | · | · | · | · | · |
| Go to the sampler | · | · | · | · | · |
| Eighteen-band equaliser | · | · | · | · | · |
| Effects | · | · | `Ctrl+Alt+L` | `Shift+F` | `F11` |
| Visuals | · | · | · | · | · |
| Show or fold away the library | · | · | `Ctrl+Alt+B` | `Ctrl+Alt+X` | `F5` |
| Show or fold away the queue | · | · | · | · | · |
| Options | · | · | `Ctrl+,` | `Ctrl+P` | · |
| Keyboard shortcuts | · | · | · | `?` | · |
| Make the window’s contents bigger | `Ctrl++` | `Ctrl++` | `Ctrl++` | `Ctrl++` | `Ctrl++` |
| Make the window’s contents smaller | `Ctrl+-` | `Ctrl+-` | `Ctrl+-` | `Ctrl+-` | `Ctrl+-` |
| Back to the usual size | `Ctrl+0` | `Ctrl+0` | `Ctrl+0` | `Ctrl+0` | `Ctrl+0` |

### DJ decks

These have no keys until you choose some, so letters can’t start a song by accident. They work in any window while
the DJ decks are showing.

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
| --- | --- | --- | --- | --- | --- |
| Play deck 1 | · | · | · | · | · |
| Cue deck 1 | · | · | · | · | · |
| Sync deck 1 | · | · | · | · | · |
| Key lock on deck 1 | · | · | · | · | · |
| Loop on deck 1 | · | · | · | · | · |
| Halve the loop on deck 1 | · | · | · | · | · |
| Double the loop on deck 1 | · | · | · | · | · |
| Hot cue 1 on deck 1 | · | · | · | · | · |
| Hot cue 2 on deck 1 | · | · | · | · | · |
| Hot cue 3 on deck 1 | · | · | · | · | · |
| Hot cue 4 on deck 1 | · | · | · | · | · |
| Hot cue 5 on deck 1 | · | · | · | · | · |
| Hot cue 6 on deck 1 | · | · | · | · | · |
| Hot cue 7 on deck 1 | · | · | · | · | · |
| Hot cue 8 on deck 1 | · | · | · | · | · |
| Play deck 2 | · | · | · | · | · |
| Cue deck 2 | · | · | · | · | · |
| Sync deck 2 | · | · | · | · | · |
| Key lock on deck 2 | · | · | · | · | · |
| Loop on deck 2 | · | · | · | · | · |
| Halve the loop on deck 2 | · | · | · | · | · |
| Double the loop on deck 2 | · | · | · | · | · |
| Hot cue 1 on deck 2 | · | · | · | · | · |
| Hot cue 2 on deck 2 | · | · | · | · | · |
| Hot cue 3 on deck 2 | · | · | · | · | · |
| Hot cue 4 on deck 2 | · | · | · | · | · |
| Hot cue 5 on deck 2 | · | · | · | · | · |
| Hot cue 6 on deck 2 | · | · | · | · | · |
| Hot cue 7 on deck 2 | · | · | · | · | · |
| Hot cue 8 on deck 2 | · | · | · | · | · |

### Studio and sampler

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Undo | `Ctrl+Z` | `Ctrl+Z` | `Ctrl+Z` | `Ctrl+Z` | `Ctrl+Z` |
| Save | `Ctrl+S` | `Ctrl+S` | `Ctrl+S` | `Ctrl+S` | `Ctrl+S` |
| Loop on or off | · | `Shift+L` | `Ctrl+L` | `R` | `Numpad /` |
| Snap on or off | · | `S` | `Ctrl+4` | `Alt+S` | `J` |
| Finer grid | · | `.` | `Ctrl+1` | · | · |
| Wider grid | · | `,` | `Ctrl+2` | · | · |
| Move left | `Left` | `Left`, `Alt+Left` | `Left` | `Numpad 4`, `Left` | `Ctrl+Left`, `Left` |
| Move right | `Right` | `Right`, `Alt+Right` | `Right` | `Numpad 6`, `Right` | `Ctrl+Right`, `Right` |
| Move left slowly | `Shift+Left` | `Shift+Left`, `Alt+Shift+Left` | `Alt+Left`, `Shift+Left` | `Shift+Left` | `Shift+Left` |
| Move right slowly | `Shift+Right` | `Shift+Right`, `Alt+Shift+Right` | `Alt+Right`, `Shift+Right` | `Shift+Right` | `Shift+Right` |
| Move left very slowly | `Ctrl+Left` | `Ctrl+Left` | `Ctrl+Left` | `Ctrl+Left` | · |
| Move right very slowly | `Ctrl+Right` | `Ctrl+Right` | `Ctrl+Right` | `Ctrl+Right` | · |
| Zoom in along the music | · | `+` | `+` | `+`, `Up` | `H` |
| Zoom out along the music | · | `-` | `-` | `-`, `Down` | `G` |
| Show all of it | · | · | `W` | `Ctrl+Page Down` | `Shift+F` |

### Studio

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Move up a track | `Up` | `Up` | `Up` | `Numpad 8` | `Up` |
| Move down a track | `Down` | `Down` | `Down` | `Numpad 2` | `Down` |
| Redo | `Ctrl+Y`, `Ctrl+Shift+Z` | `Ctrl+Y`, `Ctrl+Shift+Z` | `Ctrl+Y`, `Ctrl+Shift+Z` | `Ctrl+Shift+Z`, `Ctrl+Y` | `Ctrl+Shift+Z`, `Ctrl+Y` |
| Cut | `Ctrl+X` | `Ctrl+X` | `Ctrl+X` | `Ctrl+X` | `Ctrl+X` |
| Copy | `Ctrl+C` | `Ctrl+C` | `Ctrl+C` | `Ctrl+C` | `Ctrl+C` |
| Paste | `Ctrl+V` | `Ctrl+V` | `Ctrl+V` | `Ctrl+V` | `Ctrl+V` |
| Pick all of them | `Ctrl+A` | `Ctrl+A` | `Ctrl+A` | `Ctrl+A` | `Ctrl+A` |
| Split it in two | `Ctrl+E` | `Ctrl+E` | `Ctrl+E` | `S`, `Ctrl+E` | `Alt+X`, `Ctrl+E` |
| Another one after it | `Ctrl+D` | `Ctrl+D` | `Ctrl+D` | `Ctrl+D` | `Ctrl+D` |
| Take it off | `Delete` | `Delete` | `Delete` | `Delete` | `Delete`, `Backspace` |
| Follow the tempo | · | · | · | · | · |
| Open it in the sampler | · | · | · | · | · |
| Mute the track | · | `Shift+M` | `0` | `Alt+M` | `M` |
| Add a track | · | · | `Ctrl+T` | `Ctrl+T` | `T` |
| Make tracks taller | `Alt++` | `Alt++` | `Alt++` | `Alt++` | `Alt++` |
| Make tracks shorter | `Alt+-` | `Alt+-` | `Alt+-` | `Alt+-` | `Alt+-` |
| Put tracks in a group | `Ctrl+G` | `Ctrl+G` | `Ctrl+G` | `Ctrl+G` | `Ctrl+G` |
| Take a group apart | `Ctrl+Shift+G` | `Ctrl+Shift+G` | `Ctrl+Shift+G` | `Ctrl+Shift+G` | `Ctrl+Shift+G` |
| Solo the track | · | `Shift+S` | `S` | · | `S` |
| Show or put away the mixer | `Ctrl+M` | `Ctrl+M` | `Ctrl+Alt+M`, `Ctrl+M` | `Ctrl+M` | `F3`, `Ctrl+M` |
| Show or put away the transport | · | · | · | · | · |
| Show or put away the master | · | · | · | · | · |
| Show or put away a track’s rack | · | · | · | · | · |
| Metronome on or off | · | · | · | · | · |
| The computer’s keys play notes, on or off | · | `Caps Lock` | · | `Alt+B` | `Alt+K` |
| Go back to the start | · | · | `Home` | `Home`, `W` | `Numpad .` |
| New | `Ctrl+N` | `Ctrl+N` | `Ctrl+N` | `Ctrl+N` | `Ctrl+N` |
| Open | `Ctrl+O` | `Ctrl+O` | `Ctrl+O` | `Ctrl+O` | `Ctrl+O` |
| Finish | · | · | `Ctrl+Shift+R` | `Ctrl+Alt+R` | · |

### Sampler

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Cut here | · | `Ctrl+E` | `Ctrl+E` | `S` | `Alt+X` |
| Reverse | · | · | `R` | · | · |
| Fill pads | · | · | · | · | · |
| Letters play the pads, on or off | · | `Caps Lock` | `M` | `Alt+B` | `Alt+K` |
| Keys 1 to 8 play the other bank | · | · | · | · | · |

### Visuals

| What | Groovebox | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Full screen | `F11`, `F` | `F11`, `F` | `F11`, `F` | `F11`, `F` | `F11`, `F` |
| Next visual | `N`, `Right` | `N`, `Right` | `N`, `Right` | `N`, `Right` | `N`, `Right` |
| The visuals’ options | `F2` | `F2` | `F2` | `F2` | `F2` |

## Always the same

| Keys | What they do | Where |
|---|---|---|
| Tab, Shift Tab | Go to the next or last button | Windows' own |
| Enter | Press the button that Tab got to. The space bar does too, if Tab was just used | Windows' own, `App.tsx` |
| Esc | Close a menu, question or pop-up name, or let go of something being dragged | `Popups.tsx`, `Tip.tsx`, `Drag.tsx` |
| Esc | An area that fills the window goes back to its place. Visuals leave full screen, or close | `App.tsx`, `Visuals.tsx` |
| Up and down | Move through an open menu | `Popups.tsx` |
| 1 to 8 | Play the pads in the bank that's lit up, unless they're given something else to do | `App.tsx`, `press.ts` |
| Q to I, A to K | Play pads 1 to 8 and 9 to 16, in the sampler with its Keyboard switch on | `App.tsx`, `press.ts` |
| Enter or Space on a pad that Tab got to | Play it for as long as it's held | `App.tsx` |
| Shift click on samples in the studio | Pick one more, or leave one out. Then they move, copy and go together | `Studio.tsx` |
| Shift or Ctrl while dragging in the studio | Go slowly, and land anywhere | `Studio.tsx` |
| Double-click on a sample in the studio | Opens it in the sampler, or splits it there if that's chosen in Options | `Studio.tsx` |
| Z to / with the row above, Q to ] with the numbers, while the studio's Keyboard switch is on | Play the synth on the picked track, as two pianos. The rest of those rows do nothing | `notes.ts`, `SynthKeys.tsx` |
| + and -, while that's on | Up and down an octave. There's no F sharp by the P, as that's the + | `notes.ts` |
| Right-click on the studio's numbers | Choose how many beats are in a bar | `Studio.tsx` |
| Double-click on the loop bar over the studio's numbers | Go round all of it again | `Studio.tsx` |
| Up and Down in the studio's speed box | One beat a minute faster or slower | `Studio.tsx` |

Keys that a web browser would use, such as F5 to load the page again, are stopped by `isBrowsers` in `shortcuts.ts`.
In the Maths window the zoom changes only the size of the writing (`MathsWindow.tsx`). Music sites have the usual zoom
keys, from the browser inside them (`for_site` in `main.rs`).

## The mouse wheel

| Where | What it does | Where it's handled |
|---|---|---|
| Ctrl, anywhere | Zoom the window. Over a waveform or the studio's tracks it zooms along the music instead, in the Ableton Live and Cubase sets or if it's chosen | `writing.ts` |
| Ctrl and Alt, over a waveform or the studio's tracks | Zoom along the music, in every set | `writing.ts`, `Zoom.tsx` |
| A waveform or the sample | Zoom it. With Shift, move along it (not in DJ) | `Zoom.tsx`, `Booth.tsx` |
| The loop buttons on a DJ deck | Double or halve the loop | `Booth.tsx` |
| Any knob or slider, and the speaker and number beside the main volume | Turn it up or down, by about 5 in 100. With Shift, slowly. While a page is scrolling it carries on scrolling | `turning.ts` |

## Songs

| Keys | What they do | Where |
|---|---|---|
| Up, Down, Page Up, Page Down, Home, End | Move through the songs. With Shift, choose the ones on the way | `Songs.tsx` |
| Ctrl click, Shift click | Choose one more, or all of them up to there | `Songs.tsx` |
| Ctrl A | Choose them all | `Songs.tsx` |
| Enter | Play | `Songs.tsx` |
| Delete | Remove the chosen songs | `Songs.tsx` |
| Esc in the search | Clear it | `Songs.tsx` |
| Up and Down on a grip | Move that row | `Reorder.tsx` |

## Decks and DJ

| Keys | What they do | Where |
|---|---|---|
| Left and Right on a waveform | Go back or on 5 seconds | `Decks.tsx`, `Booth.tsx` |
| + and - on a waveform | Zoom the waveform | `Decks.tsx` |
| Left and Right on a mix's handles | Move it by a bar | `Decks.tsx` |
| Enter on a button that's held, such as nudge or a hot cue | Hold it | `Booth.tsx` |
| Delete on a hot cue, or a right-click | Clear it | `Booth.tsx` |

## Knobs and the bars between areas

| Keys | What they do | Where |
|---|---|---|
| Arrows on a knob | Turn it | `Controls.tsx`, `Booth.tsx` |
| Home on a knob, or double-click on any knob or slider | Back to its usual place | `Controls.tsx`, `Booth.tsx` |
| Shift or Ctrl while dragging | Slowly, very slowly | `Controls.tsx` |
| Arrows on a bar between areas | Change the size. Double-click puts it back | `Edge.tsx` |

## Make a visual, and Maths

| Keys | What they do | Where |
|---|---|---|
| Ctrl Z | Undo | `Creator.tsx`, `MathsWindow.tsx` |
| Ctrl S | Save | `Creator.tsx`, `MathsWindow.tsx` |
| Esc | Stop writing. In Make a visual, a second one closes it | `Creator.tsx`, `MathsWindow.tsx` |
