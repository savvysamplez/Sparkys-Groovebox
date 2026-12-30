// What moves the knobs of the plugins in a rack: a wave that goes up and down, or one big knob that turns several.
// They're in the rack like the plugins are, and reach every knob in the same row and in the racks inside it. The
// engine turns the knobs, in moves.rs, and this knows the same shapes so that they can be drawn.

import type { Track } from "./groove.ts";
import { everyItem, isBox, isMover, itemsOf, mapLists, pluginsIn, wantedOf, type Item, type Wanted } from "./inserts.ts";

export type Shape = "smooth" | "pointed" | "rising" | "falling" | "square";
/** It goes round once in every so many beats, or if it's `free`, seconds. With `up` it only goes one way from where the knob is. */
export type Wave = { shape: Shape; every: number; free?: boolean; up?: boolean };
/** A knob that it moves, by the key of its plugin. `amount` is how far, where 1 is all the way that a knob can turn. */
export type Move = { key: number; knob: number; /** As its plugin has it. */ name: string; amount: number; muted?: boolean };
/** With no `wave` it's a big knob, which is `at` somewhere from 0 to 1. */
export type Mover = { key: number; name?: string; folded?: boolean; off?: boolean; moves: Move[]; wave?: Wave; at?: number };
/** What the engine is told about one knob. See moves.rs. */
export type Moved = { key: number; knob: number; by: { amount: number; how: ({ kind: "wave" } & Wave) | { kind: "still"; at: number } }[] };
/** All those in one place, as `Wanted` has them. */
export type Moves = { id: number; moves: Moved[] };

export const SHAPES: readonly (readonly [Shape, string])[] = [["smooth", "Smooth"], ["pointed", "Pointed"], ["rising", "Rising"], ["falling", "Falling"], ["square", "On and off"]];
/** How often it goes round: with the song in beats, and by the clock in seconds. */
export const BEATS: readonly (readonly [number, string])[] = [[32, "8 bars"], [16, "4 bars"], [8, "2 bars"], [4, "1 bar"], [2, "1/2"], [4 / 3, "1/2 triplet"], [1, "1/4"], [2 / 3, "1/4 triplet"], [0.5, "1/8"], [1 / 3, "1/8 triplet"], [0.25, "1/16"], [1 / 6, "1/16 triplet"], [0.125, "1/32"]];
export const SECONDS: readonly (readonly [number, string])[] = [[30, "Every 30 s"], [20, "Every 20 s"], [10, "Every 10 s"], [5, "Every 5 s"], [3, "Every 3 s"], [2, "Every 2 s"], [1, "1 a second"], [0.5, "2 a second"], [1 / 3, "3 a second"], [0.25, "4 a second"], [1 / 6, "6 a second"], [0.125, "8 a second"], [1 / 12, "12 a second"], [0.0625, "16 a second"]];
/** The one there is that's nearest, as a file may say anything. */
export const nearest = (all: readonly (readonly [number, string])[], every: number) =>
  all.reduce((best, [n]) => (Math.abs(Math.log(n / every)) < Math.abs(Math.log(best / every)) ? n : best), all[0][0]);

/** How high it is, from -1 to 1, at a place in it from 0 to 1. */
export function heightAt(shape: Shape, place: number): number {
  switch (shape) {
    case "smooth": return Math.sin(place * 2 * Math.PI);
    case "pointed": return place < 0.25 ? place * 4 : place < 0.75 ? 2 - place * 4 : place * 4 - 4;
    case "rising": return place * 2 - 1;
    case "falling": return 1 - place * 2;
    case "square": return place < 0.5 ? 1 : -1;
  }
}
/** How far through it a wave is, from 0 to 1. */
export const placeIn = ({ every, free }: Wave, beats: number, seconds: number) => {
  const rounds = (free ? seconds : beats) / every;
  return rounds - Math.floor(rounds);
};
/** What a mover is at now: from -1 to 1, or from 0 if it only goes one way. */
export function levelAt({ wave, at = 0 }: Pick<Mover, "wave" | "at">, beats: number, seconds: number): number {
  if (!wave) return at;
  const height = heightAt(wave.shape, placeIn(wave, beats, seconds));
  return wave.up ? (height + 1) / 2 : height;
}
/** The lowest and highest that it takes a knob from where that is now, all of it from 0 to 1. */
export function rangeOf({ wave }: Mover, amount: number, from: number): [number, number] {
  const ends = [wave && !wave.up ? from - amount : from, from + amount].map((n) => Math.max(0, Math.min(1, n)));
  return [Math.min(...ends), Math.max(...ends)];
}

export const plainMover = (mover: Mover) => (mover.wave ? "Wave" : "Big knob");
/** Such as "+20", or "±20" for a wave that goes both ways. One that's turned round begins by going down. */
export function amountText({ wave }: Mover, amount: number): string {
  const n = Math.round(Math.abs(amount) * 100);
  const sign = wave && !wave.up ? (amount < 0 ? "∓" : "±") : n === 0 ? "" : amount < 0 ? "−" : "+";
  return `${sign}${n}`;
}
/** Amounts go in hundredths, and no further than a knob does. */
export const amountOf = (n: number) => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100;

const WAVES = ["#2fd6dd", "#8f9bff", "#ff8fd0", "#86e07a"];
const KNOBS = ["#ffd45e", "#ff9d5c", "#d6a8ff", "#c5e05e"];
export const [WAVE_TONE, KNOB_TONE] = [WAVES[0], KNOBS[0]];
export const moversIn = (items: Item[]) => everyItem(items).filter(isMover);
/** The colour of each one in a rack, by its key. */
export function tonesOf(items: Item[]): Map<number, string> {
  const all = moversIn(items);
  return new Map([all.filter((m) => m.wave), all.filter((m) => !m.wave)].flatMap((some, i) => some.map((m, n) => [m.key, [WAVES, KNOBS][i][n % 4]] as const)));
}

/** One of the things that move a knob, and whether it does so now. */
export type Mark = { mover: Mover; move: Move; on: boolean };
/** By the key of a plugin, and then by its knob. */
export type Marks = Map<number, Map<number, Mark[]>>;
export function marksOf(items: Item[]): Marks {
  const marks: Marks = new Map();
  const walk = (list: Item[], off: boolean) => {
    for (const item of list) {
      if (isBox(item)) item.chains.forEach((c) => walk(c.effects, off || !!item.off));
      else if (isMover(item))
        for (const move of item.moves) {
          const knobs = marks.get(move.key) ?? new Map<number, Mark[]>();
          marks.set(move.key, knobs.set(move.knob, [...(knobs.get(move.knob) ?? []), { mover: item, move, on: !off && !item.off && !move.muted }]));
        }
    }
  };
  walk(items, false);
  return marks;
}
/** The rows that each mover is in, from the inside out, with the plugins it reaches. */
function rowWith(items: Item[], key: number): Item[] {
  let found: Item[] = [];
  mapLists(items, (list) => (list.some((e) => e.key === key) ? (found = list) : list));
  return found;
}
/** The keys of the plugins whose knobs it can move. */
export const reachOf = (items: Item[], key: number) => new Set(pluginsIn(rowWith(items, key)).map((e) => e.key));
/** Takes off the moves whose plugin has gone, or is somewhere that they don't reach any more. */
export const tidyMoves = (items: Item[]): Item[] =>
  mapLists(items, (list) => {
    if (!list.some((e) => isMover(e) && e.moves.length > 0)) return list;
    const there = new Set(pluginsIn(list).map((e) => e.key));
    const next = list.map((e) => (isMover(e) && e.moves.some((m) => !there.has(m.key)) ? { ...e, moves: e.moves.filter((m) => there.has(m.key)) } : e));
    return next.every((e, i) => e === list[i]) ? list : next;
  });
/** Has it move a knob by so much, whether or not it did before. */
export function withMove(mover: Mover, move: Move): Mover {
  const at = mover.moves.findIndex((m) => m.key === move.key && m.knob === move.knob);
  if (at < 0) return { ...mover, moves: [...mover.moves, move] };
  const was = mover.moves[at];
  return was.amount === move.amount && !!was.muted === !!move.muted ? mover : { ...mover, moves: mover.moves.with(at, move) };
}

/** What the engine should do with all of them. */
export function movesOf(tracks: Pick<Track, "id" | "effects">[]): Moves[] {
  const all: Moves[] = [];
  for (const track of tracks) {
    const items = itemsOf(track);
    const marks = marksOf(items);
    if (marks.size === 0) continue;
    const walk = (list: Item[], id: number) => {
      let now: Moves = { id, moves: [] };
      all.push(now);
      for (const item of list) {
        if (isBox(item)) {
          item.chains.forEach((c) => walk(c.effects, c.key));
          all.push((now = { id: item.key, moves: [] }));
        } else if (!isMover(item))
          for (const [knob, some] of marks.get(item.key) ?? []) {
            const by = some.filter((m) => m.on && m.move.amount !== 0).map(({ mover, move }) => ({ amount: move.amount, how: mover.wave ? { kind: "wave" as const, ...mover.wave } : { kind: "still" as const, at: mover.at ?? 0 } }));
            if (by.length > 0) now.moves.push({ key: item.key, knob, by });
          }
      }
    };
    walk(items, track.id!);
  }
  return all.filter((m) => m.moves.length > 0);
}

/** The plugins for a song that's being finished, with what moves their knobs. */
export function finishedOf(tracks: Track[]): Wanted[] {
  const moves = new Map(movesOf(tracks).map((m) => [m.id, m.moves]));
  return wantedOf(tracks).map((w) => (moves.has(w.id) ? { ...w, moves: moves.get(w.id)! } : w));
}

// ---- Reading a saved one ----

const number = (x: unknown, low: number, high: number, plain: number) => (typeof x === "number" && Number.isFinite(x) ? Math.max(low, Math.min(high, x)) : plain);
/** Everything but its key, which the rack sees to. */
export function readMover(data: Partial<Mover>): Omit<Mover, "key" | "name" | "folded" | "off"> {
  const moves = (Array.isArray(data.moves) ? (data.moves as (Partial<Move> | null)[]) : []).flatMap((m): Move[] =>
    m && Number.isSafeInteger(m.key) && Number.isSafeInteger(m.knob) && m.knob! >= 0
      ? [{ key: m.key!, knob: m.knob!, name: typeof m.name === "string" ? m.name.slice(0, 200) : "", amount: amountOf(number(m.amount, -1, 1, 0)), ...(m.muted === true && { muted: true }) }]
      : [],
  );
  const wave = data.wave as Partial<Wave> | undefined;
  if (!wave || typeof wave !== "object") return { moves, at: number(data.at, 0, 1, 0) };
  const free = wave.free === true;
  const shape = SHAPES.find(([s]) => s === wave.shape)?.[0] ?? "smooth";
  return { moves, wave: { shape, every: nearest(free ? SECONDS : BEATS, number(wave.every, 0.01, 1000, 1)), ...(free && { free }), ...(wave.up === true && { up: true }) } };
}
