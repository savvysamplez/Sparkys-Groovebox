import type { Copy, Swap } from "./copies";
import type { Keys } from "./actions";
import type { Writing } from "./bigness";
import { invoke } from "@tauri-apps/api/core";
import type { Look } from "./look";
import type { Theme } from "./theme";
import type { Step } from "./groove";
import type { Setting, Shown, Wanted } from "./inserts";
import type { Knobs, Shows } from "./knobs";
import type { Moves } from "./movers";
import type { Grid } from "./snippet";
import type { Order } from "./plugins";
import type { SavedSift } from "./sift";
import type { Area, SavedLayout } from "./layouts";
import type { Rules, SamplerRules, Settings } from "./settings.ts";
import type { Preset, Reach } from "./shaping.ts";
import type { Source } from "./show";
import type { Mixer, Side, SideNow } from "./mixer";

export type Song = {
  id: number;
  title: string;
  artist: string;
  seconds: number | null;
  bpm: number | null;
  /** The beat finder has finished with it. */
  checked: boolean;
  missing: boolean;
  problem: string | null;
  nudge: number;
  barShift: number;
  /** Where the user has marked it to come in and go out when it's mixed, in seconds. */
  mixIn: number | null;
  mixOut: number | null;
  /** Its key, from 0 to 23, once that has been looked for and found. */
  key: number | null;
  /** Where its file is. */
  path: string;
  /** When it was added, in milliseconds since 1970, if that was kept. */
  added: number | null;
};

export type List = { id: number; name: string; songs: number[] };

export type OnDeck = {
  id: number;
  title: string;
  artist: string;
  bpm: number | null;
  seconds: number;
  /** Loudness from 0 to 255, ten times a second. */
  outline: number[];
  loading: boolean;
};

export type Mix = {
  kind: "beatMatch" | "echoOut" | "shortFade" | "cut";
  bpmA: number | null;
  bpmB: number | null;
  /** How much the next song's speed changes, in percent. */
  change: number | null;
  /** Times on the timeline, in seconds. */
  mixStart: number;
  mixEnd: number;
  settled: number;
  total: number;
  /** Where the next song comes in, on its own clock. */
  bStart: number;
};

/** A song on one of the DJ decks. `beats` are in seconds, and `bars` says which of them start a bar. */
export type InHand = OnDeck & { number: number; beats: number[]; bars: boolean[]; /** Its eight hot cues, in seconds. */ cues: (number | null)[] };

export type Queued = { entry: number; id: number };

export type Now = {
  /** Which timeline positions refer to. */
  number: number;
  playing: boolean;
  current: OnDeck | null;
  next: OnDeck | null;
  mix: Mix | null;
  /** The user chose where that mix goes. */
  byHand: boolean;
  busy: boolean;
  queue: Queued[];
  played: number[];
  /** The two decks while they're worked by hand, and any songs being loaded on to them. */
  hands: { decks: (InHand | null)[]; loading: (number | null)[] } | null;
};

/** How Auto mix works. Choices in choose.rs say more about each of them. */
export type Switches = {
  shuffle: boolean;
  noReplay: boolean;
  repeat: boolean;
  matchKeys: boolean;
  /** What to do once the queue is empty. `afterList` is only for "list". */
  after: "same" | "stop" | "list";
  afterList: ListId;
  maxChange: number;
  style: "auto" | "plain" | "backToBack";
  /** Bars and seconds that a mix lasts, or 0 for the usual. */
  bars: number;
  fade: number;
  /** Bars a song takes to go back to its own speed. */
  glide: number;
  whole: boolean;
  /** The most seconds of a song that are played, or 0 for all of it. */
  longest: number;
  partVoices: boolean;
  level: boolean;
};
/** `many` is whether the eighteen `bands` are in use, and not the five in `eq`. */
export type Sound = { volume: number; muted: boolean; eq: number[]; bands: number[]; many: boolean };
export type Column = "title" | "artist" | "bpm" | "seconds" | "key" | "added" | "type" | "folder";
/** Speakers or headphones to play through. `id` stays the same when they're unplugged and put back. */
export type Speakers = { id: string; name: string };
export type Sort = { column: Column; down: boolean } | null;
/** `null` is All songs. */
export type ListId = number | null;
/** `sites` are ones the user added themselves, and `grab` is how many seconds a grab takes. */
export type View = { list: ListId; source: ListId; sort: Sort; /** Files in a folder that are shorter than this many seconds are left out. It's 10 until it's changed, and 0 keeps them all. */ shortest?: number; /** Filters that were saved. */ sifts?: SavedSift[]; visuals?: Watch; /** The visuals marked as favourites: where one of the user's own is, or `category:number` for a built-in one. */ liked?: string[]; names?: boolean; /** How many seconds each visual stays, or 0 for the whole song. */ stay?: number; sites?: Site[]; /** Auto mix was on last, so it opens with that and not the DJ decks. */ auto?: boolean; turntables?: boolean; arm?: boolean; grab?: number; grid?: Grid; layout?: Layout; layouts?: SavedLayout[]; snap?: Step; /** Whether samples in the studio catch on each other as well. */ edges?: boolean; /** What new grooves start from, if it isn't an empty one. */ base?: Sample | null; /** The list that finished songs are put in as well. */ songList?: number | null; reach?: Reach; presets?: Preset[]; plugins?: Order; sampler?: Look; padKeys?: boolean; writing?: Writing; keys?: Keys; theme?: Theme; /** What has been changed of the choices in settings.ts. */ set?: Partial<Settings>; /** What to play through, if it isn't whatever Windows is using. */ speakers?: Speakers | null; /** A theme that has been changed and not saved yet. */ themeDraft?: Theme | null };
/** Areas the user has made bigger or smaller, in pixels. The others look after themselves. */
export type Sizes = { turntables?: number; wave?: number; bigWave?: number; left?: number; right?: number; /** The studio's mixer: how tall it is along the top or bottom, and how wide at a side. */ mixer?: number; mixerWide?: number; /** How wide the effects of a track are beside it. */ insertsWide?: number };
export type Layout = { sizes: Sizes; folded: ("left" | "right")[] };
/** Something for the left and the right. */
export type Side2 = [left: number, right: number];
/** The studio's mixer, as the engine has it. A strip that goes `into` another is in that group. `direct` is all but A and B. */
/** Chains that each get the same sound and are added together, and what's in those. */
export type Split = { id: number; lanes: { id: number; gains: Side2; splits?: Split[] }[] };
export type Mixing = {
  strips: { /** The track's, which it keeps when it's moved. */ id?: number; gains: Side2; sends?: [Side2, Side2]; into?: number; /** Its boxes of chains side by side. */ splits?: Split[] }[];
  buses: [Return, Return];
  direct: number;
  master: number;
  mono: boolean;
  dim: number;
};
type Return = { gains: Side2; effect: { kind: "none" } | { kind: "reverb"; seconds: number; before: number; tone: number } | { kind: "delay"; seconds: number; again: number; tone: number; cross: boolean } };
/** How loud the tracks are now. The `ends` are A, B and the master. */
export type Meters = { tracks: Side2[]; ends: Side2[]; clipped: boolean; /** The beat and the second that waves go by, which stand still while it's silent. */ runs: [number, number] };
/** What the studio plays, with times in beats. */
export type Plan = {
  /** How long a beat is, in seconds. */
  beat: number;
  beats: number;
  mix: Mixing;
  /** Some of the tracks have effects of the user's own. */
  wired?: boolean;
  looped: boolean;
  /** The only part that goes round. */
  around?: [from: number, to: number];
  /** How long to fade where a sample is cut into, in seconds. */
  ease?: number;
  /** The metronome. `always` is all the time, and `count` is how many bars to count before it starts. */
  clicks?: { level: number; always: boolean; bar: number; count: number };
  parts: { path: string; speed: number; track: number; at: number; long: number; every: number; skip: number; cut?: Cut }[];
};
/** What the studio knows of a sample. There's no tempo if it was saved without its beats. */
export type SampleSound = { seconds: number; bpm: number | null; picture: number[] };
/** A music site on the web. */
export type Site = { name: string; address: string };
/** What's playing outside the player, while it's listening to that. */
export type Outside = { on: boolean; playing: boolean; title: string; artist: string; canToggle: boolean; canSkip: boolean };
/** Another app on this PC. `trouble` is why it isn't coming through, though it's `on`. */
export type OtherApp = { id: string; name: string; on: boolean; playing: boolean; trouble: string };
/** The built-in cable, which plays other apps through the Groovebox. It only looks for them while it's on. */
export type Cable = { on: boolean; apps: OtherApp[] };
/** A plugin in the rack. `trouble` is why it was left out, if it was. */
export type Effect = { key: number; name: string; vendor: string; on: boolean; trouble: string };
/** A plugin on this PC. `kinds` are what it says it is, and `added` is when it was installed. */
export type FoundEffect = { name: string; vendor: string; kinds: string[]; added: number; path: string; id: string; /** It plays notes, and is only for the studio. */ synth?: boolean };
/** The user's own plugins. `delay` is how much later they make the sound, in milliseconds. */
export type EffectsNow = {
  on: boolean;
  plugins: Effect[];
  /** The names of the sets that were saved. */
  saved: string[];
  found: FoundEffect[];
  unusable: string[];
  /** How many have been checked, out of how many. */
  looking: [number, number] | null;
  busy: boolean;
  delay: number;
};
type EffectsTurn =
  | { do: "look"; again: boolean }
  | { do: "on"; on: boolean }
  | { do: "add"; path: string; id: string }
  | { do: "remove" | "open"; key: number }
  | { do: "move"; key: number; to: number }
  | { do: "switch"; key: number; on: boolean }
  | { do: "save" | "use" | "forget"; name: string };
/** Which visuals to watch: one of these, or a category of the user's own. The built-in categories are in `Source`. */
export type Watch = Source | `in:${string}`;
/** A visual in the My Visuals folder. */
export type Made = { path: string; name: string; category: string; by: string; look: string | null };
export type MyVisuals = { added: string[]; made: Made[] };
/** A sample in the My Samples folder. */
export type Sample = { path: string; name: string; category: string };
/** What a pad plays, and how. Times are in seconds. */
export type Pad = {
  path: string;
  /** The part of the file it plays, or all of it. */
  part: [number, number] | null;
  /** Which piece that is, counting from 1. */
  piece: number | null;
  /** In semitones. */
  pitch: number;
  volume: number;
  reverse: boolean;
  fadeIn: number;
  fadeOut: number;
  repeat: "off" | "round" | "backAndForth";
  blend: number;
  /** It stops when it's let go. */
  hold: boolean;
  /** Fill pads leaves it alone. */
  keep: boolean;
};
export type Pads = { pads: (Pad | null)[]; volume: number; onBeat: boolean; alone: boolean; matchTempo: boolean };
/** `pictures` are the sound on each pad, as the lowest and highest it goes in each column. */
export type Samples = { made: Sample[]; pads: Pads; pictures: (number[] | null)[]; /** The tempo each one was saved with, if it was. */ tempos: (number | null)[] };
/** A sound that's held ready to be changed. */
export type Taken = { id: number; seconds: number };
export type Rhythm = { times: number[]; bars: boolean[]; bpm: number };
/** What to do to it, in seconds. */
export type Edit = { from: number; to: number; reverse: boolean; speed: number; fade: number };
/** What's done to a file as it plays, which leaves the file alone. */
export type Cut = Edit & { gain: number };
/** How finding beats is going. While it's `paused`, which it is until it's turned on in Options, only songs that are playing, next or `asked` for are done. */
export type Progress = { done: number; total: number; paused: boolean; asked: number; /** Songs whose keys have been looked for. */ keys: number };
/** How many songs it's working through now, or 0 if it isn't. */
export const beatsToGo = ({ done, total, paused, asked }: Progress) => (done >= total ? 0 : paused ? asked : total - done);

export type Everything = {
  songs: Song[];
  lists: List[];
  now: Now;
  switches: Switches;
  sound: Sound;
  view: View | null;
  progress: Progress;
  outside: Outside;
  cable: Cable;
  effects: EffectsNow;
  /** The areas that have a window of their own now, and the visuals if they're open. */
  open: string[];
};
/** Something that another window changed. */
export type Shared<T> = { from: string; value: T };

type Press =
  | { do: "play"; song: number }
  | { do: "toggle" | "skip" | "mixNow" | "clearQueue" | "autoFade" }
  /** Mixes these two songs at `start` seconds. With no length, it stays as long as it was. */
  | { do: "fade"; current: number; next: number; start: number; length: number | null }
  | { do: "seek"; number: number; seconds: number }
  | { do: "queue"; songs: number[]; next: boolean }
  | { do: "move"; entry: number; to: number }
  | { do: "unqueue"; entry: number }
  | { do: "order"; songs: number[] };

type BoothPress =
  | { do: "open" | "mix"; mixer: Mixer }
  /** How the decks should work, which can be said before they're open. */
  | { do: "rules"; rules: Rules }
  | { do: "close" }
  /** With no side, it goes on a deck that isn't playing. */
  | { do: "load"; side: Side | null; song: number }
  | { do: "play"; side: Side }
  | { do: "cue"; side: Side; down: boolean }
  /** Goes to a hot cue, or marks this place if it isn't set. While the song is stopped it plays for as long as it's held. */
  | { do: "hot"; side: Side; slot: number; down: boolean }
  | { do: "clearHot"; side: Side; slot: number }
  /** Goes round this many beats from here, or changes how long the loop is. With `null` it carries on. */
  | { do: "loop"; side: Side; beats: number | null }
  | { do: "loopIn" | "loopOut"; side: Side }
  | { do: "seek"; side: Side; at: number }
  /** Moves it by hand to a time, or lets go. */
  | { do: "hold"; side: Side; to: number | null }
  | { do: "nudge"; side: Side; by: number }
  | { do: "speed"; side: Side; speed: number }
  | { do: "lock"; side: Side; on: boolean }
  | { do: "sync"; side: Side | null };

type ListChange =
  | { do: "new"; name: string; songs: number[] }
  | { do: "rename"; list: number; name: string }
  | { do: "delete"; list: number }
  | { do: "add" | "remove"; list: number; songs: number[] };

export const engine = {
  everything: () => invoke<Everything>("everything"),
  press: (press: Press) => invoke<void>("press", { press }),
  /** Something for the DJ decks. */
  booth: (press: BoothPress) => invoke<void>("booth", { press }),
  boothSides: () => invoke<SideNow[]>("booth_sides"),
  /** How loud a loaded song's low, middle and high parts are, 150 times a second. */
  songPicture: (song: number) => invoke<ArrayBuffer>("song_picture", { song }),
  outside: (press: "listen" | "stop" | "toggle" | "skip") => invoke<void>("outside", { press }),
  /** Turns the cable on or off. */
  cable: (on: boolean) => invoke<void>("set_cable", { on, app: null, through: true }),
  /** Whether one app comes through the cable. */
  cableApp: (app: string, through: boolean) => invoke<void>("set_cable", { on: null, app, through }),
  /** Something for the user's plugins. What it did comes back as news. */
  effects: (turn: EffectsTurn) => invoke<void>("effects", { turn }),
  /** Opens a music site in a window of its own, or in the user's web browser, and listens to it. */
  openOnline: ({ name, address }: Site, browser: boolean) => invoke<void>("open_online", { name, address, browser }),
  forgetOnline: () => invoke<void>("forget_online"),
  /** While this is on, closing the window sends "leave-creator" instead. */
  creating: (on: boolean) => invoke<void>("creating", { on }),
  position: () => invoke<[number, number]>("position"),
  addSongs: (paths: string[]) => invoke<{ new: number; already: number; unsupported: number; short: number; songs: number[] }>("add_songs", { paths }),
  /** Songs that are in the library more than once, the best of each first. With some songs, only the ones like those. */
  copies: (songs: number[] = []) => invoke<Copy[][]>("copies", { songs }),
  /** Takes out copies, and gives back how many went. The ones that are kept take their places in lists. */
  removeCopies: (swaps: Swap[]) => invoke<number>("remove_copies", { swaps }),
  /** Finds the beats of these before any others. */
  findBeats: (songs: number[]) => invoke<void>("find_beats", { songs }),
  pauseBeats: (paused: boolean) => invoke<void>("pause_beats", { paused }),
  removeSongs: (songs: number[]) => invoke<void>("remove_songs", { songs }),
  changeList: (change: ListChange) => invoke<List[]>("change_list", { change }),
  fixBeat: (song: number, nudge: number, barShift: number) => invoke<void>("fix_beat", { song, nudge, barShift }),
  /** Marks where Auto mix brings a song in and takes it out, in seconds. */
  markMix: (song: number, comesIn: number | null, goesOut: number | null) => invoke<void>("mark_mix", { song, comesIn, goesOut }),
  setSwitches: (switches: Switches) => invoke<void>("set_switches", { switches }),
  setSound: (sound: Sound) => invoke<void>("set_sound", { sound }),
  /** The sound that's playing, as 1024 bytes of the left side and 1024 of the right. */
  heard: () => invoke<ArrayBuffer>("heard"),
  /** Adds places to look for the user's own Milkdrop files, and gives back everything of theirs. */
  visuals: (add: string[] = []) => invoke<MyVisuals>("visuals", { add }),
  /** Opens the visuals' own window, or brings it forward. */
  openVisuals: (spread = false) => invoke<void>("open_visuals", { spread }),
  /** Gives an area a window of its own, or brings that forward. With `spread`, it fills a screen the others aren't on. */
  /** `front` keeps it in front of the main window. */
  openArea: (area: Area, spread = false, front = false) => invoke<void>("open_area", { area, spread, front }),
  /** Keeps what an area is in the middle of, for the next window that shows it. */
  shelve: (area: Area, value: unknown) => invoke<void>("shelve", { area, value }),
  shelved: (area: Area) => invoke<unknown>("shelved", { area }),
  /** Something is being dragged outside this window, or was let go of there. It comes to the others as "carried". */
  carry: (what: unknown, drop: boolean) => invoke<void>("carry", { what, drop }),
  openMaths: () => invoke<void>("open_maths"),
  forgetVisuals: () => invoke<void>("forget_visuals"),
  visual: (path: string) => invoke<string>("visual", { path }),
  /** Gives back where it went. `old` is the one it takes the place of. */
  saveVisual: (category: string, name: string, text: string, old: string | null) => invoke<string>("save_visual", { category, name, text, old }),
  deleteVisual: (path: string) => invoke<void>("delete_visual", { path }),
  /** Reads a picture from anywhere on the PC. */
  openPicture: (path: string) => invoke<ArrayBuffer>("open_picture", { path }),
  /** Reads one that's kept in My Visuals. */
  picture: (name: string) => invoke<ArrayBuffer>("picture", { name }),
  savePicture: (name: string, png: Uint8Array) => invoke<void>("save_picture", png, { headers: { name } }),
  openMyVisuals: () => invoke<void>("open_my_visuals"),
  /** A loaded song's loudness a hundred times a second, or nothing if it isn't loaded. */
  fineOutline: (song: number) => invoke<ArrayBuffer>("fine_outline", { song }),
  /** Takes hold of the last so many seconds that played. */
  grab: (seconds: number) => invoke<Taken>("grab", { seconds }),
  /** Opens a copy of a song in the sampler. The song itself is never changed. */
  sampleSong: (song: number) => invoke<Taken>("sample_song", { song }),
  /** Shows a song's file in File Explorer. */
  showSong: (song: number) => invoke<void>("show_song", { song }),
  openSample: (path: string) => invoke<Taken>("open_sample", { path }),
  sampleRhythm: (id: number) => invoke<Rhythm | null>("sample_rhythm", { id }),
  /** The lowest and highest it goes in each column, as bytes where 128 is silence. */
  sampleOutline: (id: number, from: number, to: number, count: number) => invoke<ArrayBuffer>("sample_outline", { id, from, to, count }),
  /** Plays it with these changes, from `at` seconds into the result. */
  listenToSample: (id: number, edit: Edit, gain: number, looped: boolean, at: number) => invoke<void>("listen_to_sample", { id, edit, gain, looped, at }),
  tuneSample: (gain: number, looped: boolean) => invoke<void>("tune_sample", { gain, looped }),
  stopSample: () => invoke<void>("stop_sample"),
  /** Gives back where it went. */
  saveSample: (saving: { id: number; edit: Edit; beats: number[]; gain: number; looped: boolean; category: string; name: string; old: string | null }) => invoke<string>("save_sample", { saving }),
  deleteSample: (path: string) => invoke<void>("delete_sample", { path }),
  samples: () => invoke<Samples>("samples"),
  setPads: (pads: Pads) => invoke<Samples>("set_pads", { pads }),
  /** Pads count from 1. With `stop` and no pad, everything stops. */
  pressPad: (pad: number | null, stop = false) => invoke<number | null>("press_pad", { pad, stop }),
  /** Only stops the ones that are set to stop when they're let go. */
  releasePad: (pad: number, press: number) => invoke<void>("release_pad", { pad, press }),
  /** When to cut a part of it at the drum hits, in seconds, up to so many times. */
  sampleHits: (id: number, from: number, to: number, most: number) => invoke<number[]>("sample_hits", { id, from, to, most }),
  /** How to cut, save and start new pads off, from Options. */
  samplerRules: (rules: SamplerRules) => invoke<void>("sampler_rules", { rules }),
  /** Where the sample being listened to and then each pad has got to: -1 is quiet, and -2 is waiting for the beat. */
  padPlaces: () => invoke<number[]>("pad_places"),
  samplerReady: (on: boolean) => invoke<void>("sampler_ready", { on }),
  /** Plays one that was saved, to hear what it is. */
  hearSample: (path: string) => invoke<void>("hear_sample", { path }),
  /** What the studio was working on last. */
  studioLast: () => invoke<unknown>("studio_last"),
  keepStudio: (piece: unknown) => invoke<void>("keep_studio", { piece }),
  studioSound: (path: string, cut?: Cut) => invoke<SampleSound>("studio_sound", { path, cut: cut ?? null }),
  /** If it's playing already, it carries on from the same beat. */
  setStudio: (plan: Plan) => invoke<void>("set_studio", { plan }),
  /** Plays from a time in seconds, or stops. */
  playStudio: (at: number | null) => invoke<void>("play_studio", { at }),
  /** In seconds, or -1 if it isn't playing. */
  studioPlace: () => invoke<number>("studio_place"),
  studioMeters: () => invoke<Meters>("studio_meters"),
  /** Puts out the light that says the master was too loud. */
  unclipStudio: () => invoke<void>("unclip_studio"),
  /** Lets go of the samples while something else is showing. */
  restStudio: () => invoke<void>("rest_studio"),
  grooves: () => invoke<Sample[]>("grooves"),
  saveGroove: (category: string, name: string, text: string, old: string | null) => invoke<string>("save_groove", { category, name, text, old }),
  /** Keeps a copy, named for when it was made. Only the last `most` of each groove are kept. */
  safeGroove: (name: string, when: string, text: string, most: number) => invoke<string>("safe_groove", { name, when, text, most }),
  openGroove: (path: string) => invoke<string>("open_groove", { path }),
  deleteGroove: (path: string) => invoke<void>("delete_groove", { path }),
  /** Saves what it plays as a song in the library, or as a sample. */
  finishGroove: (plan: Plan, effects: Wanted[], asSong: boolean, category: string, name: string, old: string | null, how: { deep: boolean; level: boolean; ring: boolean }, list: number | null) =>
    invoke<string>("finish_groove", { plan, effects, asSong, category, name, old, how, list }),
  /** The plugins on the studio's tracks: all of them, each time. */
  setInserts: (wanted: Wanted[]) => invoke<void>("set_inserts", { wanted }),
  setMoves: (moves: Moves[]) => invoke<void>("set_moves", { moves }),
  /** Opens a plugin's own window, or brings it forward. */
  openInsert: (id: number, key: number) => invoke<void>("open_insert", { id, key }),
  /** The settings of a plugin that can be turned, or nothing if it isn't open yet. */
  insertKnobs: (id: number, key: number) => invoke<Knobs | null>("insert_knobs", { id, key }),
  /** Says where these of its knobs are, and has `insert-knobs` say when one turns. With none it stops, unless another than `by` has asked since. */
  watchKnobs: (id: number, key: number, knobs: number[], by: number) => invoke<Shows | null>("watch_knobs", { id, key, knobs, by }),
  /** Turns one, from 0 to 1, as if it was in the plugin's own window. */
  turnKnob: (id: number, key: number, knob: number, value: number) => invoke<void>("turn_knob", { id, key, knob, value }),
  /** Presses a key on the synths in these places, or lets go of it if `loud` is 0. The middle C is 60. */
  playNote: (ids: number[], key: number, loud: number) => invoke<void>("play_note", { ids, key, loud }),
  /** The track that the computer's keys play in this window, which is heard as soon as it can be, or none. */
  playKeys: (track: number | null) => invoke<void>("play_keys", { track }),
  /** What was only just changed in their windows. */
  keepInserts: () => invoke<Setting[]>("keep_inserts"),
  insertsNow: () => invoke<Shown[]>("inserts_now"),
  openMySamples: () => invoke<void>("open_my_samples"),
  /** The user's own themes, each as the text of its file. */
  themes: () => invoke<{ path: string; name: string; text: string }[]>("themes"),
  /** `old` is the file it takes the place of. */
  saveTheme: (name: string, text: string, old: string | null) => invoke<string>("save_theme", { name, text, old }),
  openTheme: (path: string) => invoke<string>("open_theme", { path }),
  deleteTheme: (path: string) => invoke<void>("delete_theme", { path }),
  openMyGrooves: () => invoke<void>("open_my_grooves"),
  speakers: () => invoke<Speakers[]>("speakers"),
  /** The windows that were open when the Groovebox was last closed. */
  lastWindows: () => invoke<string[]>("last_windows"),
  /** Closes it all, even if music is playing. */
  closeAnyway: () => invoke<void>("close_anyway"),
  saveSettings: (path: string, text: string) => invoke<void>("save_settings", { path, text }),
  openSettings: (path: string) => invoke<string>("open_settings", { path }),
  openMyThemes: () => invoke<void>("open_my_themes"),
  /** The racks from the studio that have been saved. Every window is told "racks" when they change. */
  racks: () => invoke<Sample[]>("my_racks"),
  /** `old` is the file it takes the place of. */
  saveRack: (name: string, text: string, old: string | null) => invoke<string>("save_rack", { name, text, old }),
  openRack: (path: string) => invoke<string>("open_rack", { path }),
  deleteRack: (path: string) => invoke<void>("delete_rack", { path }),
  openMyRacks: () => invoke<void>("open_my_racks"),
  /** Changes only these, as another window may have changed the rest. */
  changeView: (part: Partial<View>) => invoke<void>("change_view", { part }),
};

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export const plural = (count: number, thing: string, things = `${thing}s`) =>
  `${count.toLocaleString("en-GB")} ${count === 1 ? thing : things}`;
