// Groups of tracks in the studio, which can hold other groups. The tracks stay in one list, each saying how
// deep it is, and one with deeper ones straight under it is a group. It can have samples of its own too.

import type { Clip, Groove, Track } from "./groove.ts";

/** How many colours there are for them. */
export const TONES = 16;
export const toneOf = (tracks: Track[], i: number) => tracks[i]?.tone ?? i % TONES;
/** The track whose colour this one shows: its own if the user chose it, or that of the group it's in. The mixer goes by it too. */
export function colouredBy(tracks: Track[], i: number, together = true): number {
  const parent = tracks[i]?.own || !together ? null : parentOf(tracks, i);
  return parent === null ? i : colouredBy(tracks, parent);
}
let given = 1000;
/** A new track, with a number that no other one has had, so undo can tell which is which. */
export const freshTrack = (part: Partial<Track> = {}): Track => ({ volume: 1, muted: false, id: ++given, ...part });

export const deepOf = (track: Track | undefined) => track?.deep ?? 0;
function at(track: Track, deep: number): Track {
  if (deepOf(track) === deep) return track;
  const { deep: _, ...rest } = track;
  return deep > 0 ? { ...rest, deep } : rest;
}
export const isGroup = (tracks: Track[], i: number) => i + 1 < tracks.length && deepOf(tracks[i + 1]) > deepOf(tracks[i]);
/** The one after the last that's in it, or after itself if nothing is. */
export function endOf(tracks: Track[], i: number) {
  let end = i + 1;
  while (end < tracks.length && deepOf(tracks[end]) > deepOf(tracks[i])) end++;
  return end;
}
/** The group it's straight inside. */
export function parentOf(tracks: Track[], i: number): number | null {
  for (let up = i - 1; up >= 0; up--) if (deepOf(tracks[up]) < deepOf(tracks[i])) return up;
  return null;
}
/** Makes sense of how deep they all are, as nothing can be more than one deeper than what's above it. */
export function settle(tracks: Track[]): Track[] {
  let above = -1;
  const deep = tracks.map((t) => at(t, (above = Math.min(deepOf(t), above + 1))));
  return deep.map((t, i) => {
    if (!t.folded || isGroup(deep, i)) return t;
    const { folded: _, ...rest } = t;
    return rest;
  });
}

/** Which track stands for each on the screen: itself, or the folded group that it's in. */
export function standsFor(tracks: Track[]): number[] {
  let shut: number | null = null;
  return tracks.map((t, i) => {
    if (shut !== null && deepOf(t) > deepOf(tracks[shut])) return shut;
    shut = t.folded && isGroup(tracks, i) ? i : null;
    return i;
  });
}
/** The ones that show, from the top. */
export const rowsOf = (tracks: Track[]) => standsFor(tracks).flatMap((s, i) => (s === i ? [i] : []));

// ---- How tall they are ----

/** At its shortest there's just the name and the buttons. */
export const [LOWEST, TALLEST] = [36, 400];
/** Up to here there's no room for the volume under the name. */
export const SLIM = 58;
/** From here there's room for a row under the volume. */
export const ROOMY = 100;
/** Where the top of each one that shows is, and the bottom of the last. `usual` is for those without a height of their own. */
export function topsOf(tracks: Track[], rows: number[], usual: number): number[] {
  const tops = [0];
  for (const i of rows) tops.push(tops.at(-1)! + (tracks[i].tall ?? usual));
  return tops;
}
/** How many of them down this is, with the part of the next one as a fraction. Below them all, `after` counts as one. */
export function rowAt(tops: number[], y: number, after: number): number {
  const last = tops.length - 1;
  if (y < 0) return -1;
  if (y >= tops[last]) return last + (y - tops[last]) / after;
  const row = tops.findLastIndex((top) => top <= y);
  return row + (y - tops[row]) / (tops[row + 1] - tops[row]);
}
/** Makes these this tall, with all that's in them too if it's to go `inside`. */
export function resize(tracks: Track[], which: number[], tall: (was: number | undefined) => number | undefined, inside = false): Track[] {
  const all = new Set(inside ? which.flatMap((i) => Array.from({ length: endOf(tracks, i) - i }, (_, n) => i + n)) : which);
  return tracks.map((t, i) => {
    if (!all.has(i)) return t;
    const { tall: was, ...rest } = t;
    const now = tall(was);
    return now === undefined ? rest : { ...rest, tall: Math.round(Math.max(LOWEST, Math.min(TALLEST, now))) };
  });
}
/** The height of a new track: the others', if they've all been given the same. */
const likeOthers = (tracks: Track[]) => (tracks.length > 0 && tracks[0].tall && tracks.every((t) => t.tall === tracks[0].tall) ? { tall: tracks[0].tall } : {});
/** One more track, under them all. */
export const oneMore = (tracks: Track[]) => [...tracks, freshTrack(likeOthers(tracks))];

/** Something about each that depends on every group it's in, from the outside in. */
function through<T>(tracks: Track[], start: T, next: (above: T, track: Track) => T): T[] {
  const line: T[] = [];
  return tracks.map((t) => {
    const deep = deepOf(t);
    return (line[deep] = next(deep > 0 ? line[deep - 1] : start, t));
  });
}
/** Whether each is muted, or is in something that is. */
export const hushedOf = (tracks: Track[]) => through(tracks, false, (above, t) => above || t.muted);

// ---- Changing them ----

type Row = { from: number | null; track: Track };
/** Puts the tracks in this order, and takes what's on them along. Any that aren't here go, with what's on them. */
function arrange(groove: Groove, rows: Row[]): Groove {
  const to = new Map(rows.flatMap((r, i) => (r.from === null ? [] : [[r.from, i] as const])));
  const clips = groove.clips.flatMap((c): Clip[] => {
    const track = to.get(c.track);
    return track === undefined ? [] : track === c.track ? [c] : [{ ...c, track }];
  });
  // One that has moved keeps the colour it had from where it was.
  const tracks = rows.map(({ from, track }, i) => (from === null || from === i || track.tone !== undefined ? track : { ...track, tone: from % TONES }));
  return { ...groove, tracks: settle(tracks), clips };
}
const every = (tracks: Track[]): Row[] => tracks.map((track, from) => ({ from, track }));
/** These, without any that are in another of them. */
export function outermost(tracks: Track[], picked: number[]): number[] {
  let end = 0;
  return [...new Set(picked)].sort((a, b) => a - b).filter((i) => i >= end && i < tracks.length && ((end = endOf(tracks, i)), true));
}
/** These with all that's in them, moved to be this deep. */
const lifted = (tracks: Track[], tops: number[], deep: number): Row[] =>
  tops.flatMap((top) => every(tracks).slice(top, endOf(tracks, top)).map(({ from, track }) => ({ from, track: at(track, deepOf(track) - deepOf(tracks[top]) + deep) })));

/** Puts these in a new group, where the first of them was. */
export function groupUp(groove: Groove, picked: number[]): { groove: Groove; group: number } | null {
  const { tracks } = groove;
  const tops = outermost(tracks, picked);
  if (tops.length === 0) return null;
  const [group, deep] = [tops[0], deepOf(tracks[tops[0]])];
  const inside = lifted(tracks, tops, deep + 1);
  const moved = new Set(inside.map((r) => r.from));
  let n = 1;
  while (tracks.some((t) => t.name === `Group ${n}`)) n++;
  const head = freshTrack({ ...likeOthers(tracks), name: `Group ${n}`, group: true, ...(deep > 0 && { deep }) });
  return { groove: arrange(groove, [...every(tracks).slice(0, group), { from: null, track: head }, ...inside, ...every(tracks).slice(group).filter((r) => !moved.has(r.from))]), group };
}

/** Puts a new track before the one that's at `to` now, this deep. */
export function newTrack(groove: Groove, to: number, deep: number): Groove {
  const rows = every(groove.tracks);
  return arrange(groove, [...rows.slice(0, to), { from: null, track: at(freshTrack(likeOthers(groove.tracks)), deep) }, ...rows.slice(to)]);
}

/** Makes a track into a group with the next one in it, or with a new one if there's no next one or it's to be `fresh`. */
export function takeNext(groove: Groove, i: number, fresh = false): Groove {
  const { tracks } = groove;
  if (isGroup(tracks, i)) return groove;
  const rows = every(tracks);
  const deep = deepOf(tracks[i]);
  if (!fresh && i + 1 < tracks.length && deepOf(tracks[i + 1]) === deep) return arrange(groove, [...rows.slice(0, i + 1), ...lifted(tracks, [i + 1], deep + 1), ...rows.slice(endOf(tracks, i + 1))]);
  return newTrack(groove, i + 1, deep + 1);
}

/** A track with what its group did to it, for when that's gone. */
function mixedIn(track: Track, head: Track): Track {
  const pan = Math.max(-1, Math.min(1, (track.pan ?? 0) + (head.pan ?? 0)));
  const sends = [0, 1].map((n) => Math.min(1, (track.sends?.[n] ?? 0) + (head.sends?.[n] ?? 0))) as [number, number];
  const { pan: _, sends: __, ...rest } = track;
  return { ...rest, volume: track.volume * head.volume, muted: track.muted || head.muted, ...(pan && { pan }), ...(sends.some((s) => s > 0) && { sends }), ...((track.solo || head.solo) && { solo: true }) };
}

/** Takes a group apart, and it all sounds the same as before if it's to `keep` it so. One that was only made to be a group goes. */
export function takeApart(groove: Groove, i: number, keep = true): Groove {
  const { tracks, clips } = groove;
  if (!isGroup(tracks, i)) return groove;
  const { group, folded: _, ...head } = tracks[i];
  const end = endOf(tracks, i);
  const goes = group && !clips.some((c) => c.track === i);
  const rows = every(tracks).map(({ from, track }, n): Row => {
    if (n === i) return { from, track: head };
    if (n < i || n >= end) return { from, track };
    const outer = keep && deepOf(track) === deepOf(head) + 1;
    return { from, track: at(outer ? mixedIn(track, head) : track, deepOf(track) - 1) };
  });
  return arrange(groove, goes ? rows.filter((_, n) => n !== i) : rows);
}

/** Takes tracks away, with all that's in them and on them. There's always at least one left. */
export function dropTracks(groove: Groove, picked: number[]): Groove {
  const gone = new Set(lifted(groove.tracks, outermost(groove.tracks, picked), 0).map((r) => r.from));
  const left = every(groove.tracks).filter((r) => !gone.has(r.from));
  return arrange(groove, left.length > 0 ? left : [{ from: null, track: freshTrack() }]);
}

/** Moves tracks to be before the one that's at `to` now, this deep. */
export function moveTracks(groove: Groove, picked: number[], to: number, deep: number): Groove {
  const { tracks } = groove;
  const moving = lifted(tracks, outermost(tracks, picked), deep);
  const moved = new Set(moving.map((r) => r.from));
  const still = every(tracks).filter((r) => !moved.has(r.from));
  const rows = [...still.filter((r) => r.from! < to), ...moving, ...still.filter((r) => r.from! >= to)];
  return rows.every((r, i) => r.from === i && r.track === tracks[i]) ? groove : arrange(groove, rows);
}

/** Where dragged tracks would go: in `onto`, or on the line above the `gap`th one that shows. */
export type Landing = { to: number; deep: number; into: number | null; onto: number | null; gap: number };
/** `y` is how far down the mouse is, in tracks that show, and `x` how deep it is. Nothing can go inside itself. */
export function landing(tracks: Track[], picked: number[], y: number, x: number): Landing {
  const moving = new Set(outermost(tracks, picked).flatMap((top) => Array.from({ length: endOf(tracks, top) - top }, (_, n) => top + n)));
  const rows = rowsOf(tracks);
  const over = rows[Math.floor(y)];
  if (over !== undefined && !moving.has(over) && Math.abs(y - Math.floor(y) - 0.5) < 0.22) return { to: endOf(tracks, over), deep: deepOf(tracks[over]) + 1, into: over, onto: over, gap: Math.floor(y) + 1 };
  const gap = Math.max(0, Math.min(rows.length, Math.round(y)));
  const before = rows.slice(0, gap).findLast((i) => !moving.has(i));
  const next = rows.slice(gap).find((i) => !moving.has(i));
  const least = next === undefined ? 0 : deepOf(tracks[next]);
  const deep = before === undefined ? 0 : Math.max(least, Math.min(Math.floor(x), deepOf(tracks[before])));
  let into = before === undefined || deep === 0 ? null : before;
  while (into !== null && deepOf(tracks[into]) >= deep) into = parentOf(tracks, into);
  return { to: next ?? tracks.length, deep, into, onto: null, gap };
}
