import { invoke } from "@tauri-apps/api/core";
import type { Source } from "./show";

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

export type Queued = { entry: number; id: number };

export type Now = {
  /** Which timeline positions refer to. */
  number: number;
  playing: boolean;
  current: OnDeck | null;
  next: OnDeck | null;
  mix: Mix | null;
  busy: boolean;
  queue: Queued[];
  played: number[];
};

export type Switches = { shuffle: boolean; noReplay: boolean; repeat: boolean; maxChange: number };
export type Sound = { volume: number; muted: boolean; eq: number[] };
export type Column = "title" | "artist" | "bpm" | "seconds";
export type Sort = { column: Column; down: boolean } | null;
/** `null` is All songs. */
export type ListId = number | null;
export type View = { list: ListId; source: ListId; sort: Sort; visuals?: Source };
export type Progress = { done: number; total: number };

export type Everything = {
  songs: Song[];
  lists: List[];
  now: Now;
  switches: Switches;
  sound: Sound;
  view: View | null;
  progress: Progress;
};

type Press =
  | { do: "play"; song: number }
  | { do: "toggle" | "skip" | "mixNow" | "clearQueue" }
  | { do: "seek"; number: number; seconds: number }
  | { do: "queue"; songs: number[]; next: boolean }
  | { do: "move"; entry: number; to: number }
  | { do: "unqueue"; entry: number }
  | { do: "order"; songs: number[] };

type ListChange =
  | { do: "new"; name: string; songs: number[] }
  | { do: "rename"; list: number; name: string }
  | { do: "delete"; list: number }
  | { do: "add" | "remove"; list: number; songs: number[] };

export const engine = {
  everything: () => invoke<Everything>("everything"),
  press: (press: Press) => invoke<void>("press", { press }),
  position: () => invoke<[number, number]>("position"),
  addSongs: (paths: string[]) => invoke<{ new: number; already: number; unsupported: number }>("add_songs", { paths }),
  removeSongs: (songs: number[]) => invoke<void>("remove_songs", { songs }),
  changeList: (change: ListChange) => invoke<List[]>("change_list", { change }),
  fixBeat: (song: number, nudge: number, barShift: number) => invoke<void>("fix_beat", { song, nudge, barShift }),
  setSwitches: (switches: Switches) => invoke<void>("set_switches", { switches }),
  setSound: (sound: Sound) => invoke<void>("set_sound", { sound }),
  /** The sound that's playing, as 1024 bytes of the left side and 1024 of the right. */
  heard: () => invoke<ArrayBuffer>("heard"),
  /** Adds places to look for the user's own Milkdrop files, and gives back every file. */
  visuals: (add: string[] = []) => invoke<string[]>("visuals", { add }),
  forgetVisuals: () => invoke<void>("forget_visuals"),
  visual: (path: string) => invoke<string>("visual", { path }),
  saveView: (view: View) => invoke<void>("save_view", { view }),
};

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export const plural = (count: number, thing: string) =>
  `${count.toLocaleString("en-GB")} ${thing}${count === 1 ? "" : "s"}`;
