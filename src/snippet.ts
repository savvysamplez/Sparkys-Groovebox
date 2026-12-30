// Working out which part of a sound to keep for a sample.

import type { Edit, Rhythm } from "./engine.ts";
import type { Span } from "./span.ts";

/** Cuts are made this much before the beat, so the start of the drum isn't cut off. */
const LEAD = 0.005;
export const SHORTEST = 0.05;
/** Bars in the part that's kept to begin with. */
const FIRST = 4;

const between = (low: number, x: number, high: number) => Math.max(low, Math.min(high, x));

/** The closest place to cut on a beat, or the same time if there's no beat within `reach` seconds. */
export function snap(time: number, beats: number[], reach = Infinity, lead = LEAD): number {
  if (beats.length < 2) return time;
  const gap = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
  const nearest = beats.reduce((best, beat) => (Math.abs(beat - time) < Math.abs(best - time) ? beat : best));
  const cut = Math.max(0, nearest - lead);
  return Math.abs(nearest - time) > gap * 0.6 || Math.abs(cut - time) > reach ? time : cut;
}

/** What to keep to begin with: the last few bars, or the last few seconds if there's no beat. `wanted`
 * is how many bars, and 0 is all of it. Without `whole` it ends where the sound does. */
export function firstPart(seconds: number, rhythm: Rhythm | null, wanted = FIRST, whole = true, lead = LEAD): Span {
  if (wanted === 0) return { from: 0, to: seconds };
  const plain = { from: Math.max(0, seconds - 8), to: seconds };
  if (!rhythm) return plain;
  const { times, bars, bpm } = rhythm;
  if (!whole) return { from: Math.max(0, seconds - (wanted * 4 * 60) / bpm), to: seconds };
  for (let count = wanted * 4; count >= 4; count /= 2) {
    for (let last = times.length - 1; last >= count; last--) {
      if (bars[last] && bars[last - count]) return { from: snap(times[last - count], times, undefined, lead), to: snap(times[last], times, undefined, lead) };
    }
  }
  return plain;
}

/** Moves one end of the part that's kept, or all of it, to a time. */
export function move(part: Span, what: "from" | "to" | "all", time: number, seconds: number, beats: number[], reach?: number, lead?: number): Span {
  const at = between(0, snap(time, beats, reach, lead), seconds);
  if (what === "from") return { from: Math.min(at, part.to - SHORTEST), to: part.to };
  if (what === "to") return { from: part.from, to: Math.max(at, part.from + SHORTEST) };
  const long = part.to - part.from;
  const from = between(0, at, seconds - long);
  return { from, to: from + long };
}

/** The part from one place to another, whichever comes first. */
export function mark(a: number, b: number, seconds: number, beats: number[], reach?: number, lead?: number): Span {
  const [from, to] = [Math.min(a, b), Math.max(a, b)].map((t) => between(0, snap(t, beats, reach, lead), seconds));
  return to - from >= SHORTEST ? { from, to } : { from: Math.min(from, seconds - SHORTEST), to: Math.min(from, seconds - SHORTEST) + SHORTEST };
}

/** The upright lines over a sample. */
export type Grid = "off" | "bars" | "beats" | "halves" | "quarters";
const SIZES: Grid[] = ["bars", "beats", "halves", "quarters"];
/** The next grid that's finer, or wider if `by` is -1. From no grid at all, it's beats. */
export const nextGrid = (grid: Grid, by: 1 | -1): Grid => (grid === "off" ? "beats" : (SIZES[SIZES.indexOf(grid) + by] ?? grid));
/** 2 is the start of a bar, 1 a beat, and 0 is between beats. */
export type Line = { time: number; weight: 0 | 1 | 2 };

export function gridLines(rhythm: Rhythm, grid: Grid): Line[] {
  if (grid === "off") return [];
  const { times, bars } = rhythm;
  // A sample that was saved has its beats but not its bars, and nearly always starts on one.
  const known = bars.includes(true);
  const parts = { bars: 1, beats: 1, halves: 2, quarters: 4 }[grid];
  return times.flatMap((time, i): Line[] => {
    const bar = known ? bars[i] : i % 4 === 0;
    if (grid === "bars") return bar ? [{ time, weight: 2 }] : [];
    // The last beat is as long as the one before it.
    const long = i + 1 < times.length ? times[i + 1] - time : i > 0 ? time - times[i - 1] : 0;
    const between = Array.from({ length: long > 0 ? parts - 1 : 0 }, (_, n): Line => ({ time: time + ((n + 1) / parts) * long, weight: 0 }));
    return [{ time, weight: bar ? 2 : 1 }, ...between];
  });
}

/** Moves every beat along by the same time. An end that's on one of the grid's lines goes with it. */
export function moveBeats(rhythm: Rhythm, part: Span, by: number, seconds: number, lines = rhythm.times, lead = LEAD): { rhythm: Rhythm; part: Span } {
  const on = (time: number) => lines.some((b) => Math.abs(Math.max(0, b - lead) - time) < 0.001);
  const [first, last] = [on(part.from), on(part.to)];
  const to = last ? between(SHORTEST, part.to + by, seconds) : part.to;
  const from = first ? between(0, part.from + by, to - SHORTEST) : part.from;
  return { rhythm: { ...rhythm, times: rhythm.times.map((b) => b + by) }, part: { from, to: Math.max(to, from + SHORTEST) } };
}

export const beatsIn = ({ from, to }: Span, beats: number[]) => beats.filter((b) => b > from - 0.01 && b < to - 0.01).length;

/** How long the finished sample is. */
export const lengthOf = (edit: Edit) => (edit.to - edit.from) / edit.speed;

/** Where in the sound the finished sample is playing, and the other way round. */
export const toSound = (edit: Edit, at: number) => (edit.reverse ? edit.to - at * edit.speed : edit.from + at * edit.speed);
export const toSample = (edit: Edit, time: number) => (edit.reverse ? edit.to - time : time - edit.from) / edit.speed;
