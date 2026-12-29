# Keyboard shortcuts plan

The owner's idea (29 Dec 2026): offer the usual keys from Bitwig, Ableton Live, Reaper and Cubase as starting sets,
and let people change any key to their liking. **Built on 29 Dec 2026, in Options under Keyboard shortcuts.** The things
the Groovebox can't do yet, further down, are still to come. Every key as it is now is in [keyboard-shortcuts.md](keyboard-shortcuts.md).
Bitwig's keys marked **?** were left out of its set.

![The settings page](daw-keys/settings-page.png)

## How it would work

- **Starting sets**: Groovebox (today's keys), Bitwig, Ableton Live, Reaper and Cubase.
- **Your own keys go on top.** They're kept apart from the set, so they stay when another set is picked, and any one of
  them can be put back. A whole arrangement can be saved under a name, the way layouts and themes are.
- **To change one**: click it and press the keys. If they're taken in the same place, it says by what, and asks.
  The same key can do one thing in the studio and another in the sampler.
- **Pop-up names, menus and the Space tag** show whatever the key is now.
- **Playing the pads**: while the sampler's Keyboard switch is on, letters and numbers play pads. A shortcut that's a
  letter by itself needs Shift too, which is what Ableton Live does.
- **Always the same**: Esc, Tab, and Enter on a button, so nobody can lock themselves out.
- **Every window** follows the same keys, as the choice is kept with the other settings.

## The mouse wheel

In Ableton Live and Cubase, Ctrl and the wheel zooms along the music. Here it zooms the whole window. In Bitwig that's
Ctrl+Alt and the wheel. In Reaper the wheel alone does it, as it does here, and Ctrl and the wheel zooms up and down.
Suggestion: in those two sets, Ctrl and the wheel zooms along the music over a waveform or the studio's tracks, and the
whole window everywhere else. Ctrl with + and - always does the whole window, except in Bitwig's set, where Ctrl with
+ and - zooms along the music over the tracks.

## Things the Groovebox can already do

A dot means no key was found, not that there isn't one. **none** means the program really has no key for it. **?** means it comes from someone else's list and not the
maker's own pages, so it needs checking in the program before it's used.

| What | Groovebox now | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Play or stop | Space | `Space`, `P` | `Space` | `Space` | `Space` |
| Record (for us, Grab) | · | `F9` **?** | `F9`, `Ctrl+Shift+F9` | `Ctrl+R` | `Numpad *` |
| Undo | Ctrl+Z | `Ctrl+Z` **?** | `Ctrl+Z` | `Ctrl+Z` | `Ctrl+Z` |
| Another one after it | Ctrl+D | `Ctrl+D` | `Ctrl+D` | `Ctrl+D` | `Ctrl+D` |
| Take it off | Delete | `Delete`, `Backspace` **?** | `Delete` | `Delete` | `Delete`, `Backspace` |
| Move left | Left | `Left`, `Alt+Left` | `Left` | `Numpad 4` | `Ctrl+Left` |
| Move right | Right | `Right`, `Alt+Right` | `Right` | `Numpad 6` | `Ctrl+Right` |
| Move left a little | Shift+Left | `Shift+Left`, `Alt+Shift+Left` | `Alt+Left` | none | · |
| Move right a little | Shift+Right | `Shift+Right`, `Alt+Shift+Right` | `Alt+Right` | none | · |
| Loop on or off | · | `Shift+L` | `Ctrl+L` | `R` | `Numpad /` |
| Snap on or off | · | `S` | `Ctrl+4` | `Alt+S` | `J` |
| Finer grid | · | `.` | `Ctrl+1` | none | · |
| Wider grid | · | `,` | `Ctrl+2` | none | · |
| Reverse | · | · | `R`, `Shift+R` | none | · |
| Cut here (sampler) | · | `Ctrl+E` | `Ctrl+E` | `S` | `Alt+X` |
| Mute the track | · | `Shift+M` | `0`, `F1`, `F2` | `Alt+M` | `M` |
| Add a track | · | `Ctrl+Shift+T` **?** | `Ctrl+T` | `Ctrl+T` | `T` |
| Zoom in along the music | wheel, + | `Plus`, `Ctrl+Plus` | `+` | `+`, `Up`, `Wheel` | `H`, `Ctrl+Wheel` |
| Zoom out along the music | wheel, - | `Minus`, `Ctrl+Minus` | `-` | `-`, `Down`, `Wheel` | `G`, `Ctrl+Wheel` |
| Show all of it | · | · | `W`, `H` | `Ctrl+Page Down` | `Shift+F` |
| New | · | `Ctrl+N` **?** | `Ctrl+N` | `Ctrl+N` | `Ctrl+N` |
| Open | · | `Ctrl+O` **?** | `Ctrl+O` | `Ctrl+O` | `Ctrl+O` |
| Save | Ctrl+S (visuals) | `Ctrl+S` **?** | `Ctrl+S` | `Ctrl+S` | `Ctrl+S` |
| Finish | · | `Ctrl+Shift+B` **?** | `Ctrl+Shift+R` | `Ctrl+Alt+R` | · |
| Options | · | `Ctrl+,` **?** | `Ctrl+,` | `Ctrl+P` | · |
| Search | Ctrl+F | · | `Ctrl+F` | `?` | `Ctrl+F` |
| Full screen | F11 (visuals) | · | `F11` | `F11` | · |
| Library | · | `Alt+B` **?** | `Ctrl+Alt+B`, `Ctrl+Alt+5` | `Ctrl+Alt+X` | `F5` |
| Equaliser or DJ mixer | · | `M` **?** | `Ctrl+Alt+M` | `Ctrl+M` | `F3`, `Alt+F3` |
| Effects | · | `D` **?** | `Ctrl+Alt+4`, `Ctrl+Alt+L` | `Shift+F` | `F11` |
| Choose all the songs | Ctrl+A | `Ctrl+A` | `Ctrl+A` | `Ctrl+A` | `Ctrl+A` |
| Letters play the pads | switch in the sampler | `Caps Lock` | `M` | `Alt+B` | `Alt+K` |
| Whole window bigger | Ctrl++, Ctrl+wheel | · | `Ctrl++` | none | · |
| Whole window smaller | Ctrl+-, Ctrl+wheel | · | `Ctrl+-` | none | · |

## Things it can't do yet

These need building before a key means anything. The ones most worth having first are solo, and
choosing several at once. Redo, copy, cut, paste and split were built in the studio on 29 December 2026.

| What | Groovebox now | Bitwig | Ableton Live | Reaper | Cubase |
|---|---|---|---|---|---|
| Mute one sample | · | `Alt+A` | `0` | `Alt+M` | `Shift+M`, `Alt+M` |
| Solo a track | · | `Shift+S` | `S`, `Shift+S` | none | `S` |
| Rename | · | `Ctrl+R` **?** | `Ctrl+R` | none | `F2`, `Alt+F2` |
| Metronome | · | · | `O`, `Shift+O` | none | `C` |
| Tap tempo | · | · | none | none | `Shift+Space` |
| Save as | · | `Ctrl+Shift+S` **?** | `Ctrl+Shift+S` | `Ctrl+Alt+S` | `Ctrl+Shift+S` |
| Join | · | `Ctrl+J` **?** | `Ctrl+J` | `Ctrl+Shift+G` | · |
| Group | · | `Ctrl+G` **?** | `Ctrl+G` | `G` | `Ctrl+G` |
| Ungroup | · | `Ctrl+Shift+G` **?** | `Ctrl+Shift+G` | `U` | `Ctrl+U` |
| Zoom to what’s chosen | · | · | `Z`, `Shift+Z` | `Ctrl+Page Up`, `Ctrl+Numpad +` | `Alt+S` |

## How it would be built

1. One list of everything that can have a key, with its name and where it works (`src/actions.ts`). Today the keys are
   spread over about 15 files, so this is most of the work.
2. One place that listens for keys and works out what they mean, in every window.
3. The sets, as small lists of keys for those actions. A test makes sure no set has the same key twice in one place.
4. The settings page, opened from Options and from the Menu.
5. `keyboard-shortcuts.md` made from the list in step 1, so the record can't fall behind.
6. Then the missing things above, one at a time, each with its keys ready.

## Where the keys came from

`daw-keys/` has everything found, with the page each came from: Bitwig Studio 6, Ableton Live 12, Reaper 7.86 and Cubase
Pro 15, all for Windows with a US keyboard. Codex did the looking up. Its briefs are in `codex/`. A sample was checked
again on the makers' own pages: Ableton's shortcut chapter, Bitwig's guide, Cubase's Edit and Transport pages, and Reaper's guide.
Reaper's gaps were filled from the full list it makes itself (Shift+F1), saved by the owner from 7.86. Its
C key belongs to an add-on, so it's left out. Keys are facts anyone can use, but the sets would only
use the programs' names to say what they're like, with no logos, and say that we aren't connected with them.
