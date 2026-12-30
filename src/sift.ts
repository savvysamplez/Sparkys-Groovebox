// The filter over the songs: which ones to show, by length, BPM and how they are.

import type { Song } from "./engine";

/** Songs shorter than this can't be played, as there isn't room to mix them. It's the same in the engine's song.rs. */
export const SHORTEST = 10;

/** Whether a song is known to be too short to play. */
export const tooShort = (song: Song) => song.seconds !== null && song.seconds < SHORTEST;

/** From and up to, where either can be left open. */
export type Span = [from: number | null, to: number | null];
export type Only = "all" | "broken" | "waiting" | "noBeat" | "unplayed";
/** `bpm` counts both ends. `seconds` goes from the first up to, but not counting, the second. */
export type Sift = { seconds: Span; bpm: Span; only: Only };

/** One that was saved, which shows in the list on the left. */
export type SavedSift = { name: string; sift: Sift };

export const EVERYTHING: Sift = { seconds: [null, null], bpm: [null, null], only: "all" };

export const LENGTHS: [name: string, span: Span][] = [
  ["Any length", [null, null]],
  ["Under 10 sec", [null, 10]],
  ["Under 30 sec", [null, 30]],
  ["Under 1 min", [null, 60]],
  ["Under 2 min", [null, 120]],
  ["2 to 10 min", [120, 600]],
  ["Over 10 min", [600, null]],
];

export const ONLY: [Only, string][] = [
  ["all", "Any status"],
  ["broken", "Can’t play"],
  ["waiting", "No BPM yet"],
  ["noBeat", "No beat"],
  ["unplayed", "Not played"],
];

export const sameSpan = (a: Span, b: Span) => a[0] === b[0] && a[1] === b[1];
export const sameSift = (a: Sift, b: Sift) => a.only === b.only && sameSpan(a.seconds, b.seconds) && sameSpan(a.bpm, b.bpm);

/** How long a file in a folder has to be, to be added with it. */
export const SHORTESTS: [seconds: number, name: string][] = [[0, "Keep them all"], [10, "Under 10 seconds"], [20, "Under 20 seconds"], [30, "Under 30 seconds"], [60, "Under 1 minute"], [120, "Under 2 minutes"]];
/** Such as "under 30 seconds", for a message. */
export const under = (seconds: number) => (SHORTESTS.find(([s]) => s === seconds && s > 0)?.[1] ?? `Under ${seconds} seconds`).toLowerCase();

/** Whether it leaves anything out. */
export const sifts = (sift: Sift) => sift.only !== "all" || [...sift.seconds, ...sift.bpm].some((end) => end !== null);

/** Whether a song shows. One whose length or BPM isn't known yet never counts as being in a range. */
export function passes(song: Song, { seconds, bpm, only }: Sift, played: Set<number>) {
  const [least, most] = seconds;
  if ((least !== null || most !== null) && (song.seconds === null || song.seconds < (least ?? 0) || song.seconds >= (most ?? Infinity))) return false;
  const [slow, fast] = bpm;
  // As it's shown in the list, so 124.6 is 125.
  if ((slow !== null || fast !== null) && (!song.bpm || Math.round(song.bpm) < (slow ?? 0) || Math.round(song.bpm) > (fast ?? Infinity))) return false;
  switch (only) {
    case "all":
      return true;
    case "broken":
      return song.missing || !!song.problem || tooShort(song);
    case "waiting":
      return !song.checked && !song.missing;
    case "noBeat":
      return song.checked && !song.bpm && !song.problem;
    case "unplayed":
      return !played.has(song.id);
  }
}

/** Reads a length such as "1:30", or "90" for seconds. Null if it isn't one. */
export function readLength(text: string): number | null {
  const parts = /^(?:(\d{1,3}):)?(\d{1,5})$/.exec(text.trim());
  if (!parts || (parts[1] && Number(parts[2]) > 59)) return null;
  return Number(parts[1] ?? 0) * 60 + Number(parts[2]);
}
