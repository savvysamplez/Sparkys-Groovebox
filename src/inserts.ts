// What's in the racks of the studio's tracks and groups: the user's own plugins, one after another or in racks
// of their own, which can have chains side by side and more racks inside them. It's all part of the groove, with everything the plugins are set to, and the engine is only ever told
// what's wanted. (Effects.tsx has the ones that are for the DJ's music.)

import type { Split } from "./engine.ts";
import type { Groove, Track } from "./groove.ts";
import { plainMover, readMover, tidyMoves, type Moved, type Mover } from "./movers.ts";

/** A plugin on a track. `key` tells it from the others there, and `state` is all of its settings, which only it
 * understands. That's empty until it has said what they are. One that's `folded` is just a strip with its name on. */
export type Insert = { key: number; name: string; vendor: string; /** Its file, and what it's called in there. */ path: string; id: string; on: boolean; state: string; folded?: boolean; /** It plays notes. It's always before the effects in its row. */ synth?: boolean; /** The knobs the user chose to have on it in the rack, and the page of them that shows. */ knobs?: number[]; page?: string };
/** One of the ways through a `Box`, which can have other boxes in it. With nothing in it, it's the plain sound. */
export type Chain = { key: number; name: string; volume: number; muted: boolean; /** In its box, only this is heard, and others that say so. */ solo?: boolean; effects: Item[] };
/** A rack in the rack. Each of its chains is given the same sound, and they're added together. There's always at
 * least one, and with only one it's just a few plugins that go together. */
export type Box = { key: number; name?: string; folded?: boolean; /** Only the plain sound goes through it. */ off?: boolean; /** The chain that shows, by its key. */ shows?: number; chains: Chain[] };
export type Item = Insert | Box | Mover;
/** What the engine should have in one place, one plugin after another: before the first box on a track, which goes by
 * the track's `id`, or in a chain or after a box, which go by its key. */
export type Wanted = { id: number; effects: Insert[]; /** What moves their knobs, but only for a song that's being finished. */ moves?: Moved[] };
/** How they're doing in one of those places, or all along a track. `delay` is in milliseconds, and `trouble` is why
 * some were left out, by their keys. */
export type Shown = { id: number; busy: boolean; delay: number; trouble: Record<number, string> };
/** What a plugin is set to now. `touched` if the user did it, and not only the plugin. */
export type Setting = { id: number; key: number; state: string; touched: boolean };

export const isBox = (item: Item): item is Box => "chains" in item;
export const isMover = (item: Item): item is Mover => "moves" in item;
export const isPlugin = (item: Item): item is Insert => "path" in item;
const NONE: Item[] = [];
export const itemsOf = (track: Pick<Track, "effects"> | undefined) => track?.effects ?? NONE;
/** The plugins in these, wherever they are. */
export const pluginsIn = (items: Item[]): Insert[] => items.flatMap((item) => (isBox(item) ? item.chains.flatMap((c) => pluginsIn(c.effects)) : isPlugin(item) ? [item] : []));
export const insertsOf = (track: Pick<Track, "effects"> | undefined) => pluginsIn(itemsOf(track));

const isSynth = (item: Item | undefined): boolean => !!item && isPlugin(item) && !!item.synth;

/** The engine has no more room than this for a key. What's under the lowest is left for the tracks' own numbers, as
 * it knows a place by one or the other. */
const [FIRST_KEY, LAST_KEY] = [0x10_0000, 0xffff_ffff];
/** Any number that no other is likely to have, as one that's undone may come back. */
export const freshKey = () => FIRST_KEY + Math.floor(Math.random() * (LAST_KEY - FIRST_KEY));
/** `level` is how loud it is, as chains that are just the plain sound add up. */
export const freshChain = (name: string, level: number, effects: Item[] = []): Chain => ({ key: freshKey(), name, volume: level, muted: false, effects });
/** A box, with a chain for each of these names. */
export const freshBox = (level: number, ...chains: string[]): Box => ({ key: freshKey(), chains: chains.map((name) => freshChain(name, level)) });
/** What a box is called until it's given a name. */
export const plainName = (box: Box) => (box.chains.length === 1 ? "Rack" : "Side by side");
export const nameOf = (item: Item) => (isBox(item) ? (item.name ?? plainName(item)) : isMover(item) ? (item.name ?? plainMover(item)) : item.name);
/** The chain of a box that shows. */
export const chainOf = (box: Box) => box.chains.find((c) => c.key === box.shows) ?? box.chains[0];
/** The first "Chain 3" or so that isn't there yet. */
export const nextChain = (chains: Chain[]) => {
  let n = chains.length + 1;
  while (chains.some((c) => c.name === `Chain ${n}`)) n++;
  return `Chain ${n}`;
};

/** The track with just these on it. */
export function withInserts(track: Track, effects: Item[]): Track {
  const { effects: _, ...rest } = track;
  return effects.length > 0 ? { ...rest, effects } : rest;
}

// ---- Changing them ----

/** Goes through every list there is, from the inside out, with the chain it's in. Whatever isn't different stays the
 * very same. */
export function mapLists(items: Item[], change: (list: Item[], chain?: number) => Item[], chain?: number): Item[] {
  const inside = items.map((item): Item => {
    if (!isBox(item)) return item;
    const chains = item.chains.map((c) => {
      const effects = mapLists(c.effects, change, c.key);
      return effects === c.effects ? c : { ...c, effects };
    });
    return same(chains, item.chains) ? item : { ...item, chains };
  });
  return change(same(inside, items) ? items : inside, chain);
}
const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((e, i) => e === b[i]);
const mapped = <T,>(list: T[], change: (one: T) => T) => {
  const next = list.map(change);
  return same(next, list) ? list : next;
};
/** Changes any plugin or box, wherever it is. */
export const mapAll = (items: Item[], change: (item: Item) => Item) => mapLists(items, (list) => mapped(list, change));
export const mapInserts = (items: Item[], change: (insert: Insert) => Insert) => mapAll(items, (e) => (isPlugin(e) ? change(e) : e));
export const mapItem = (items: Item[], key: number, change: (item: Item) => Item) => mapAll(items, (e) => (e.key === key ? change(e) : e));
/** Changes one chain, and with `others`, those beside it. */
export const mapChain = (items: Item[], key: number, change: (chain: Chain) => Chain, others = (chain: Chain) => chain) =>
  mapAll(items, (e) => {
    if (!isBox(e) || !e.chains.some((c) => c.key === key)) return e;
    const chains = mapped(e.chains, (c) => (c.key === key ? change(c) : others(c)));
    return chains === e.chains ? e : { ...e, chains };
  });
/** Takes away a plugin, a box, or a chain. A box goes with its last chain. */
export const dropItem = (items: Item[], key: number): Item[] =>
  mapLists(items, (list) => {
    const next = list.flatMap((e): Item[] => {
      if (e.key === key) return [];
      if (!isBox(e) || !e.chains.some((c) => c.key === key)) return [e];
      return e.chains.length === 1 ? [] : [{ ...e, chains: e.chains.filter((c) => c.key !== key) }];
    });
    return same(next, list) ? list : next;
  });
/** Every plugin and box, and every chain, from the outside in. */
export const everyItem = (items: Item[]): Item[] => items.flatMap((e) => [e, ...(isBox(e) ? e.chains.flatMap((c) => everyItem(c.effects)) : [])]);
export const chainsIn = (items: Item[]) => everyItem(items).flatMap((e) => (isBox(e) ? e.chains : []));
export const findItem = (items: Item[], key: number) => everyItem(items).find((e) => e.key === key);
export const findChain = (items: Item[], key: number | undefined) => (key === undefined ? undefined : chainsIn(items).find((c) => c.key === key));
/** Puts some in at a place, or at the end: in a chain, or else on the track itself. If that chain isn't there, it's the
 * very same list. */
export function putItems(items: Item[], some: Item[], chain?: number, at = Infinity): Item[] {
  const into = (list: Item[]) => list.toSpliced(Math.max(0, Math.min(list.length, at)), 0, ...some);
  return chain === undefined ? into(items) : mapChain(items, chain, (c) => ({ ...c, effects: into(c.effects) }));
}
/** Has each synth be first in its row, as effects before it would have nothing to do. A box starts a new row. */
export const synthsFirst = (items: Item[]) =>
  mapLists(items, (list) => {
    const next: Item[] = [];
    let row = 0;
    for (const item of list) {
      // Another one doesn't push the first out of its place.
      if (isSynth(item) && !isSynth(next[row])) next.splice(row, 0, item);
      else next.push(item);
      if (isBox(item)) row = next.length;
    }
    return same(next, list) ? list : next;
  });
/** Puts in a synth, before everything else in the rack or in a chain. If there's one already they go side by side in
 * `beside`, which has two chains, so they both play and share the effects after them. */
export function addSynth(items: Item[], synth: Insert, beside: Box, chain?: number): Item[] {
  const into = (list: Item[]): Item[] => {
    // What moves their knobs may come before it, and is none of the sound.
    const n = Math.max(0, list.findIndex((e) => !isMover(e)));
    const first: Item | undefined = list[n];
    const rest = list.toSpliced(n, 1);
    const [a, b] = beside.chains;
    const mine: Chain = { ...b, name: synth.name.slice(0, LONGEST_NAME), effects: [synth] };
    if (isSynth(first)) return [{ ...beside, chains: [{ ...a, name: nameOf(first).slice(0, LONGEST_NAME), effects: [first] }, mine] }, ...rest];
    if (first && isBox(first) && first.chains.length > 1 && first.chains.some((c) => isSynth(c.effects[0]))) return [{ ...first, chains: [...first.chains, mine] }, ...rest];
    return [synth, ...list];
  };
  return chain === undefined ? into(items) : mapChain(items, chain, (c) => ({ ...c, effects: into(c.effects) }));
}
/** Moves one to another place on the same track. `to` is where it'll be in the list. A box can't go inside itself. */
export function moveInsert(items: Item[], key: number, to: number, chain?: number): Item[] {
  const item = findItem(items, key);
  const left = dropItem(items, key);
  if (!item || (chain !== undefined && !findChain(left, chain))) return items;
  const next = synthsFirst(putItems(left, [item], chain, to));
  const order = (all: Item[]): string => all.map((e) => (isBox(e) ? `${e.key}(${e.chains.map((c) => `${c.key}(${order(c.effects)})`).join()})` : e.key)).join();
  return order(next) === order(items) ? items : next;
}
/** The same again with keys of their own, as what's in a saved rack can be on many tracks. */
export function anew(items: Item[]): Item[] {
  const keys = new Map(everyItem(items).map((e) => [e.key, freshKey()]));
  return mapAll(items, (e) => {
    if (isMover(e)) return { ...e, key: keys.get(e.key)!, moves: e.moves.map((m) => ({ ...m, key: keys.get(m.key) ?? m.key })) };
    if (!isBox(e)) return { ...e, key: keys.get(e.key)! };
    const chains = e.chains.map((c) => ({ ...c, key: freshKey() }));
    const shows = e.chains.findIndex((c) => c.key === e.shows);
    return { ...e, key: keys.get(e.key)!, chains, ...(shows >= 0 && { shows: chains[shows].key }) };
  });
}

/** What they were changed to in their own windows. It's the very same groove if that's nothing new. */
export function keepSettings(groove: Groove, settings: Setting[]): Groove {
  if (settings.length === 0) return groove;
  const places = new Map<string, true>();
  for (const { id, effects } of wantedOf(groove.tracks)) effects.forEach((e) => places.set(`${id} ${e.key}`, true));
  let any = false;
  const tracks = groove.tracks.map((track) => {
    const at = new Map(track.effects ? placesOf(track).flatMap((p) => p.effects.map((e) => [e.key, p.id])) : []);
    const effects = mapInserts(itemsOf(track), (e) => {
      // One that says it's somewhere else may have been moved since it said so.
      const state = settings.findLast((s) => s.key === e.key && (s.id === at.get(e.key) || !places.has(`${s.id} ${s.key}`)))?.state;
      return state === undefined || state === e.state ? e : { ...e, state };
    });
    if (effects === itemsOf(track)) return track;
    any = true;
    return { ...track, effects };
  });
  return any ? { ...groove, tracks } : groove;
}

// ---- What the engine is told ----

const rested = new WeakMap<Insert, Insert>();
/** The same plugin turned off, which is the very same one each time. */
function resting(insert: Insert): Insert {
  if (!insert.on) return insert;
  const now = rested.get(insert) ?? { ...insert, on: false };
  rested.set(insert, now);
  return now;
}
/** All the places on a track, with what's in each. */
export function placesOf(track: Pick<Track, "id" | "effects">): Wanted[] {
  const all: Wanted[] = [];
  const walk = (items: Item[], id: number, off = false) => {
    let now: Wanted = { id, effects: [] };
    all.push(now);
    for (const item of items) {
      if (isMover(item)) continue; // it's told about those by movers.ts
      if (!isBox(item)) {
        now.effects.push(off ? resting(item) : item);
        continue;
      }
      item.chains.forEach((c) => walk(c.effects, c.key, off || item.off));
      all.push((now = { id: item.key, effects: [] }));
    }
  };
  walk(itemsOf(track), track.id!);
  return all;
}
export const wantedOf = (tracks: Track[]): Wanted[] => tracks.flatMap((t) => (t.effects ? placesOf(t).filter((p) => p.effects.length > 0) : []));
/** Whether they're the same, going by what's in them and not by reading through it all. */
export const sameWanted = (a: Wanted[], b: Wanted[]) => a.length === b.length && a.every((w, i) => w.id === b[i].id && w.effects.length === b[i].effects.length && w.effects.every((e, n) => e === b[i].effects[n]));
/** Where a plugin is, as the engine knows it. */
export const runOf = (tracks: Track[], key: number) => wantedOf(tracks).find((w) => w.effects.some((e) => e.key === key))?.id;
/** Whether any plugin is somewhere else now, which means it's closed and opened again there. */
export function rehoused(was: Track[], now: Track[]): boolean {
  const before = new Map(wantedOf(was).flatMap((w) => w.effects.map((e) => [e.key, w.id])));
  return wantedOf(now).some((w) => w.effects.some((e) => (before.get(e.key) ?? w.id) !== w.id));
}
/** How loud each chain is. Mute and solo only count in their own box. */
export function levelsOf({ chains, off }: Box): number[] {
  if (off) return chains.map((_, i) => (i === 0 ? 1 : 0));
  const alone = chains.some((c) => c.solo);
  return chains.map((c) => (c.muted || (alone && !c.solo) ? 0 : c.volume));
}
/** What the mixer has to know of the boxes in these. */
export const splitsOf = (items: Item[], off = false): Split[] =>
  items.flatMap((item) => {
    if (!isBox(item)) return [];
    const none = off || item.off === true;
    const levels = levelsOf({ ...item, off: none });
    return [{ id: item.key, lanes: item.chains.map((c, i) => {
      const splits = splitsOf(c.effects, none);
      return { id: c.key, gains: [levels[i], levels[i]] as [number, number], ...(splits.length > 0 && { splits }) };
    }) }];
  });
/** How it's all doing on a track. The slowest chain in each box is the one that counts. */
export function allShown(track: Pick<Track, "id" | "effects"> | undefined, all: Shown[]): Shown {
  const plain: Shown = { id: track?.id ?? 0, busy: false, delay: 0, trouble: {} };
  if (!track?.effects) return plain;
  const of = new Map(all.map((s) => [s.id, s]));
  const late = (id: number) => of.get(id)?.delay ?? 0;
  const along = (items: Item[], id: number): number =>
    items.reduce((sum, item) => (isBox(item) ? sum + Math.max(...item.chains.map((c) => along(c.effects, c.key))) + late(item.key) : sum), late(id));
  const here = placesOf(track).flatMap((p) => of.get(p.id) ?? []);
  return { ...plain, delay: along(track.effects, track.id!), busy: here.some((s) => s.busy), trouble: Object.assign({}, ...here.map((s) => s.trouble)) };
}

const bared = new WeakMap<Track, Track>();
/** A track without what its plugins are set to, which can be a lot, for windows that only show it. */
export function bare(track: Track): Track {
  if (!track.effects) return track;
  const known = bared.get(track);
  if (known) return known;
  const now = { ...track, effects: mapInserts(track.effects, (e) => ({ ...e, state: "" })) };
  bared.set(track, now);
  return now;
}

// ---- Reading and saving ----

const text = (x: unknown) => (typeof x === "string" ? x : "");
const LONGEST_NAME = 40;
const MOST_KNOBS = 256;
/** What the user has chosen to see of a plugin. */
function readKnobs({ knobs, page }: Partial<Insert>): Pick<Insert, "knobs" | "page"> {
  const mine = Array.isArray(knobs) ? [...new Set(knobs.filter((k) => Number.isSafeInteger(k) && k >= 0))].slice(0, MOST_KNOBS) : [];
  return { ...(mine.length > 0 && { knobs: mine }), ...(typeof page === "string" && page && { page: page.slice(0, 200) }) };
}
/** Boxes in a file can't go in further than this, as somebody may have made it by hand. */
const DEEPEST = 30;
/** Makes sense of what it can of a saved list. `used` has the keys that are taken, on any track. */
export function readItems(data: unknown, used = new Set<number>()): Item[] {
  /** What each plugin's key is now, by what it was in the file. */
  const keys = new Map<number, number>();
  const items = readList(data, used, keys, 0);
  return tidyMoves(mapAll(items, (e) => (isMover(e) ? { ...e, moves: e.moves.flatMap((m) => (keys.has(m.key) ? [{ ...m, key: keys.get(m.key)! }] : [])) } : e)));
}
function readList(data: unknown, used: Set<number>, keys: Map<number, number>, deep: number): Item[] {
  if (!Array.isArray(data)) return [];
  const keyOf = (key: unknown, lowest: number) => {
    const known = Number.isInteger(key) && (key as number) >= lowest && (key as number) <= LAST_KEY && !used.has(key as number);
    const mine = known ? (key as number) : freshKey();
    used.add(mine);
    return mine;
  };
  return data.flatMap((item: (Partial<Insert> & Partial<Box> & Partial<Mover>) | null): Item[] => {
    const folded = item?.folded === true && { folded: true };
    const name = text(item?.name).slice(0, LONGEST_NAME);
    if (Array.isArray(item?.moves)) return [{ key: keyOf(item.key, FIRST_KEY), ...(name && { name }), ...folded, ...(item.off === true && { off: true }), ...readMover(item) }];
    if (!Array.isArray(item?.chains)) {
      if (typeof item?.path !== "string" || !item.path || typeof item.id !== "string") return [];
      const key = keyOf(item.key, 1);
      if (Number.isInteger(item.key) && !keys.has(item.key!)) keys.set(item.key!, key);
      return [{ key, name: text(item.name) || "An effect", vendor: text(item.vendor), path: item.path, id: item.id, on: item.on !== false, state: text(item.state), ...folded, ...(item.synth === true && { synth: true }), ...readKnobs(item) }];
    }
    if (deep >= DEEPEST) return [];
    const chains = item.chains.flatMap((c: Partial<Chain> | null, i): Chain[] => {
      if (!c || typeof c !== "object") return [];
      const level = typeof c.volume === "number" && Number.isFinite(c.volume) ? Math.max(0, Math.min(2, c.volume)) : 1;
      return [{ key: keyOf(c.key, FIRST_KEY), name: text(c.name).slice(0, LONGEST_NAME) || `Chain ${i + 1}`, volume: level, muted: c.muted === true, ...(c.solo === true && { solo: true }), effects: readList(c.effects, used, keys, deep + 1) }];
    });
    const shows = chains.some((c) => c.key === item.shows) && { shows: item.shows };
    return chains.length > 0 ? [{ key: keyOf(item.key, FIRST_KEY), ...(name && { name }), ...folded, ...(item.off === true && { off: true }), ...shows, chains }] : [];
  });
}
/** The effects of a saved track. */
export function readInserts(data: unknown, used?: Set<number>): Pick<Track, "effects"> {
  const effects = readItems((data as { effects?: unknown } | null)?.effects, used);
  return effects.length > 0 ? { effects } : {};
}

/** A rack in a file of its own. */
export const writeRack = (items: Item[]) => JSON.stringify({ rack: 1, items }, null, 1);
/** What's in one, ready to go on a track, or `null` if it isn't one. */
export function readRack(saved: string): Item[] | null {
  try {
    const items = readItems((JSON.parse(saved) as { items?: unknown } | null)?.items);
    return items.length > 0 ? anew(items) : null;
  } catch {
    return null;
  }
}

/** Such as "1 synth and 2 effects". */
export function kindsText(effects: Insert[]): string {
  const synths = effects.filter((e) => e.synth).length;
  const some = (n: number, name: string) => (n > 0 ? [`${n} ${name}${n === 1 ? "" : "s"}`] : []);
  return [...some(synths, "synth"), ...some(effects.length - synths, "effect")].join(" and ") || "No effects";
}
/** Such as "2 effects, 1 off". */
export function countText(effects: Insert[]): string {
  const off = effects.filter((e) => !e.on).length;
  const all = kindsText(effects);
  return off === 0 ? all : effects.length === 1 ? `${all}, turned off` : `${all}, ${off} off`;
}
/** What a saved rack is where there's something already: a rack by that name, or just what's in it if that's one thing. */
export const asOne = (items: Item[], name: string): Item => (items.length === 1 ? items[0] : { key: freshKey(), name: name.slice(0, LONGEST_NAME), chains: [freshChain("Chain 1", 1, items)] });
