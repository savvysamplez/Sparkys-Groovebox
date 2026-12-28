import { invoke } from "@tauri-apps/api/core";

export type SongInfo = {
  title: string;
  seconds: number;
  bpm: number | null;
  waveform: number[];
  took: number;
};

export type BigGap = "echoOut" | "shortFade" | "cut";

export type Options = {
  mixBeats: number;
  maxChange: number;
  bigGap: BigGap;
  nudgeMs: number;
  barShiftA: number;
  barShiftB: number;
};

export type Mix = {
  kind: "beatMatch" | BigGap;
  bpmA: number | null;
  bpmB: number | null;
  change: number | null;
  mixStart: number;
  mixEnd: number;
  settled: number;
  total: number;
  bStart: number;
};

export const engine = {
  loadSong: (slot: number, path: string) => invoke<SongInfo>("load_song", { slot, path }),
  makeMix: (options: Options) => invoke<Mix>("make_mix", { options }),
  saveClip: (path: string) => invoke<void>("save_clip", { path }),
  play: (from: number | null = null) => invoke<void>("play", { from }),
  pause: () => invoke<void>("pause"),
  seek: (seconds: number) => invoke<void>("seek", { seconds }),
  setVolume: (volume: number) => invoke<void>("set_volume", { volume }),
  status: () => invoke<{ position: number; playing: boolean }>("status"),
};
