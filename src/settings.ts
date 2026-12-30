// Settings that are only choices: what each is called, what it can be, and what it is until it's changed.
// Only what has been changed is kept, so a better first setting reaches everyone who never touched it.
// They show on the Options page, where optionList.ts says which section each goes in.

type Flip = { kind: "flip"; name: string; hint: string; plain: boolean };
type Pick<T> = { kind: "pick"; name: string; hint: string; plain: T; all: readonly (readonly [T, string])[] };

/** Where the studio's panels can be, and what its A and B can do. */
const SIDES = [["top", "Along the top"], ["bottom", "Along the bottom"], ["left", "On the left"], ["right", "On the right"]] as const;
const BUS_DOES = [["reverb", "Reverb"], ["delay", "Delay"], ["none", "Nothing"]] as const;

const flip = (name: string, plain: boolean, hint: string): Flip => ({ kind: "flip", name, hint, plain });
const words = <T extends string>(name: string, plain: NoInfer<T>, all: readonly (readonly [T, string])[], hint: string): Pick<T> => ({ kind: "pick", name, hint, plain, all });
const numbers = (name: string, plain: number, all: readonly (readonly [number, string])[], hint: string): Pick<number> => ({ kind: "pick", name, hint, plain, all });

export const SETTINGS = {
  // ==== The Groovebox: everything that isn't one program's own ====

  // ---- Opening and closing ----
  opensOn: words("Open on", "left", [["left", "How it was left"], ["decks", "The DJ decks"], ["auto", "Auto mix"]], "What the main window starts with."),
  lastList: flip("Open the last list again", true, "The list of songs that was showing. When this is off, it opens on All songs."),
  carryOn: flip("Carry on with the last song", true, "It’s ready where it had got to. It waits for you to press play."),
  opensWindows: flip("Open the same windows again", false, "The Sampler, the Studio and any others that were open when you closed it."),
  opensVisuals: flip("Open the visuals too", false, "In their own window, as soon as the Groovebox opens."),
  windowPlaces: flip("Put other windows where they were", true, "When this is off, they open in the middle of the screen."),
  mainPlace: flip("Put the main window where it was", false, "When this is off, it opens in the middle of the screen."),
  closeAsk: flip("Ask while music is playing", false, "So a slip can’t stop the music."),
  closeFade: numbers("Fade the music out", 0, [[0, "No, stop at once"], [1, "1 second"], [2, "2 seconds"], [4, "4 seconds"]], "As the Groovebox closes."),
  awake: words("Keep the PC awake", "playing", [["playing", "While music plays"], ["open", "All the time it’s open"]], "Stops Windows going to sleep."),
  screenOn: flip("Keep the screen on", false, "While music plays. It’s handy for the visuals, or a set where you hardly touch the mouse."),
  inFront: flip("Stay in front of other apps", false, "The main window stays on top of everything else."),

  // ---- Movement, windows, the mouse and messages ----
  smooth: flip("Smooth movement", true, "Things fade and slide. When this is off, they change at once."),
  frames: numbers("Pictures a second", 0, [[0, "As the screen"], [60, "60"], [30, "30"], [15, "15"]], "For the waves and records on the decks. As the screen is the smoothest, and fewer is easier on a slow PC."),
  slimDecks: flip("Shrink the decks for other pages", true, "Such as Online and Options, unless a song is playing."),
  comesBack: flip("Closing one puts it back here", true, "The Queue and the Equaliser come back to the main window when you close theirs."),
  shareScreens: flip("Share windows out over your screens", true, "When a layout opens several, each goes on a screen of its own if there are enough."),
  knobDrag: words("Turn a knob by dragging", "up", [["up", "Up and down"], ["side", "Left and right"], ["round", "Round in a circle"]], "The mouse wheel turns them too."),
  knobTravel: numbers("How far to drag a knob", 160, [[80, "A little"], [160, "Normal"], [300, "Far"], [500, "Very far"]], "From one end to the other. Further is finer."),
  wheelTurns: flip("The wheel turns knobs and sliders", true, "When this is off, the wheel only scrolls."),
  wheelSize: numbers("Each click of the wheel", 1, [[0.4, "Small"], [1, "Normal"], [2, "Big"]], "How far it turns them. The decks’ tempo sliders have their own, in DJ."),
  doubleBack: flip("Double-click puts one back", true, "To how it started."),
  shiftPace: numbers("Holding Shift slows it to", 0.2, [[0.5, "Half"], [0.2, "A fifth"], [0.1, "A tenth"]], "While you drag, for small changes."),
  ctrlPace: numbers("Holding Ctrl slows it to", 0.04, [[0.1, "A tenth"], [0.04, "A twenty-fifth"], [0.01, "A hundredth"]], "While you drag, for the smallest changes."),
  tips: flip("Show what buttons do", true, "A small box with a button’s name, when you point at it."),
  tipWait: numbers("How long before it shows", 0.3, [[0, "At once"], [0.3, "0.3 seconds"], [0.6, "0.6 seconds"], [1, "1 second"], [2, "2 seconds"]], "Moving on to the next button always shows its name at once."),
  tipKeys: flip("Show the shortcut in it too", true, "So you learn the keys as you go."),
  noteStays: numbers("Messages stay for", 8, [[4, "4 seconds"], [8, "8 seconds"], [15, "15 seconds"], [30, "30 seconds"]], "The ones that pop up at the bottom."),
  askRemove: flip("Ask before removing songs", true, "From the library. Your files are never touched. Removing a whole filter’s worth always asks."),

  // ---- The song list ----
  colArtist: flip("Artist", true, "Shows this column in the song list."),
  colStatus: flip("Status", true, "Shows this column in the song list: what’s playing, next, played or missing."),
  colBpm: flip("BPM", true, "Shows this column in the song list."),
  colKey: flip("Key", false, "Shows this column in the song list. Turning it on finds every song’s key in the background, which takes a while."),
  colLength: flip("Length", true, "Shows this column in the song list."),
  colAdded: flip("Date added", false, "Shows this column in the song list. Songs from before the Groovebox kept it don’t have one."),
  colType: flip("File type", false, "Shows this column in the song list, such as MP3 or FLAC."),
  colFolder: flip("Folder", false, "Shows this column in the song list."),
  rowHeight: numbers("Height of each row", 36, [[26, "Very small"], [30, "Small"], [36, "Normal"], [44, "Big"], [54, "Very big"]], "Smaller fits more songs in."),
  stripes: flip("Stripes", false, "Every other row is a little lighter."),
  markPlayed: flip("Mark played songs", true, "They say Played, until you close the Groovebox."),
  hideMissing: flip("Hide songs whose files are missing", false, "They come back when the file does. When this is off, they show as File missing."),
  listBpm: numbers("BPM shown to", 0, [[0, "Whole numbers"], [1, "0.1"]], "In the song list. The decks have their own, in DJ."),
  keysAs: words("Write keys as", "letters", [["letters", "Letters, such as Am"], ["numbers", "Numbers, such as 8A"]], "With numbers, songs next to each other on the clock go together."),
  doubleSong: words("Double-clicking a song", "play", [["play", "Plays it"], ["next", "Plays it next"], ["queue", "Adds it to the queue"]], "In the song list."),
  enterSong: words("Pressing Enter on a song", "play", [["play", "Plays it"], ["next", "Plays it next"], ["queue", "Adds it to the queue"]], "In the song list. The other two take every song you’ve picked."),
  searchIn: words("Search looks in", "names", [["names", "Titles and artists"], ["files", "File names and folders too"]], "The search above the songs."),
  searchClears: flip("Clear the search with the list", true, "Opening another list starts again with nothing in the search."),

  // ---- Adding songs ----
  deep: flip("Look in folders inside folders", true, "When you add a folder."),
  findNew: words("Look for new songs", "open", [["open", "When it opens"], ["often", "When it opens, and every 5 minutes"], ["never", "Never"]], "In the folders you’ve added. It also notices files that have moved or gone."),
  namesFrom: words("Take names from", "tags", [["tags", "What’s written in the file"], ["file", "The file’s own name"]], "A song’s title and artist. Changing this names every song again."),

  // ---- Sound ----
  mono: flip("Mono", false, "Both sides play the same, for one speaker or one ear."),
  linger: numbers("Let go of the speakers after", 10, [[10, "10 seconds"], [60, "1 minute"], [300, "5 minutes"], [1800, "30 minutes"]], "Once everything is paused, so the PC can sleep. Some hi-fis click each time, and longer stops that."),
  loudest: numbers("Loudest volume", 1, [[1, "100%"], [0.9, "90%"], [0.8, "80%"], [0.7, "70%"], [0.6, "60%"], [0.5, "50%"]], "What the volume slider gives at the very top."),
  opensVolume: numbers("Volume when it opens", -1, [[-1, "As it was"], [0.2, "20%"], [0.4, "40%"], [0.6, "60%"], [0.8, "80%"], [1, "100%"]], "So a loud night doesn’t start the next morning."),

  // ---- Other apps and sites ----
  cableOpens: words("When the Groovebox opens", "left", [["left", "As it was"], ["on", "Turn it on"], ["off", "Leave it off"]], "Whether other apps play through it from the start."),
  meter: flip("Little green meter", true, "At the top. It moves while another app’s sound is coming through."),
  quietFor: numbers("Stop listening after", 15, [[5, "5 quiet minutes"], [15, "15 quiet minutes"], [30, "30 quiet minutes"], [60, "1 quiet hour"], [0, "Never"]], "When the Groovebox is listening to Windows and nothing has played."),
  sitesIn: words("Open music sites in", "here", [["here", "The Groovebox"], ["browser", "Your web browser"]], "What clicking one does, on the Online page."),
  staySigned: flip("Stay signed in to sites", true, "When this is off, the sites you open here forget you each time the Groovebox opens."),

  // ==== The DJ ====
  // ---- Decks ----
  loadOver: words("Load a song on a playing deck", "yes", [["yes", "Always"], ["ask", "Ask first"], ["no", "Never"]], "What happens when you put a song on a deck that’s playing."),
  playLoaded: flip("Play when it’s loaded", false, "A song starts as soon as it’s ready."),
  cueAt: words("Put the cue at", "bar", [["bar", "The first bar"], ["sound", "The first sound"], ["start", "The very start"]], "Where a song waits when it’s loaded."),
  atEnd: words("At the end of a song", "stop", [["stop", "Stop there"], ["back", "Go back to the cue"]], "Go back, and it’s ready to play again."),
  wholeGoes: words("Clicking the small wave", "always", [["always", "Goes there"], ["stopped", "Only while stopped"]], "Only while stopped means a slip can’t make a playing song jump."),
  cueHolds: words("Cue button", "hold", [["hold", "Hold it to play"], ["back", "Only marks and goes back"]], "What it does at the cue while the song is stopped."),
  brake: numbers("Stopping a song", 0, [[0, "At once"], [0.5, "Slows down, ½ s"], [1, "Slows down, 1 s"], [2, "Slows down, 2 s"], [4, "Slows down, 4 s"]], "It can slow down like a record when you pause it."),
  timeShown: words("Time shown", "left", [["left", "Left"], ["played", "Played"], ["both", "Both"]], "On each deck’s clock. Both shows the time played, and then what’s left."),
  tenths: flip("Tenths of a second", true, "On each deck’s clock."),
  warn: numbers("Warn near the end", 30, [[0, "Never"], [10, "10 s before"], [20, "20 s before"], [30, "30 s before"], [60, "1 min before"]], "The deck’s clock flashes while a song is about to run out."),
  bpmTo: numbers("BPM shown to", 1, [[0, "Whole numbers"], [1, "0.1"], [2, "0.01"]], "The big number on each deck."),
  artist: flip("Show the artist", true, "Under the title on each deck."),

  // ---- Tempo and sync ----
  range: numbers("How far the slider goes", 8, [[4, "±4%"], [8, "±8%"], [16, "±16%"], [50, "±50%"]], "On both decks when they open. Each deck’s own list changes it after that."),
  upIs: words("Up is", "faster", [["faster", "Faster"], ["slower", "Slower"]], "Up is slower on many real decks."),
  wheelStep: numbers("Each wheel click", 0.1, [[0.05, "0.05%"], [0.1, "0.1%"], [0.5, "0.5%"], [1, "1%"]], "How far one click of the mouse wheel moves the tempo. Hold Shift for less."),
  catchZero: flip("Catches at zero", true, "Makes the song’s usual speed easy to find."),
  freshSpeed: flip("Put it back for each song", true, "Every song starts at its own speed. When this is off, the slider stays where it is."),
  syncTo: words("Sync matches", "beats", [["beats", "The beats"], ["tempo", "Only the tempo"]], "With only the tempo, you line up the beats yourself."),
  syncBars: flip("Keep bars in step", false, "Lines up the first beat of each bar as well, for songs with four beats in a bar."),
  syncHalf: flip("Match double and half speed", true, "A 70 BPM song goes with a 140 BPM one."),
  lockOpens: flip("Key lock when the decks open", true, "Notes stay the same when the tempo changes. Each deck’s button changes it after that."),
  nudgeBy: numbers("Nudge by", 4, [[1, "1%"], [2, "2%"], [4, "4%"], [8, "8%"], [12, "12%"]], "How much faster or slower it goes while you hold − or +."),

  // ---- Hot cues ----
  hotCount: numbers("How many", 8, [[4, "4"], [8, "8"]], "On each deck. Any that are hidden are still kept."),
  hotStopped: words("Pressing one while stopped", "hold", [["hold", "Plays while held"], ["play", "Goes there and plays"]], "While the song is playing, it always goes straight there."),
  hotSnap: flip("Snap to beats", true, "One that you mark while the song is playing lands on the nearest beat."),
  hotClear: words("Clear one with", "right", [["right", "A right-click"], ["shift", "Shift and a click"]], "The Delete key clears one too."),
  hotAsk: flip("Ask before clearing", false, "They’re saved with the song, so a cleared one is gone."),
  hotColours: words("Colours", "each", [["each", "One each"], ["deck", "The deck’s own"]], "Each number has its own colour, or they’re all blue or orange like their deck."),

  // ---- Loops ----
  loopSize: numbers("Loop size when the decks open", 4, [[0.25, "¼ beat"], [0.5, "½ beat"], [1, "1 beat"], [2, "2 beats"], [4, "4 beats"], [8, "8 beats"], [16, "16 beats"], [32, "32 beats"]], "The − and + beside Loop change it after that."),
  loopSnap: flip("Loops snap to beats", true, "The Loop button starts on the nearest beat. When this is off, it starts exactly where you press it."),
  endsSnap: flip("In and Out snap to beats", true, "While the song is playing, the ends you mark land on the nearest beat."),
  loopLeast: numbers("Smallest", 0.25, [[0.25, "¼ beat"], [0.5, "½ beat"], [1, "1 beat"]], "How far the − goes."),
  loopMost: numbers("Biggest", 32, [[4, "4 beats"], [8, "8 beats"], [16, "16 beats"], [32, "32 beats"]], "How far the + goes."),

  // ---- Mixer ----
  low: numbers("Low meets middle at", 250, [[120, "120 Hz"], [180, "180 Hz"], [250, "250 Hz"], [350, "350 Hz"], [500, "500 Hz"]], "The Low knob works on everything below this."),
  high: numbers("Middle meets high at", 2500, [[1500, "1.5 kHz"], [2500, "2.5 kHz"], [4000, "4 kHz"], [6000, "6 kHz"]], "The High knob works on everything above this."),
  boost: numbers("Most a knob turns up", 6, [[3, "3 dB"], [6, "6 dB"], [9, "9 dB"], [12, "12 dB"]], "For the High, Mid and Low knobs."),
  cuts: words("All the way down", "cut", [["cut", "Cuts it out"], ["down", "Turns it down"]], "Turned all the way down, a knob can take that part out altogether, or leave a little of it."),
  freshKnobs: flip("Put the knobs back for each song", false, "Gain, High, Mid and Low go back to the middle when a deck gets a new song."),
  curve: words("Crossfader when the decks open", "smooth", [["smooth", "Smooth"], ["sharp", "Sharp"]], "Smooth fades across. Sharp cuts straight in, for scratching. The button beside it changes it after that."),
  crossFlip: flip("Crossfader the other way", false, "Deck 1 is on the right, and deck 2 on the left."),
  crossOn: flip("Crossfader on", true, "Turn it off to mix with the volume sliders only."),
  faders: words("Volume sliders", "smooth", [["smooth", "Smooth"], ["even", "Even"], ["late", "Quick near the top"]], "How the loudness goes along each slider."),
  meters: words("Meters show", "deck", [["deck", "Each song"], ["heard", "What’s heard"]], "Each song’s own loudness, or what gets past the sliders."),
  fxFront: flip("Stay in front of the decks", true, "The Effects window stays in front of the Groovebox, and is minimised with it. A change shows the next time you open it."),
  holdPeaks: flip("Hold the loudest", false, "Leaves a line at the top for a moment."),
  falls: numbers("Meters fall", 1.4, [[0.7, "Slowly"], [1.4, "Normally"], [3, "Quickly"]], "How fast they drop after a loud sound."),

  // ---- Waves ----
  zoom: numbers("Zoom when the decks open", 90, [[45, "Far out"], [90, "Normal"], [180, "Close"], [300, "Very close"]], "How much of the song you can see at once."),
  wheelZooms: flip("Mouse wheel zooms", true, "When it’s over the waves."),
  waveColours: words("Colours", "bands", [["bands", "Bass, middle and high"], ["one", "One colour"]], "Each part of the sound has its own shade, or it’s all the same."),
  beatLines: words("Beat lines", "beats", [["beats", "Beats and bars"], ["bars", "Only bars"], ["off", "Off"]], "The upright lines over the close-up waves."),
  heardAt: numbers("Where it’s heard", 0.5, [[0.5, "The middle"], [0.33, "A third along"], [0.2, "Near the left"]], "Nearer the left shows more of what’s coming."),
  dragWaves: flip("Drag to move the song", true, "Turn it off to stop slips."),
  marksShown: flip("Show cues and loops", true, "On the small wave of the whole song."),
  pointsShown: flip("Show mix points", true, "Where Auto mix brings a song in and takes it out, on the small wave."),

  // ---- Records ----
  turns: numbers("Records turn at", 100 / 3, [[100 / 3, "33⅓ a minute"], [45, "45 a minute"]], "It also sets how far the song moves when you turn a record by hand."),
  handTurns: flip("Turn a record to move the song", true, "By hand, on the DJ decks. Turn it off to stop slips."),

  // ---- The sampler: grabbing ----
  partBars: numbers("Part it picks to begin with", 4, [[1, "1 bar"], [2, "2 bars"], [4, "4 bars"], [8, "8 bars"], [0, "All of it"]], "The last few bars of the grab are marked for you. If there’s no steady beat, it’s the last 8 seconds."),
  partSnap: flip("Fit that part to whole bars", true, "It ends at the end of a bar. When this is off, it ends right where you pressed Grab."),
  grabPlays: flip("Play it straight away", false, "You hear the part it picked as soon as it’s grabbed."),
  grabGoes: flip("Go to the sampler", true, "Turn it off to stay where you are. The grab waits in the sampler."),
  grabPauses: flip("Pause the music", false, "The Groovebox’s own music stops once it’s grabbed. Other apps carry on."),

  // ---- The sampler: the wave ----
  waveSnap: flip("Snap when a sample opens", true, "The ends catch on the lines. The Snap button changes it after that. Hold Shift to move them slowly, without catching."),
  waveCatch: numbers("How near they catch", 9, [[4, "Very near"], [9, "Near"], [18, "Further off"], [30, "From far off"]], "How close an end has to be to a line before it jumps to it."),
  cutLead: numbers("Cut just before the beat", 5, [[0, "Right on it"], [2, "2 ms before"], [5, "5 ms before"], [10, "10 ms before"], [20, "20 ms before"]], "So the start of the drum isn’t cut off."),
  clickPlays: flip("Click plays from there", true, "When this is off, a click only moves the line that Cut here goes by."),
  openLoops: flip("Loop when a grab opens", false, "It goes round and round, and so does a song you open there. If you save it like that, its pad repeats as well."),

  // ---- The sampler: chopping ----
  cutWay: words("Cut at", "hits", [["hits", "The drum hits"], ["4", "4 even parts"], ["8", "8 even parts"], ["16", "16 even parts"]], "What Fill pads does with a sample when it opens. The list beside it changes it after that."),
  hitLeast: numbers("How keen it is to cut", 1, [[3, "Only loud hits"], [1, "Normal"], [0.5, "Quiet hits too"], [0.2, "Everything it finds"]], "For cutting at the drum hits."),
  hitApart: numbers("Closest two cuts can be", 0.06, [[0.06, "60 ms"], [0.12, "120 ms"], [0.25, "¼ second"], [0.5, "½ second"], [1, "1 second"]], "Longer gives fewer, longer pieces. For cutting at the drum hits."),
  hitLead: numbers("Cut before each hit by", 0.002, [[0, "Nothing"], [0.002, "2 ms"], [0.005, "5 ms"], [0.01, "10 ms"], [0.02, "20 ms"]], "So none of the hit is lost."),
  hitMost: numbers("Most pieces", 16, [[4, "4"], [8, "8"], [12, "12"], [16, "16"]], "If there are more drum hits than this, the clearest ones are used."),
  fillOn: words("Fill pads uses", "all", [["all", "Every pad"], ["empty", "Only empty pads"], ["bank", "The bank that’s on"]], "Pads set to Keep are always left alone."),
  fillAsk: flip("Ask before replacing sounds", false, "Only if there are other sounds on those pads. Undo cuts brings them back either way."),

  // ---- The sampler: pads ----
  padBank: numbers("Bank when the Groovebox opens", 0, [[0, "A"], [1, "B"]], "The one that the keys 1 to 8 play."),
  padHold: flip("Stop when let go", false, "When this is off, a new pad plays to its end."),
  padRepeat: words("Repeat", "off", [["off", "Off"], ["round", "Round and round"], ["backAndForth", "Back and forth"]], "Whether a new pad goes on until you stop it."),
  padFadeIn: numbers("Fade in", 0, [[0, "None"], [0.005, "5 ms"], [0.02, "20 ms"], [0.1, "0.1 seconds"], [0.5, "½ second"], [1, "1 second"]], "At the start of a new pad’s sound."),
  padFadeOut: numbers("Fade out", 0, [[0, "None"], [0.005, "5 ms"], [0.02, "20 ms"], [0.1, "0.1 seconds"], [0.5, "½ second"], [1, "1 second"]], "Over the end of a new pad’s sound."),
  padVolume: numbers("Volume", 1, [[0.5, "50%"], [0.6, "60%"], [0.7, "70%"], [0.8, "80%"], [0.9, "90%"], [1, "100%"], [1.25, "125%"], [1.5, "150%"]], "How loud a new pad is. Lower leaves room for playing a few together."),
  padWaves: flip("Show waves on pads", true, "A small picture of each sound."),
  padNames: flip("Show names on pads", true, "Beside the number. Rest the mouse on a pad to see its name when this is off."),
  padLights: flip("Light up while playing", true, "In the pad’s own colour."),

  // ---- The sampler: saving ----
  saveName: words("Names", "made", [["made", "Made up"], ["song", "The song and time"]], "What a new sample is called before you change it. The time is when you grabbed it."),
  saveShelf: words("Category", "last", [["last", "The last one used"], ["Drums", "Drums"], ["Loops", "Loops"], ["Voices", "Voices"], ["Sounds", "Sounds"]], "Where a new sample goes unless you choose another."),
  saveBpm: flip("Put its BPM in the name", false, "Such as Loop 124 BPM, when it has a steady beat."),
  saveEase: numbers("Fade the ends", 0.003, [[0, "Not at all"], [0.003, "3 ms"], [0.01, "10 ms"], [0.03, "30 ms"], [0.1, "0.1 seconds"]], "So a saved sample doesn’t click. With no fade it may. One that loops is joined up instead."),

  // ---- The studio: grid ----
  stNear: numbers("How near they catch", 8, [[4, "4 px"], [8, "8 px"], [16, "16 px"], [30, "30 px"]], "How close a sample has to come to another’s end. Bigger catches sooner."),
  stFiner: flip("Finer lines as you zoom", true, "The lines between beats show when there’s room."),
  stShift: flip("Shift goes anywhere", true, "Holding Shift or Ctrl ignores the grid. When this is off it only moves things slowly."),
  stBar: numbers("Beats in a bar", 4, [[3, "3"], [4, "4"], [5, "5"], [6, "6"], [7, "7"]], "For new grooves. Right-click the numbers along the top of the tracks to change the one you have open."),
  stRuler: words("Numbers along the top", "bars", [["bars", "Bars"], ["time", "Minutes and seconds"]], "They say where a sample is while you drag it too."),

  // ---- The studio: editing ----
  stFit: flip("New samples follow the tempo", true, "Fits each one to the groove. Right-click a sample to change just that one."),
  stLeads: flip("First sample sets the tempo", true, "Only in an empty groove, and only if the sample has a beat."),
  stOver: words("When two overlap", "top", [["top", "The top one plays"], ["both", "Both play"], ["trim", "Trim the one under"]], "Trimming takes away the hidden part when you let go."),
  stPast: words("Pulled past its end", "round", [["round", "It goes round again"], ["silence", "It’s silent"]], "For samples you add from now on. Right-click one to change just that one."),
  stEase: numbers("Fade where samples are cut", 0.003, [[0, "Not at all"], [0.001, "1 ms"], [0.003, "3 ms"], [0.01, "10 ms"], [0.03, "30 ms"]], "So cuts don’t click. With no fade they may."),
  stPaste: words("After pasting", "on", [["on", "Move the line on"], ["stay", "Leave the line there"]], "Moved on, it’s ready to paste again straight after."),
  stUndos: numbers("Steps kept", 60, [[20, "20"], [60, "60"], [200, "200"], [500, "500"]], "How far back Undo can go."),
  stUndoLevels: flip("Undo changes in the mixer", true, "Volume, muting, solo, pan and what goes to A and B. When this is off, Undo leaves those alone."),
  stEmpty: words("Click an empty place", "line", [["line", "Moves the line"], ["none", "Only lets go of samples"]], "The dashed line is where samples are pasted and split."),
  stDouble: words("Double-click a sample", "sampler", [["sampler", "Opens it in the sampler"], ["split", "Splits it there"], ["none", "Nothing"]], "A right-click always has both."),
  stWheel: words("Mouse wheel", "zoom", [["zoom", "Zooms"], ["scroll", "Moves up and down"]], "Over the tracks. If it moves up and down, Ctrl and Alt with the wheel still zooms."),

  // ---- The studio: playing ----
  stLoop: flip("New grooves loop", true, "They go round and round until you stop them. The Loop switch changes the one you have open."),
  stFrom: words("Play from", "mark", [["mark", "The start mark"], ["line", "The dashed line"]], "The mark is the small arrow under the numbers, and the line is where you last clicked on a track."),
  stSpace: words("Space bar", "stop", [["stop", "Plays and stops"], ["pause", "Plays and pauses"]], "Paused, it carries on from the same place. If you’ve changed the key for playing, it’s that one."),
  stStop: words("After stopping", "back", [["back", "Goes back"], ["stay", "Stays there"]], "Where it plays from next time: where it began, or where you stopped it."),
  stFollow: words("Follow along", "page", [["page", "A page at a time"], ["slide", "Slide along"], ["still", "Stay still"]], "What the tracks do while it plays, when you’re zoomed in."),
  stClick: flip("Metronome", false, "A click on every beat, and a higher one at the start of each bar. It’s never in what you save or grab."),
  stClickLevel: numbers("How loud", 0.7, [[0.2, "20%"], [0.4, "40%"], [0.55, "55%"], [0.7, "70%"], [0.85, "85%"], [1, "100%"], [1.5, "150%"]], "The metronome’s clicks, next to the music."),
  stCount: numbers("Count in", 0, [[0, "None"], [1, "1 bar"], [2, "2 bars"]], "Clicks before it starts, whether or not the metronome is on."),

  stKeyOctave: numbers("Keys start from", 48, [[24, "C0, very low"], [36, "C1, low"], [48, "C2"], [60, "C3, the middle C"], [72, "C4, high"]], "The lowest note, on Z, when the studio opens. The + and − keys go up and down an octave."),
  stKeyLoud: numbers("How hard they play", 0.8, [[0.35, "Softly"], [0.6, "Medium"], [0.8, "Firmly"], [1, "As hard as can be"]], "Every key is pressed just as hard. Many synths get brighter as well as louder."),

  // ---- The studio: tracks ----
  stBpm: numbers("Tempo", 120, [60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120, 125, 128, 130, 135, 140, 145, 150, 155, 160, 165, 170, 174, 180, 185, 190, 195, 200].map((n) => [n, `${n} BPM`] as const), "Until the first sample sets it."),
  stTracks: numbers("Tracks", 4, [1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 24, 32, 48, 64].map((n) => [n, String(n)] as const), "You can add as many more as you like."),
  stNew: words("New tracks go", "end", [["end", "Under them all"], ["next", "Under the chosen one"]], "In the same group as the one you’ve chosen, if it’s in one."),
  stFolder: words("The folder button", "next", [["next", "Takes in the track below"], ["empty", "Adds an empty track inside"]], "What’s first to go in when you make a track into a group. Drag more in after that."),
  stApart: flip("Taking a group apart keeps the sound", true, "What was in it is turned up or down by what the group was. When this is off, each track goes back to its own volume."),
  stAskGroup: flip("Ask before taking a group away", true, "As everything in it goes too. Undo brings it back either way."),
  stTogether: flip("A group colours its tracks", true, "They match it, unless you’ve given one a colour of its own. Right-click a track’s name to choose colours."),
  stInside: flip("Show what’s inside on the group", true, "A faint picture of all its samples, which is handy while it’s folded."),
  stIndent: numbers("Tracks in a group are set in by", 14, [[8, "A little"], [14, "Medium"], [22, "A lot"]], "Set in further for each group they’re inside."),
  stHeight: numbers("Height of tracks", 74, [[62, "Short"], [74, "Medium"], [104, "Tall"], [148, "Very tall"]], "Until you drag the bottom of one. Shorter fits more on the screen."),
  stEdge: words("Dragging a track’s bottom edge", "picked", [["picked", "Resizes that one, or those picked"], ["all", "Resizes them all"]], "Ctrl and a drag does the other. A double-click puts back the usual height."),
  stEdgeIn: flip("Resizing a group resizes its tracks", false, "Everything inside goes to the same height as the group."),
  stColour: words("Colours", "sample", [["sample", "From the sample"], ["track", "From the track"]], "Each sample has its own colour, or everything on a track matches."),
  stNames: flip("Names on samples", true, "Along the top of each. Rest the mouse on one to see its name when this is off."),
  stWaves: flip("Waves on samples", true, "The shape of the sound."),
  stHeadMeters: flip("Meters on tracks", true, "The bars that move with the sound, at the end of each track’s name."),
  stHeadPan: flip("Pan on tall tracks", true, "A small knob under the volume, once a track is tall enough for it."),
  stHeadFx: flip("Effects on tall tracks", true, "The names of its plugins, once a track is tall enough for them. Click one to open its window."),
  stMost: numbers("Track volume goes up to", 1.5, [[1, "100%"], [1.5, "150%"], [2, "200%"]], "On each track’s slider. A track that’s louder already stays as it is."),

  // ---- The studio: mixer ----
  stMixer: flip("Show the mixer", true, "In the studio. The Mixer button over the tracks does this too."),
  stMixerAt: words("Mixer goes", "bottom", SIDES, "Or drag it by the dots at its top left. Drag it out of the window to give it one of its own."),
  stTransport: flip("Show the transport", true, "Play, stop, loop, the metronome, where it has got to and the tempo."),
  stTransportAt: words("Transport goes", "top", [...SIDES, ["mixer", "On the mixer"]], "Or drag it by its dots. On the mixer, it’s in the row along the top of that and takes no room of its own."),
  stMaster: flip("Show the master by itself", false, "A small panel with only the master. It’s handy in a window of its own."),
  stMasterAt: words("Master goes", "right", SIDES, "Or drag it by its dots."),
  stInserts: flip("Show the rack", false, "Your own plugins on the track you’ve picked. The plug on each track does this too."),
  stInsertsAt: words("Rack goes", "right", SIDES, "Or drag it by its dots. Along the top or the bottom it goes from left to right, and at a side it’s a list."),
  stFxOpen: flip("Open an effect when it’s added", true, "Its own window comes up straight away. This is for synths too."),
  stRackFold: flip("New effects start folded", false, "Just a strip with the name on. Click a strip to unfold it."),
  stRackKnobs: flip("Knobs in the rack", true, "Each plugin’s own knobs, to turn right there. Without them there’s just a button for its window."),
  stRackPage: numbers("Knobs on a page", 16, [[8, "Up to 8"], [12, "Up to 12"], [16, "Up to 16"], [24, "Up to 24"]], "Plugins with more than this have pages to switch between."),
  stMoveBy: numbers("New moves go", 0.2, [[0.1, "10"], [0.2, "20"], [0.35, "35"], [0.5, "50"]], "How far a wave or a big knob moves a knob when you join them by right-clicking it. 100 is all the way round."),
  stWaveEvery: numbers("New waves go round", 1, [[16, "Every 4 bars"], [4, "Every bar"], [2, "Every 1/2"], [1, "Every 1/4"], [0.5, "Every 1/8"]], "You can change it on each one."),
  stMoveShow: flip("Show knobs being moved", true, "The white dots that go round with them. Without those there’s only the coloured ring for how far they go."),
  stChainLevel: numbers("New chains start at", 0.5, [[1, "100%"], [0.71, "71%"], [0.5, "50%"]], "Chains side by side are added together, so two at 50% are as loud as the sound was before."),
  stRackMeter: flip("Meter in the rack", true, "How loud the track is once it has been through everything."),
  stStrip: numbers("Width of strips", 84, [[70, "Narrow"], [84, "Medium"], [108, "Wide"]], "Narrow fits more tracks on the screen."),
  stSends: flip("A and B on every track", true, "The two small knobs that send a track to the reverb and the delay. What they’re set to still works when they’re hidden."),
  stFolds: flip("Folded groups fold here too", true, "The mixer hides the tracks in a group that’s folded in the studio."),
  stMasterIn: flip("Master in the mixer", true, "At its right-hand end. You can hide it if you have the master by itself."),
  stMeters: flip("Meters", true, "The bars that move with the sound, beside each fader."),
  stPeaks: flip("Mark the loudest", true, "A line stays for a moment where each meter got to."),
  stPan: words("Panning", "balance", [["balance", "Turns the other side down"], ["steady", "Keeps it just as loud"]], "To one side, the first never gets louder. The second makes up for the side that goes quiet, which suits sounds that are the same on both sides."),
  stSendsAt: words("A and B are sent", "after", [["after", "After the fader"], ["before", "Before the fader"]], "After it, a track’s reverb gets quieter along with the track. Before it, it stays as it is."),
  stSolo: words("Solo", "many", [["many", "Adds to the others"], ["one", "One at a time"]], "Hold Ctrl as you click to do the other."),
  stDim: numbers("Dim turns it down to", 0.32, [[0.5, "50%"], [0.32, "32%"], [0.18, "18%"], [0.1, "10%"]], "The Dim button on the master. It’s only for you, and isn’t saved."),
  stA: words("A in new grooves", "reverb", BUS_DOES, "You can change it in each one, by clicking its name in the mixer."),
  stB: words("B in new grooves", "delay", BUS_DOES, "You can change it in each one, by clicking its name in the mixer."),

  // ---- The studio: saving and finishing ----
  stSafe: numbers("Save by itself", 5, [[0, "Never"], [1, "Every minute"], [2, "Every 2 minutes"], [5, "Every 5 minutes"], [10, "Every 10 minutes"], [30, "Every 30 minutes"]], "Into a safe copy, if anything has changed. Your own file is left alone. They’re under Open, then Safe copies."),
  stSafeMost: numbers("Safe copies kept", 5, [[1, "1"], [3, "3"], [5, "5"], [10, "10"], [20, "20"]], "Of each groove. The oldest one goes first."),
  stLast: flip("Open the last one", true, "When the Groovebox opens. When this is off you start with a new one, but work you hadn’t saved still comes back."),
  stBits: numbers("Kind of file", 16, [[16, "WAV, 16 bit"], [24, "WAV, 24 bit"]], "24 bit takes half as much room again, and is better for mixing further elsewhere."),
  stRing: flip("Let it ring out", true, "A finished song carries on until the reverb and the delay have died away. One that loops never needs to."),
  stLevel: flip("Make it as loud as the others", false, "Turns a finished song up or down to match how loud your library plays."),

  // ==== The visuals ====

  viOrder: words("Order", "mixed", [["mixed", "Mixed up"], ["along", "In order"]], "Either way, all of them come up before any comes round again."),
  viLiked: numbers("Favourites come up", 1, [[1, "Like the rest"], [2, "Twice as often"], [4, "4 times as often"]], "When they’re mixed up. Right-click a visual you like to make it a favourite."),
  viSong: flip("Change with each song", true, "A new song brings a new visual."),
  viBeat: flip("Change on the beat", false, "It waits for the next big hit of bass, for up to 4 seconds."),
  viBlend: numbers("Blend into the next over", 2.5, [[0, "No, cut to it"], [1, "1 second"], [2.5, "2.5 seconds"], [5, "5 seconds"], [10, "10 seconds"]], "One melts into the other. Choosing the next one yourself takes a second at most."),
  kindOriginals: flip("Groovebox originals", true, "Lets this kind come up. Made for the Groovebox."),
  kindFractals: flip("Groovebox fractals", true, "Lets this kind come up. Made for the Groovebox."),
  kindClassics: flip("Classics", true, "Lets this kind come up."),
  kindDancer: flip("Dancer", true, "Lets this kind come up."),
  kindDrawing: flip("Drawing", true, "Lets this kind come up."),
  kindFractal: flip("Fractal", true, "Lets this kind come up."),
  kindGeometric: flip("Geometric", true, "Lets this kind come up."),
  kindHypnotic: flip("Hypnotic", true, "Lets this kind come up."),
  kindParticles: flip("Particles", true, "Lets this kind come up."),
  kindReaction: flip("Reaction", true, "Lets this kind come up."),
  kindSparkle: flip("Sparkle", true, "Lets this kind come up."),
  kindSupernova: flip("Supernova", true, "Lets this kind come up."),
  kindWaveform: flip("Waveform", true, "Lets this kind come up."),
  viHit: numbers("How hard they hit", 1, [[0.4, "Gently"], [0.7, "Softer"], [1, "Normal"], [1.5, "Harder"], [2.2, "Very hard"]], "How far everything jumps with the music."),
  viBass: numbers("Bass", 1, [[0, "None"], [0.5, "Less"], [1, "Normal"], [1.5, "More"], [2, "Twice as much"]], "How much the low notes move them."),
  viTreble: numbers("Treble", 1, [[0, "None"], [0.5, "Less"], [1, "Normal"], [1.5, "More"], [2, "Twice as much"]], "How much the high notes move them."),
  viLate: numbers("Move later than the sound", 0, [[0, "No"], [50, "0.05 seconds"], [100, "0.1 seconds"], [150, "0.15 seconds"], [200, "0.2 seconds"], [300, "0.3 seconds"], [500, "0.5 seconds"]], "For speakers that play late, such as Bluetooth ones, so the two line up again."),
  viSharp: numbers("Sharpness", 1600 * 900, [[960 * 540, "Soft"], [1600 * 900, "Balanced"], [1920 * 1080, "Sharp"], [2560 * 1440, "Very sharp"], [0, "As the screen"]], "Sharper is harder work for the PC. Try Soft if they’re jerky."),
  viFrames: numbers("Pictures a second", 60, [[60, "60"], [30, "30"], [20, "20"]], "Fewer is easier on a laptop, and many visuals move more slowly too."),
  viBright: numbers("Brightness", 100, [[60, "60%"], [80, "80%"], [100, "100%"], [120, "120%"], [140, "140%"]], "Down for a dark room, or up for a dull TV."),
  viCalm: flip("Fewer flashes", false, "Softens sudden jumps in brightness. It can’t catch them all, so don’t rely on it if flashing can make you ill."),
  viSongName: words("Show the song’s name", "buttons", [["buttons", "With the buttons"], ["always", "Always"], ["never", "Never"]], "At the bottom, with who it’s by."),
  viNameStays: numbers("Visuals’ names stay for", 6, [[3, "3 seconds"], [6, "6 seconds"], [10, "10 seconds"], [20, "20 seconds"], [0, "All the time"]], "Then they fade away, until you move the mouse."),
  viFull: flip("Open full screen", false, "On the screen it was on last."),
  viRest: numbers("Buttons go after", 4, [[2, "2 seconds"], [4, "4 seconds"], [8, "8 seconds"], [15, "15 seconds"], [0, "Never"]], "Once the mouse is still."),
  viDouble: words("Double-click", "full", [["full", "Full screen"], ["next", "Next visual"], ["nothing", "Nothing"]], "On the picture."),
  viAwake: words("Keep this screen on", "playing", [["playing", "While music plays"], ["open", "While they’re open"], ["never", "No"]], "Stops Windows turning the screen off while the visuals are showing."),
} as const;

export type SettingId = keyof typeof SETTINGS;
type Wide<T> = T extends boolean ? boolean : T;
export type Settings = { -readonly [K in SettingId]: Wide<(typeof SETTINGS)[K]["plain"]> };

export const IDS = Object.keys(SETTINGS) as SettingId[];
export const PLAIN_SETTINGS = Object.fromEntries(IDS.map((id) => [id, SETTINGS[id].plain])) as Settings;

const allowed = (id: SettingId, value: unknown) => {
  const one = SETTINGS[id];
  return one.kind === "flip" ? typeof value === "boolean" : (one.all as readonly (readonly [unknown, string])[]).some(([v]) => v === value);
};

/** Everything as it is now. What was kept may be from another version, so anything that isn't a choice is left out. */
export function settingsFrom(kept: unknown): Settings {
  const good = kept && typeof kept === "object" ? Object.entries(kept).filter(([id, value]) => Object.hasOwn(SETTINGS, id) && allowed(id as SettingId, value)) : [];
  return { ...PLAIN_SETTINGS, ...Object.fromEntries(good) };
}

/** What to keep after a change, which is only what's different from how it starts. */
export function keep<K extends SettingId>(kept: Partial<Settings> | undefined, id: K, value: Settings[K]): Partial<Settings> {
  const { [id]: _, ...others } = kept ?? {};
  return (value === PLAIN_SETTINGS[id] ? others : { ...others, [id]: value }) as Partial<Settings>;
}

/** The part that the sound follows, which the engine has to be told. */
export const rulesOf = (s: Settings) => ({
  cueAt: s.cueAt, playLoaded: s.playLoaded, goesBack: s.atEnd === "back", cueHolds: s.cueHolds === "hold", brake: s.brake,
  freshSpeed: s.freshSpeed, tempoOnly: s.syncTo === "tempo", bars: s.syncBars, half: s.syncHalf, lock: s.lockOpens,
  hotPlays: s.hotStopped === "play", hotSnap: s.hotSnap, loopSnap: s.loopSnap, endsSnap: s.endsSnap,
  low: s.low, high: s.high, boost: s.boost,
});
export type Rules = ReturnType<typeof rulesOf>;

/** The built-in categories of visuals that may come up, out of these. Turning them all off is the same as none. */
export function kindsOn(s: Settings, all: string[]) {
  const on = all.filter((id) => s[`kind${id[0].toUpperCase()}${id.slice(1)}` as SettingId] !== false);
  return on.length ? on : all;
}

/** What the engine has to be told for cutting, saving and new pads. */
export const samplerRules = (s: Settings) => ({ least: s.hitLeast, apart: s.hitApart, lead: s.hitLead, ease: s.saveEase, ...padStart(s) });
export type SamplerRules = ReturnType<typeof samplerRules>;
/** How a pad is when a sound is first put on it. */
export const padStart = (s: Settings) => ({ hold: s.padHold, repeat: s.padRepeat, fadeIn: s.padFadeIn, fadeOut: s.padFadeOut, volume: s.padVolume });
