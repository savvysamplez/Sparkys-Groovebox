# Every option, section by section

Written 2026-12-30 from what each part of the app does today. `*` is one that can already be changed somewhere
in the app. The rest are new: most are fixed in the code now, and some need a little building.
The Options page itself, and the Groovebox, DJ, Sampler and Studio ones, were built on 2026-12-30. They're in `src/optionList.ts`, with what each is set
to at first in `src/settings.ts`. Anything new in a part of the app gets its options there and here in the same job.
Each line is the name, then what it's set to at first (`on`, `off`, a choice, or `=` for a slider), then its hint.

# Groovebox
## Starting and closing
### When it opens
- Open on * | How it was left | Or the DJ decks, or Auto mix
- Open the last list again * | on | Goes back to the list you had open
- Carry on with the last song * | on | Loads it where you left it, without playing
- Open the same windows again * | off | The ones that were open when it closed
- Put other windows where they were * | on | Each goes back to its place
- Put the main window where it was * | off | Or in the middle of the screen
- Open the visuals too * | off | Opens them with the Groovebox
### When it closes
- Ask while music is playing * | off | Checks before it stops the music
- Fade the music out * | off | Over 1, 2 or 4 seconds as it closes
### While it's open
- Keep the PC awake * | While playing | Stops Windows going to sleep
- Keep the screen on * | off | The visuals always do while music plays
- Stay in front of other windows * | off | Keeps the Groovebox on top
## Themes
### Theme
- Theme * | Groovebox | Choose one, or make your own
- Contrast * | =50% | How far apart the light and dark parts are
- Colour * | =50% | How strong the colours are
- Rounded corners * | =40% | From square to round
- Sixteen sample colours * | Change… | The colours of samples and pads
## Size and movement
### Size
- Writing and buttons * | Automatic | Grow with the window, or stay one size
- How much they grow * | =70% | At 0% they stay the usual size
### Movement
- Smooth movement * | on | Turn it off for less moving about
- Pictures a second * | As the screen | Fewer is easier on a slow PC
## Windows and layouts
### Areas
- Show the library * | on | The lists down the left
- Show the queue * | on | The songs coming up, down the right
- Fold the decks for other pages * | on | Leaves only the waves, to make room
- Layouts * | Choose… | The ready-made ones and your own
### Windows of their own
- Closing one puts it back here * | on | Its area comes back to the main window
- Share out the screens * | on | One window on each, when a layout has several
## Mouse
### Knobs and sliders
- Knobs or sliders * | Sliders | How the sampler's settings look
- Knobs turn by * | Up and down | Or round in a circle
- How far to drag a knob * | 160 px | Further is finer
- Wheel turns knobs * | on | Turn it over any knob or slider
- Size of each wheel click * | Normal | How far one click turns it
- Double-click puts it back * | on | Back to its usual setting
- Holding Shift slows it to * | 20% | For small changes
- Holding Ctrl slows it to * | 4% | For tiny changes
### Tips
- Show names on mouse-over * | on | What each button is
- How long before they show * | 0.3 s | How long the mouse has to rest
- Show the shortcut too * | on | The key for that button, if it has one
### Messages
- How long messages stay * | 8 s | The ones at the bottom
- Ask before removing songs * | on | Your files are never touched
## Song list
### Columns
- Artist * | on | Show this column
- Length * | on | Show this column
- BPM * | on | Show this column
- Key * | off | Show the key each song is in
- Date added * | off | Show when you added it
- File type * | off | Such as MP3 or FLAC
- Folder * | off | Show where the file is
### Rows
- Height of rows * | 36 px | Smaller shows more songs
- Stripes * | off | Shades every other row
- Mark played songs * | on | Shows what's been played this time
- Status * | on | Show this column
- BPM shown to * | Whole numbers | Or to one decimal place
- Write keys as * | Letters | C minor, or a number for mixing
### Using it
- Double-click * | Plays it | Or adds it to the queue
- Enter key * | Plays it | Or adds it to the queue
- Search looks in * | Title and artist | Or the file's name and folder too
- Clear the search with the list * | on | When you open another list
## Adding songs
### Folders
- Leave out short files * | Under 10 s | Such as samples, when you add a folder
- Look in folders inside * | on | All the way down
- Look for new songs * | When it opens | Or every 5 minutes too, or never
### Names
- Take names from * | Tags, then file | What's written in the file comes first
- Hide songs whose files are missing * | off | They come back when the file does
- Duplicates * | Remove… | Takes out songs you have twice
## Sound
### Playing through
- Speakers or headphones * | Windows' choice | Where the music comes out
- Close the sound after * | 10 s | So Windows can sleep once you've paused
### Loudness
- Loudest volume * | 100% | A limit for the volume slider
- Volume when it opens * | As it was | Or always the same
- Mono * | off | Both speakers play the same
## Other apps
### Sound from them
- Play them through here * | off | They get the equaliser and volume
- Which apps * | Choose… | Pick the ones that come through
- Turn on when it opens * | off | Starts ready to catch other apps
- Little green meter * | on | Moves with other apps' sound
- Stop listening when it's quiet * | 15 min | For music from outside
### Online
- Open sites in * | The Groovebox | Or your own web browser
- Your sites * | Change… | Add or take away sites
- Stay signed in * | on | Until you sign out
## Folders
### Where things are kept
- My Samples * | Open… | Your sampler sounds
- My Grooves * | Open… | Your studio work
- My Visuals * | Open… | The ones you make
- My Themes * | Open… | The ones you save
- My Racks * | Open… | The ones you save in the studio
### Safe copies
- Copy settings to a file * | Save… | To keep them, or for another PC
- Open settings from a file * | Open… | Takes the place of these
- Put every option back * | Put back… | Keeps your songs and files
## Shortcuts
### Keys
- Keys like * | Groovebox | Or Bitwig, Ableton, Reaper or Cubase
- Ctrl and the wheel zooms * | The window | Or the music, over a wave
- Your saved keys * | Choose… | Sets you've made
- Everywhere keys * | 20 keys | The ones that work on every page

All of these were built on 2026-12-30. Left out, and why:
- Room between rows: Height of rows does it.
- Rest when it can't be seen: it always does.
- Ask about unsaved work: nothing is lost, as the studio keeps its work and the visual maker already asks.
- Leave out files named: it needs a box to type in, which no option has yet. Filter does it by hand.
- Match them to: every song is measured against −14 LUFS when it's added, so they'd all have to be done again.
- Moving the My… folders: pads and grooves point at the files in them. The buttons open them instead.

# DJ
## What plays next
### Order
- Shuffle * | off | Favours songs close in tempo
- Matching keys * | off | Picks songs whose notes go well together
- Don't replay played songs * | on | Until everything has played
- Repeat * | on | Starts again once everything has played
- Keep the same artist apart | off | At least five songs between them
### Queue
- When the queue runs out * | Carry on | Or stop, or go to another list
- Double-click adds | At the end | Or to play next
- Keep the queue for next time | off | It's there when you open again
## How songs mix
### The mix
- Mix style * | Automatic | Or a plain fade, or back to back
- Length of beat matched mixes * | Automatic | From 1 bar to 8
- Length of plain fades * | Automatic | For songs with no beat to match
- Songs too far apart | Echo out | Or fade, or cut
- Swap the bass over | on | Only one song's bass at a time
- Bass is below | 170 Hz | Where the swap happens
- No clashing singers * | off | So two people aren't singing at once
### Speed
- Speed change limit * | 8% | The most a song is changed to match
- Back to normal speed * | In 16 beats | How soon after a mix
- Match double and half speed | on | 70 BPM goes with 140
### Each song
- Song ends * | Skip silence | Or play it all
- Most time for each song * | No limit | Then it mixes into the next
- Your mix points * | Use them | Where you marked a song to come in or out
- Mix now waits for | The next bar | Or the next beat, or nothing
## Decks
### Playing
- Load a song on a playing deck * | Always | Or ask first, or never
- Play when it's loaded * | off | Starts as soon as it's ready
- Put the cue at * | The first bar | Or the first sound, or the very start
- At the end of a song * | Stop there | Or go back to the cue
- Clicking the small wave * | Goes there | Or only while it's stopped
### Cue and play buttons
- Cue button * | Hold to play | Or only mark the place, and go back and stop
- Play button | Plays at once | Or on the next beat
- Stopping a song * | At once | Or slows down like a record, over ½ to 4 seconds
### Time and names
- Time shown * | Left | Or how much has played, or both
- Tenths of a second * | on | On the deck's clock
- Warn near the end * | 30 s | The time flashes
- Show the artist * | on | Under the title
## BPMs and keys
### Finding them
- Find BPMs by itself * | off | Checks every song you add
- Find keys by itself | With Matching keys | Listens for which notes a song uses
- Work while music plays | on | Turn it off on a slow PC
- Try again after a problem | 4 times | Before it gives up on a song
### BPM range
- Lowest BPM | 70 | Slower ones are doubled
- Highest BPM | 180 | Faster ones are halved
### On the decks
- BPM shown to * | 0.1 | Or whole numbers, or 0.01
## Tempo and sync
### Tempo slider
- How far it goes * | ±8% | On each deck, when it opens
- Up is * | Faster | Or slower, as on many decks
- Each wheel click * | 0.1% | Over the slider
- Catches at zero * | on | Easy to find the usual speed
- Put it back for each song * | on | Starts each one at 0%
### Sync
- Sync * | Beats | Or the tempo only
- Keep bars in step * | off | Not only the beats
- Match double and half speed * | on | 70 BPM goes with 140
### Key lock
- Key lock when it opens * | on | Notes stay the same as the tempo changes
### Nudge
- Nudge by * | 4% | While you hold the button
- Turning the record nudges it | off | While it's playing
## Hot cues
### Pads
- How many * | 8 | On each deck
- Pressing one while stopped * | Plays while held | Or goes there and plays
- Snap to beats * | on | Lands on the nearest beat
- Clear with * | A right-click | Or Shift and a click
- Ask before clearing * | off | They're saved with the song
- Colours * | One each | Or all the same
## Loops
### Loop
- Loop size when it opens * | 4 beats | From a quarter to 32
- Snap to beats * | on | For loops you press
- In and Out snap too * | on | For loops you mark yourself
- Leave a loop | Right away | Or at the end of it
- Smallest * | ¼ beat | On the buttons
- Biggest * | 32 beats | On the buttons
## Mixer
### Tone knobs
- Low meets middle at * | 250 Hz | Where the bass knob stops
- Middle meets high at * | 2.5 kHz | Where the high knob starts
- Most a knob turns up * | 6 dB | How far each one goes
- All the way down * | Cuts it out | Or only turns it down
### Faders
- Crossfader * | Smooth | Or sharp, for scratching
- Crossfader the other way * | off | Swaps left and right
- Crossfader on * | on | Turn it off to use the volumes only
- Volume sliders * | Smooth | Or even all the way, or quick near the top
- Put the mixer back for each song * | off | The knobs go back to the middle
### Meters
- Meters show * | Each deck | Or what comes out
- Hold the highest * | off | Leaves a line at the top
- Falls * | Normal | How quickly it drops
## Equaliser
### Bands
- Bands in use * | 5 | Or 18 for finer changes
- Neighbours move too * | Near ones | How many follow the one you drag
- Most up or down | 12 dB | How far each one goes
- Your settings * | Choose… | The ready-made ones and your own
## Effects
### Window
- Stay in front of the decks * | on | And minimised with them
### Plugins
- Order * | By type | How the list is sorted
- Look for plugins in | Usual folders | Add your own folders
- Check for new ones | When it opens | Or only when you ask
- Leave out one that keeps stopping * | on | So the music carries on
## Waves
### Close-up waves
- Zoom when it opens * | 90 | How much you can see
- Wheel zooms * | on | Over the waves
- Colours * | Bass, mid, high | Or all one colour
- Beat lines * | on | With thicker ones for bars
- Where it's heard * | The middle | Or nearer the left
- Drag to move the song * | on | Turn it off to stop slips
### Small waves
- Show cues and loops * | on | On the whole song
- Show mix points * | on | Where Auto mix comes in and out
## Turntables
### Records
- Show the turntables * | off | In Auto mix
- Moving arm * | on | Works its way in as a song plays
- Records turn at * | 33⅓ | Or 45
- Cover pictures | on | On the record's label
### By hand
- Turn the record to move the song * | on | On the DJ decks
## Shortcuts
### Keys
- Mix into the next song * | No key | While Auto mix is on
- Skip to the next song * | No key | While Auto mix is on
- Play deck 1 * | No key | Yours to choose
- Play deck 2 * | No key | Yours to choose
- Cue on each deck * | No key | Yours to choose
- Sync on each deck * | No key | Yours to choose
- Loop on each deck * | No key | Yours to choose
- Hot cues on each deck * | No key | Yours to choose

# Sampler
## Grabbing
### Grab
- How much a grab takes * | 1 min | Up to 2 minutes
- Part it picks to begin with * | 4 bars | Or 1, 2, 8, or all of it
- Fit that part to whole bars * | on | When it knows the beat
### Once it's grabbed
- Play it straight away * | off | As soon as it's grabbed
- Go to the sampler * | on | Or stay where you are
- Pause the music * | off | The Groovebox's own, not other apps
## The wave
### Lines and snapping
- Grid on samples * | Beats | Bars, beats, halves or quarters
- Snap when a sample opens * | on | The Snap button changes it after that
- How near they catch * | Near | From very near to far off
- Cut just before the beat * | 5 ms | So the drum isn't clipped
### Clicking and looping
- Click plays from there * | on | Or only moves the line
- Loop when a grab opens * | off | Goes round and round
### Look
- Layout * | Sound first | Or hardware, pads first or three columns
- Colours * | Multi | Or one colour
- Knobs or sliders * | Sliders | Each layout remembers its own
## Chopping
### Cutting up
- Cut at * | The drum hits | Or into 4, 8 or 16 even parts
- How keen it is to cut * | Normal | Keener finds quieter hits
- Closest two cuts can be * | 60 ms | Up to a second
- Cut before each hit by * | 2 ms | So none of it's lost
- Most pieces * | 16 | One for each pad
### Filling pads
- Fill pads uses * | Every pad | Or only empty ones, or the bank that's on
- Ask before replacing sounds * | off | Undo cuts brings them back
## Pads
### Playing
- Letters play the pads * | off | Q to I, and A to K
- On the beat * | on | Pads wait for the next beat
- One at a time * | off | Each cuts off the one before
- Match tempo * | off | Fits samples to the song
- Pads volume * | =100% | All of them together
- Bank when the Groovebox opens * | A | Which one keys 1 to 8 play
### New pads start with
- Stop when let go * | off | Or play to the end
- Repeat * | Off | Or round and round, or back and forth
- Fade in * | None | Takes off a click
- Fade out * | None | Over its end
- Volume * | =100% | For each new pad
### Look
- Show waves on pads * | on | A small picture of the sound
- Show names on pads * | on | Beside the number
- Light up while playing * | on | In the pad's colour
## Saving samples
### Name and place
- Names * | Made up | Or the song and the time
- Put its BPM in the name * | off | Such as Loop 124 BPM
- Category * | Last one used | Where new ones go
### Sound
- Fade the ends * | 3 ms | So they don't click
- Kind of file | WAV, 16 bit | Or FLAC, which needs its beats kept another way
## Shortcuts
### Only here
- Cut here * | No key | Where it's playing
- Reverse * | No key | Plays it backwards
- Fill pads * | No key | Puts the pieces on pads
- Letters on or off * | No key | For playing the pads
- Keys 1 to 8 play the other bank * | No key | A or B
### Shared with the studio
- Undo, save, loop, snap and moving * | 15 keys | A change here changes both

# Studio
## Grid and snapping
### Grid
- Snap to * | Beats | From bars down to small parts of a beat
- Sample edges too * | on | Catch on each other's ends
- How near they catch * | 8 px | Bigger catches sooner
- Finer lines as you zoom * | on | More show when there's room
- Shift goes anywhere * | on | Ignores the grid while held
### Beats
- Beats in a bar * | 4 | Or 3, 5, 6 or 7, for new grooves
- Numbers along the top * | Bars | Or minutes and seconds
## Editing
### Samples on tracks
- New samples follow the tempo * | on | Fits them to the groove
- First sample sets the tempo * | on | In an empty groove
- When two overlap * | The top one plays | Or both, or trim the one under
- Pulled past its end * | It goes round again | Or it's silent
- Fade where samples are cut * | 3 ms | So cuts don't click
- After pasting * | Move the line on | Ready to paste again
### Undo
- Steps kept * | 60 | How far back it goes
- Undo changes in the mixer * | on | Or only to samples
### Clicking
- Click an empty place * | Moves the line | Or only lets go of samples
- Double-click a sample * | Opens it in the sampler | Or splits it there
- Mouse wheel * | Zooms | Or moves up and down
## Playing
### Play and loop
- New grooves loop * | on | Goes round and round
- Play from * | The start mark | Or the dashed line
- Space bar * | Plays and stops | Or plays and pauses
- After stopping * | Goes back | Or stays there
- Follow along * | A page at a time | Or slide, or stay still
### Metronome
- Metronome * | off | A click on every beat
- How loud * | 70% | Next to the music
- Count in * | None | One or two bars first
### Playing a synth with the computer's keys
- Keys start from * | C2 | The lowest note, on Z; + and - go up and down an octave
- How hard they play * | Firmly | Every key is pressed just as hard
## Tracks
### New grooves
- Tempo * | 120 | Until the first sample sets it
- Tracks * | 4 | Add as many more as you like

### Groups
- The folder button * | Takes in the track below | Or adds an empty track inside
- New tracks go * | Under them all | Or under the chosen one
- Taking a group apart keeps the sound * | On | What was in it takes on the group's volume
- Ask before taking a group away * | On | Everything in it goes too
- A group colours its tracks * | On | Unless one has its own
- Show what's inside on the group * | On | A faint picture of its samples
- Tracks in a group are set in by * | Medium | Further for each group
- Start from * | Empty | Or one of your own grooves
### Look
- Height of tracks * | Medium | Shorter fits more
- Dragging a track's bottom edge * | Resizes that one, or those picked | Or them all; Ctrl does the other
- Resizing a group resizes its tracks * | Off | To the same height
- Colours * | From the sample | Or from the track
- Names on samples * | on | Along the top of each
- Waves on samples * | on | The shape of the sound
- Meters on tracks * | on | At the end of each name
- Pan on tall tracks * | on | A knob under the volume
- Effects on tall tracks * | on | The names of its plugins; click one to open its window
- Track volume goes up to * | 150% | On its slider
## Mixer
### Panels
- Show the mixer * | on | Ctrl+M does this too
- Mixer goes * | Along the bottom | Or the top or a side, or a window of its own
- Show the transport * | on | Play, stop, loop, the metronome, the place and the tempo
- Transport goes * | Along the top | Or the bottom, a side, on the mixer, or a window of its own
- Show the master by itself * | off | A small panel with only the master
- Master goes * | On the right | Or the top, the bottom or the left
- Show the rack * | off | Your own plugins on the track you've picked
- Rack goes * | On the right | Or the top, the bottom or the left, where it's a list
### Racks on tracks
- Open an effect when it's added * | on | Its own window comes up straight away
- New effects start folded * | off | Just a strip with the name on
- Knobs in the rack * | on | Each plugin's own knobs, to turn right there
- Knobs on a page * | Up to 16 | 8, 12, 16 or 24; the rest are on more pages
- New moves go * | 20 | How far a wave or a big knob moves a knob; 10, 20, 35 or 50
- New waves go round * | Every 1/4 | 4 bars, a bar, 1/2, 1/4 or 1/8
- Show knobs being moved * | on | The white dots that go round with them
- New chains start at * | 50% | Two at 50% are as loud as the sound was before
- Meter in the rack * | on | How loud the track is after everything
### What's in it
- Width of strips * | Medium | Narrow fits more
- A and B on every track * | on | The two small knobs
- Folded groups fold here too * | on | Hides what's in them
- Master in the mixer * | on | At its right-hand end
- Meters * | on | Beside each fader
- Mark the loudest * | on | A line stays for a moment
### How it works
- Panning * | Turns the other side down | Or keeps it just as loud
- A and B are sent * | After the fader | Or before it
- Solo * | Adds to the others | Or one at a time; Ctrl does the other
- Dim turns it down to * | 32% | Only while you listen
### A and B
- A in new grooves * | Reverb | Or a delay, or nothing
- B in new grooves * | Delay | Or a reverb, or nothing
## Saving and finishing
### Grooves
- Save by itself * | Every 5 min | Into a safe copy
- Safe copies kept * | 5 | The oldest one goes first
- Open the last one * | on | When the Groovebox opens
### Finished songs
- Kind of file * | WAV, 16 bit | Or 24 bit. FLAC needs a new library, and its beats kept another way
- Make it as loud as the others * | off | Matches your library
- Let it ring out * | on | Until the reverb and delay die away
- Add it to * | Only the library | And a list, if you like
## Shortcuts
### Only here
- Cut, copy, paste, split and the rest * | 20 keys | All the studio's own keys
### Shared with the sampler
- Undo, save, loop, snap and moving * | 15 keys | A change here changes both

# Visuals
## What shows
### Choosing
- Watch * | All visuals | Or a category, or your own
- Order * | Mixed up | Or in order
- Favourites come up * | Like the rest | Or 2 or 4 times as often. Right-click a visual to mark it
- Your added files * | Add… | Folders of Milkdrop files
### Changing
- Change every * | 30 s | Up to 5 minutes, or the whole song
- Change with each song * | on | A new one for each
- Change on the beat * | off | Waits for the next big hit of bass
- Blend into the next over * | 2.5 s | Or cut straight to it
## Kinds
### Built-in kinds that come up
- One for each of the 13 kinds * | on | When watching all of them, or all the built-in ones
## Music
### Moving with the music
- How hard they hit * | Normal | Gently up to Very hard
- Bass * | Normal | How much the low notes move them
- Treble * | Normal | How much the high notes move them
### Timing
- Move later than the sound * | No | For speakers that play late. They can't move earlier, as the sound isn't known before it plays
## Picture
### Quality
- Sharpness * | Balanced | Sharper is harder work
- Pictures a second * | 60 | 30 is easier on a laptop
- Brightness * | 100% | For dark rooms and TVs
- Fewer flashes * | off | Calms down quick flashing
## Names and window
### Names
- Show visuals' names * | on | And who made them
- Show the song's name * | With the buttons | Or always, or never
- Visuals' names stay for * | 6 s | Then they fade away
### Window
- Open full screen * | off | On the screen it was on last
- Buttons go after * | 4 s | Once the mouse is still
- Double-click * | Full screen | Or the next visual
- Keep this screen on * | While music plays | Stops it turning off
## Shortcuts
### Keys
- Full screen * | F11 | And F
- Next visual * | N | And Right
- The visuals' options * | F2 | Opens the menu
