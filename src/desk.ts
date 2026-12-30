// The studio's mixer: what each strip is set to, and what the engine should do about it. (mixer.ts is the DJ's.)
// The mixer, the transport and the master can be in windows of their own, so every change to them is an `Op`, which
// the studio and those windows make in just the same way.

import type { Mixing, Side2 } from "./engine.ts";
import type { Groove, Track } from "./groove.ts";
import { addSynth, chainOf, dropItem, findItem, isBox, isMover, isPlugin, itemsOf, mapAll, mapChain, mapItem, moveInsert, putItems, splitsOf, withInserts, type Box as Rack, type Chain, type Insert, type Item, synthsFirst } from "./inserts.ts";
import { tidyMoves, withMove, type Move, type Mover } from "./movers.ts";
import { deepOf, hushedOf, isGroup, parentOf } from "./nest.ts";

/** What a bus does to what's sent to it. A delay's time is in beats, so it goes along with the tempo. */
export type Reverb = { kind: "reverb"; seconds: number; before: number; tone: number };
export type Delay = { kind: "delay"; beats: number; again: number; tone: number; cross: boolean };
export type BusEffect = { kind: "none" } | Reverb | Delay;
export type EffectKind = BusEffect["kind"];
export type Bus = { volume: number; muted: boolean; pan: number; solo?: boolean; effect: BusEffect };
/** `volume` and `muted` are the master's. */
export type Desk = { buses: [Bus, Bus]; volume: number; muted: boolean };

export const BUSES = ["A", "B"] as const;
export const EFFECTS: readonly (readonly [EffectKind, string])[] = [["reverb", "Reverb"], ["delay", "Delay"], ["none", "Nothing"]];
export const PLAIN_REVERB: Reverb = { kind: "reverb", seconds: 2, before: 0.02, tone: 0.6 };
export const PLAIN_DELAY: Delay = { kind: "delay", beats: 0.75, again: 0.4, tone: 0.6, cross: true };
export const effectOf = (kind: EffectKind): BusEffect => (kind === "reverb" ? PLAIN_REVERB : kind === "delay" ? PLAIN_DELAY : { kind });
/** The longest a reverb can be, and the longest it can wait before it starts. */
export const [LONGEST_REVERB, LATEST_REVERB] = [10, 0.25];
/** How long after each other the repeats can be, in beats. */
export const TIMES: readonly (readonly [number, string])[] = [
  [0.25, "1/16"], [1 / 3, "1/8 triplet"], [0.5, "1/8"], [2 / 3, "1/4 triplet"], [0.75, "1/8 dotted"], [1, "1/4 (a beat)"], [1.5, "1/4 dotted"], [2, "1/2"],
];
const bus = (kind: EffectKind): Bus => ({ volume: 1, muted: false, pan: 0, effect: effectOf(kind) });
export const freshDesk = (a: EffectKind, b: EffectKind): Desk => ({ buses: [bus(a), bus(b)], volume: 1, muted: false });
/** What a groove has if it was made before there was a mixer. */
export const PLAIN_DESK = freshDesk("reverb", "delay");
export const deskOf = ({ desk }: Pick<Groove, "desk">) => desk ?? PLAIN_DESK;

// ---- Loudness ----

/** What a mixer shows, where 0 is as it comes. */
export const decibels = (level: number) => 20 * Math.log10(level);
export const fromDecibels = (db: number) => 10 ** (db / 20);
export const loud = (level: number) => {
  const db = decibels(level);
  if (db < -60) return "−∞";
  const text = Math.abs(db).toFixed(1);
  return text === "0.0" ? text : `${db < 0 ? "−" : "+"}${text}`;
};
/** Reads what was typed as decibels, and gives back a level, or `null` if it makes no sense. */
export function levelFrom(text: string): number | null {
  const plain = text.trim().replace(/db$/i, "").trim().replace(/[−–]/g, "-").replace(",", ".");
  if (/^-\s*(∞|inf)/i.test(plain)) return 0;
  return plain === "" || !Number.isFinite(Number(plain)) ? null : fromDecibels(Number(plain));
}
/** How far up a meter goes, from 0 to 1. The ear hears in steps like these. */
const [QUIETEST, LOUDEST] = [-54, 6];
export const upMeter = (level: number) => (level <= 0 ? 0 : Math.max(0, Math.min(1, (decibels(level) - QUIETEST) / (LOUDEST - QUIETEST))));
export const panned = (pan: number) => (Math.abs(pan) < 0.005 ? "Middle" : `${Math.round(Math.abs(pan) * 100)}% ${pan < 0 ? "left" : "right"}`);

// ---- What the engine is told ----

/** `sides` keeps the sound as loud wherever it is, and not only turns one side down. */
export type Rules = { steady?: boolean; /** What's sent to A and B doesn't mind how loud the track is. */ early?: boolean; listening?: Listening };
/** Only for whoever is listening. `dim` is how far it's turned down, and 1 is not at all. */
export type Listening = { mono: boolean; dim: number };

const LEVEL: Side2 = [1, 1];
/** How loud each side is, for something this far over. */
export function sidesOf(pan: number, steady = false): Side2 {
  if (!pan) return LEVEL;
  if (!steady) return [Math.min(1, 1 - pan), Math.min(1, 1 + pan)];
  const turn = ((pan + 1) * Math.PI) / 4;
  return [Math.SQRT2 * Math.cos(turn), Math.SQRT2 * Math.sin(turn)];
}
const times = (sides: Side2, by: number): Side2 => [sides[0] * by, sides[1] * by];
const across = (a: Side2, b: Side2): Side2 => [a[0] * b[0], a[1] * b[1]];

/** Which of these can be heard, going by what's soloed: itself, a group it's in, or something in it. If only that
 * last one, it's just "through", as its own samples aren't. */
export function soloed(tracks: Track[]): (boolean | "through")[] {
  if (!tracks.some((t) => t.solo)) return tracks.map(() => true);
  const heard: (boolean | "through")[] = tracks.map((_, i) => {
    for (let up: number | null = i; up !== null; up = parentOf(tracks, up)) if (tracks[up].solo) return true;
    return false;
  });
  tracks.forEach((t, i) => {
    if (t.solo) for (let up = parentOf(tracks, i); up !== null; up = parentOf(tracks, up)) heard[up] ||= "through";
  });
  return heard;
}
/** Whether nothing on it can be heard, as it's muted, or in something that is, or others are soloed. */
export function silentOf(tracks: Track[]): boolean[] {
  const solo = soloed(tracks);
  return hushedOf(tracks).map((hushed, i) => hushed || !solo[i]);
}

export function mixOf(groove: Pick<Groove, "tracks" | "desk" | "bpm">, { steady, early, listening }: Rules = {}): Mixing {
  const { tracks, bpm } = groove;
  const { buses, volume, muted } = deskOf(groove);
  const silent = silentOf(tracks);
  /** What a track does by itself, and what it comes to with every group it's in. Turning a group down turns down its reverb too. */
  const own = tracks.map((t) => times(sidesOf(t.pan ?? 0, steady), t.volume));
  const whole: Side2[] = [];
  tracks.forEach((_, i) => {
    const group = parentOf(tracks, i);
    whole.push(group === null ? own[i] : across(whole[group], own[i]));
  });
  const alone = buses.some((b) => b.solo);
  return {
    strips: tracks.map(({ id, sends = [0, 0] }, i) => {
      const into = parentOf(tracks, i);
      const splits = splitsOf(itemsOf(tracks[i]));
      // What's silent still goes the same way, so nothing has to stop for it to be heard again.
      const way = { ...(into !== null && { into }), ...(splits.length > 0 && { splits }) };
      if (silent[i]) return { id, gains: [0, 0], ...way };
      return {
        id,
        gains: own[i],
        ...((sends[0] > 0 || sends[1] > 0) && { sends: [times(early ? LEVEL : whole[i], sends[0]), times(early ? LEVEL : whole[i], sends[1])] as [Side2, Side2] }),
        ...way,
      };
    }),
    buses: buses.map((b) => {
      const { effect } = b;
      return {
        gains: b.muted || (alone && !b.solo) ? [0, 0] : times(sidesOf(b.pan, steady), b.volume),
        effect: effect.kind === "delay" ? { kind: "delay", seconds: Math.min(3, (effect.beats * 60) / bpm), again: effect.again, tone: effect.tone, cross: effect.cross } : effect,
      };
    }) as Mixing["buses"],
    // With only A or B soloed, it's just what comes out of that.
    direct: alone && !tracks.some((t) => t.solo) ? 0 : 1,
    master: muted ? 0 : volume,
    mono: !!listening?.mono,
    dim: listening?.dim ?? 1,
  };
}

// ---- Changing it ----

export type StripPart = Partial<Pick<Track, "volume" | "muted" | "pan" | "solo" | "sends">>;
/** Something done in the mixer, the transport or the master. A track is named by its id, as it can move meanwhile.
 * With `only`, a solo takes the place of any others. */
export type Op =
  | { do: "strip"; id: number; set: StripPart; only?: boolean }
  /** Nothing is soloed any more. */
  | { do: "all" }
  | { do: "bus"; n: 0 | 1; set: Partial<Bus>; only?: boolean }
  | { do: "master"; set: Partial<Pick<Desk, "volume" | "muted">> }
  | { do: "tempo"; bpm: number }
  | { do: "loop" }
  /** Only for whoever is listening. */
  | { do: "mono" }
  | { do: "dim" }
  /** Play or stop, and everything else that has a key. */
  | { do: "key"; id: string }
  | { do: "bar"; bar: number }
  /** Has a panel back in the studio. */
  | { do: "show"; area: PanelArea }
  | { do: "pick"; id: number; more: boolean }
  /** Puts a plugin at the end of a track's rack or of one of the chains in it, or at a place there. Its settings are as it has them when it's new. */
  | { do: "addEffect"; id: number; effect: Omit<Insert, "state">; chain?: number; at?: number }
  /** Puts in a synth, before the effects. `beside` has two chains, for if there's one already. */
  | { do: "addSynth"; id: number; effect: Omit<Insert, "state">; beside: Rack; chain?: number }
  /** Puts in something that moves the plugins' knobs, at the end or at a place. */
  | { do: "addMover"; id: number; mover: Mover; chain?: number; at?: number }
  /** Changes what it is, or turns it if it's a big knob. */
  | { do: "mover"; id: number; key: number; set: Partial<Pick<Mover, "wave" | "at">> }
  /** Has it move a knob, or move one by more or less. */
  | { do: "move"; id: number; key: number; move: Move }
  | { do: "muteMove"; id: number; key: number; of: number; knob: number; muted: boolean }
  | { do: "dropMove"; id: number; key: number; of: number; knob: number }
  /** Turns a plugin, a box or a mover on or off. */
  | { do: "effect"; id: number; key: number; on: boolean }
  /** Moves a plugin or a box to a place in the rack or in a chain, of this track or `into` another. */
  | { do: "moveEffect"; id: number; key: number; to: number; chain?: number; into?: number }
  /** Takes away a plugin, a box, or a chain. */
  | { do: "dropEffect"; id: number; key: number }
  /** Puts a rack at the end of the track's or of one of its chains, or around what's `around`, which goes in its last chain. */
  | { do: "addBox"; id: number; box: Rack; chain?: number; at?: number; around?: number }
  | { do: "addChain"; id: number; key: number; chain: Chain }
  /** With `only`, a solo takes the place of any others in the box. */
  | { do: "chain"; id: number; key: number; set: Partial<Pick<Chain, "name" | "volume" | "muted" | "solo">>; only?: boolean }
  | { do: "nameBox"; id: number; key: number; name: string }
  /** Folds a plugin or a box down to a strip, or everything in the rack if there's no `key`. */
  | { do: "foldEffect"; id: number; key?: number; folded: boolean }
  /** Which page of a plugin's knobs shows, or which chain of a box. */
  | { do: "page"; id: number; key: number; page: string }
  | { do: "chainShown"; id: number; key: number }
  /** The knobs that the user has chosen for a plugin, or none. */
  | { do: "knobs"; id: number; key: number; knobs: number[] }
  /** Saves a track's rack, or just one box or plugin of it, in the place of `old` if there's one with that name. */
  | { do: "saveRack"; id: number; key?: number; name: string; old: string | null }
  /** Puts a saved rack at the end of a track's. */
  | { do: "useRack"; id: number; path: string }
  /** Opens its own window. */
  | { do: "openEffect"; id: number; key: number }
  /** Has another go at one that was left out. */
  | { do: "tryEffect"; id: number; key: number }
  /** Shows the effects of a track. */
  | { do: "effects"; id: number }
  /** Shows the plugins there are to add, or puts them away. */
  | { do: "finding"; on: boolean }
  /** Has the computer's keys play higher or lower. */
  | { do: "octave"; by: 1 | -1 };

/** What an `Op` can change. */
export type Mixed = Pick<Groove, "tracks" | "desk" | "bpm" | "looped">;

const withoutSolo = <T extends { solo?: boolean }>(one: T): T => {
  if (!one.solo) return one;
  const { solo: _, ...rest } = one;
  return rest as T;
};
/** What's as it always is isn't kept, so a groove's file stays small. */
function tidyTrack(track: Track): Track {
  const { pan, solo, sends, ...rest } = track;
  return { ...rest, ...(pan && { pan }), ...(solo && { solo }), ...(sends && (sends[0] > 0 || sends[1] > 0) && { sends }) };
}

/** Changes the effects on a track, if `change` gives back others. */
export function onTrack<G extends Mixed>(groove: G, id: number, change: (effects: Item[]) => Item[]): G {
  const track = groove.tracks.find((t) => t.id === id);
  const effects = tidyMoves(synthsFirst(change(itemsOf(track))));
  return !track || effects === itemsOf(track) ? groove : { ...groove, tracks: groove.tracks.map((t) => (t === track ? withInserts(t, effects) : t)) };
}

const onMover = <G extends Mixed>(groove: G, { id, key }: { id: number; key: number }, change: (mover: Mover) => Mover): G => onTrack(groove, id, (all) => mapItem(all, key, (e) => (isMover(e) ? change(e) : e)));

/** The same with another track, which has to have room for it where it's to go. */
function moveOver<G extends Mixed>(groove: G, id: number, key: number, into: number, to: number, chain?: number): G {
  const item = findItem(itemsOf(groove.tracks.find((t) => t.id === id)), key);
  if (!item) return groove;
  const there = onTrack(groove, into, (all) => putItems(all, [item], chain, to));
  return there === groove ? groove : onTrack(there, id, (all) => dropItem(all, key));
}
const tidyChain = ({ solo, ...c }: Chain): Chain => ({ ...c, ...(solo && { solo }) });
const without = <T extends Item>({ folded: _, ...rest }: T) => rest as T;

/** Does it, or gives back the very same if it doesn't change anything here. */
export function turn<G extends Mixed>(groove: G, op: Op): G {
  const desk = deskOf(groove);
  switch (op.do) {
    case "strip": {
      if (!groove.tracks.some((t) => t.id === op.id)) return groove;
      const tracks = groove.tracks.map((t) => (t.id === op.id ? tidyTrack({ ...t, ...op.set }) : op.only ? withoutSolo(t) : t));
      return { ...groove, tracks, ...(op.only && { desk: { ...desk, buses: desk.buses.map(withoutSolo) as Desk["buses"] } }) };
    }
    case "bus": {
      const buses = desk.buses.map((b, n) => (n === op.n ? { ...b, ...op.set } : op.only ? withoutSolo(b) : b)) as Desk["buses"];
      return { ...groove, desk: { ...desk, buses }, ...(op.only && { tracks: groove.tracks.map(withoutSolo) }) };
    }
    case "all":
      return noSolo(groove);
    case "master":
      return { ...groove, desk: { ...desk, ...op.set } };
    case "tempo":
      return op.bpm === groove.bpm ? groove : { ...groove, bpm: op.bpm };
    case "loop":
      return { ...groove, looped: !groove.looped };
    case "addEffect":
      return onTrack(groove, op.id, (all) => (findItem(all, op.effect.key) ? all : synthsFirst(putItems(all, [{ ...op.effect, state: "" }], op.chain, op.at))));
    case "addSynth":
      return onTrack(groove, op.id, (all) => (findItem(all, op.effect.key) ? all : addSynth(all, { ...op.effect, state: "" }, op.beside, op.chain)));
    case "effect":
      return onTrack(groove, op.id, (all) => mapItem(all, op.key, (e) => {
        if (isPlugin(e)) return e.on === op.on ? e : { ...e, on: op.on };
        const { off, ...rest } = e;
        return !off === op.on ? e : { ...rest, ...(!op.on && { off: true }) };
      }));
    case "page":
      return onTrack(groove, op.id, (all) => mapItem(all, op.key, (e) => (!isPlugin(e) || e.page === op.page ? e : { ...e, page: op.page })));
    case "chainShown":
      return onTrack(groove, op.id, (all) => mapAll(all, (e) => (isBox(e) && chainOf(e).key !== op.key && e.chains.some((c) => c.key === op.key) ? { ...e, shows: op.key } : e)));
    case "knobs":
      return onTrack(groove, op.id, (all) => mapItem(all, op.key, (e) => {
        if (!isPlugin(e)) return e;
        const { knobs: _, ...rest } = e;
        return { ...rest, ...(op.knobs.length > 0 && { knobs: op.knobs }) };
      }));
    case "addMover":
      return onTrack(groove, op.id, (all) => (findItem(all, op.mover.key) ? all : putItems(all, [op.mover], op.chain, op.at)));
    case "mover":
      return onMover(groove, op, (m) => (op.set.at !== undefined && op.set.at === m.at ? m : { ...m, ...op.set }));
    case "move":
      return onMover(groove, op, (m) => withMove(m, op.move));
    case "muteMove":
      return onMover(groove, op, (m) => {
        const move = m.moves.find((one) => one.key === op.of && one.knob === op.knob);
        if (!move) return m;
        const { muted: _, ...rest } = move;
        return withMove(m, op.muted ? { ...rest, muted: true } : rest);
      });
    case "dropMove":
      return onMover(groove, op, (m) => (m.moves.some((one) => one.key === op.of && one.knob === op.knob) ? { ...m, moves: m.moves.filter((one) => one.key !== op.of || one.knob !== op.knob) } : m));
    case "moveEffect":
      return op.into === undefined || op.into === op.id ? onTrack(groove, op.id, (all) => moveInsert(all, op.key, op.to, op.chain)) : moveOver(groove, op.id, op.key, op.into, op.to, op.chain);
    case "dropEffect":
      return onTrack(groove, op.id, (all) => dropItem(all, op.key));
    case "addBox":
      return onTrack(groove, op.id, (all) => {
        if (findItem(all, op.box.key)) return all;
        if (op.around === undefined) return synthsFirst(putItems(all, [op.box], op.chain, op.at));
        const last = op.box.chains.at(-1)!;
        return mapItem(all, op.around, (e) => ({ ...op.box, chains: op.box.chains.with(-1, { ...last, effects: [...last.effects, e] }) }));
      });
    case "addChain":
      return onTrack(groove, op.id, (all) => mapItem(all, op.key, (e) => (!isBox(e) || e.chains.some((c) => c.key === op.chain.key) ? e : { ...e, shows: op.chain.key, chains: [...e.chains, op.chain] })));
    case "chain":
      return onTrack(groove, op.id, (all) => mapChain(all, op.key, (c) => tidyChain({ ...c, ...op.set }), (c) => (op.only ? withoutSolo(c) : c)));
    case "nameBox":
      return onTrack(groove, op.id, (all) => mapItem(all, op.key, (e) => {
        if (isPlugin(e)) return e;
        const { name: _, ...rest } = e;
        return { ...rest, ...(op.name && { name: op.name }) };
      }));
    case "foldEffect":
      return onTrack(groove, op.id, (all) => {
        const fold = (e: Item): Item => (!!e.folded === op.folded ? e : { ...without(e), ...(op.folded && { folded: true }) });
        return op.key === undefined ? mapAll(all, fold) : mapItem(all, op.key, fold);
      });
    default:
      return groove;
  }
}
/** Whether it's to a track's effects. */
export const isEffectOp = (op: Op) => ["addEffect", "addSynth", "effect", "moveEffect", "dropEffect", "addBox", "addChain", "chain", "nameBox", "knobs", "addMover", "mover", "move", "muteMove", "dropMove"].includes(op.do);
/** Changes with the same name straight after each other are undone as one, and those without one never are. */
export const nameOfOp = (op: Op) =>
  op.do === "chain" && op.set.volume !== undefined ? `chain ${op.key}` : op.do === "move" ? `move ${op.key} ${op.move.key} ${op.move.knob}` : op.do === "mover" && op.set.at !== undefined ? `turn ${op.key}` : isEffectOp(op) ? "" : op.do === "strip" ? `${Object.keys(op.set).join()} ${op.id}` : op.do === "bus" ? `bus ${op.n} ${Object.keys(op.set).join()}` : op.do === "master" ? `master ${Object.keys(op.set).join()}` : op.do;

/** With nothing soloed. */
export const noSolo = <G extends Mixed>(groove: G): G => ({ ...groove, tracks: groove.tracks.map(withoutSolo), ...(groove.desk && { desk: { ...groove.desk, buses: groove.desk.buses.map(withoutSolo) as Desk["buses"] } }) });
export const anySolo = (groove: Pick<Groove, "tracks" | "desk">) => groove.tracks.some((t) => t.solo) || deskOf(groove).buses.some((b) => b.solo);

/** The strips, with those in a group inside it, for drawing them. */
export type Strips = { at: number; inside: Strips[] | null };
export function stripsOf(tracks: Track[], from = 0, to = tracks.length, deep = 0): Strips[] {
  const all: Strips[] = [];
  for (let i = from; i < to; ) {
    let end = i + 1;
    while (end < to && deepOf(tracks[end]) > deep) end++;
    all.push({ at: i, inside: isGroup(tracks, i) ? stripsOf(tracks, i + 1, end, deep + 1) : null });
    i = end;
  }
  return all;
}

// ---- Reading a saved one ----

const between = (low: number, x: number, high: number) => Math.max(low, Math.min(high, x));
const number = (x: unknown, low: number, high: number, plain: number) => (typeof x === "number" && Number.isFinite(x) ? between(low, x, high) : plain);

function readEffect(data: unknown, plain: BusEffect): BusEffect {
  const from = (data ?? {}) as Partial<Omit<Reverb, "kind">> & Partial<Omit<Delay, "kind">> & { kind?: unknown };
  if (from.kind === "none") return { kind: "none" };
  if (from.kind === "reverb")
    return { kind: "reverb", seconds: number(from.seconds, 0.2, LONGEST_REVERB, PLAIN_REVERB.seconds), before: number(from.before, 0, LATEST_REVERB, PLAIN_REVERB.before), tone: number(from.tone, 0, 1, PLAIN_REVERB.tone) };
  if (from.kind === "delay")
    return { kind: "delay", beats: number(from.beats, 0.125, 4, PLAIN_DELAY.beats), again: number(from.again, 0, 0.95, PLAIN_DELAY.again), tone: number(from.tone, 0, 1, PLAIN_DELAY.tone), cross: from.cross !== false };
  return plain;
}
export function readDesk(data: unknown): Desk | undefined {
  if (!data || typeof data !== "object") return undefined;
  const { buses, volume, muted } = data as Partial<Desk>;
  return {
    buses: PLAIN_DESK.buses.map((plain, n): Bus => {
      const from = (Array.isArray(buses) ? (buses[n] ?? {}) : {}) as Partial<Bus>;
      return { volume: number(from.volume, 0, 2, 1), muted: from.muted === true, pan: number(from.pan, -1, 1, 0), ...(from.solo === true && { solo: true }), effect: readEffect(from.effect, plain.effect) };
    }) as Desk["buses"],
    volume: number(volume, 0, 2, 1),
    muted: muted === true,
  };
}
/** The parts of a track that are the mixer's. */
export function readStrip(data: unknown): Pick<Track, "pan" | "solo" | "sends"> {
  const { pan, solo, sends } = (data ?? {}) as Partial<Track>;
  const [a, b] = [0, 1].map((n) => number(Array.isArray(sends) ? sends[n] : 0, 0, 1, 0));
  const over = number(pan, -1, 1, 0);
  return { ...(over !== 0 && { pan: over }), ...(solo === true && { solo: true }), ...((a > 0 || b > 0) && { sends: [a, b] }) };
}

// ---- Sharing it with other windows ----

/** Everything the mixer, the transport and the master show, wherever they are. `seen` is the last thing the studio did for each window. */
export type Board = Mixed & {
  bar: number;
  least: number;
  names: string[];
  /** What colour each track is, as the styles say it. */
  colours: string[];
  /** The tracks that are picked. */
  picked: number[];
  /** The track whose effects show, by its id, and whether it's looking for one to add. */
  shown: number;
  finding: boolean;
  /** The lowest note that the computer's keys play, while they're switched on. */
  keys: number | null;
  /** It's playing, or it's about to. */
  on: boolean;
  empty: boolean;
  /** Where it plays from next, in beats. */
  begin: number;
  click: boolean;
  mono: boolean;
  dim: boolean;
  seen: Record<string, number>;
};
export type Sent = { from: string; n: number; op: Op };

/** The board as it'll be once the studio has done these. */
export const ahead = (board: Board, waiting: Sent[]): Board =>
  waiting.reduce((now, { op }) => (op.do === "mono" || op.do === "dim" ? { ...now, [op.do]: !now[op.do] } : op.do === "finding" ? { ...now, finding: op.on } : turn(now, op)), board);
/** Those that the studio hasn't done yet. */
export const waitingFor = (board: Board, sent: Sent[]) => sent.filter((s) => s.n > (board.seen[s.from] ?? 0));

// ---- What the panels write and draw ----

/** Where a fader's handle is, from 0 to 1. There's more room near the top, where small changes matter. */
export const faderPlace = (level: number, most: number) => Math.sqrt(Math.max(0, Math.min(1, level / most)));
export const faderLevel = (place: number, most: number) => Number((Math.max(0, Math.min(1, place)) ** 2 * most).toFixed(4));
/** Such as "5 . 2 . 1": the bar, the beat and the quarter of that beat. */
export const barText = (beat: number, bar: number) => {
  const at = Math.max(0, beat) + 1e-6;
  return [Math.floor(at / bar), Math.floor(at % bar), Math.floor((at % 1) * 4)].map((n) => n + 1).join(" . ");
};
/** Such as "0:08.5". */
export const timeText = (seconds: number) => {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
};

/** The studio's panels, and where each can be. */
export type PanelArea = "mixer" | "transport" | "master" | "inserts";
export type PanelSpot = "top" | "bottom" | "left" | "right";
export const SPOTS: readonly (readonly [PanelSpot, string])[] = [["top", "Along the top"], ["bottom", "Along the bottom"], ["left", "On the left"], ["right", "On the right"]];
/** The transport can also be in the mixer's top row, where it takes no room of its own. */
export type BarSpot = PanelSpot | "mixer";
type Box = { left: number; top: number; width: number; height: number };
/** Where a panel would go if it was let go of here, or "out" for a window of its own. `mixer` is only for one that can go on that. */
export function spotUnder({ x, y }: { x: number; y: number }, box: Box, window: { width: number; height: number }, mixer?: Box): BarSpot | "out" {
  if (x < 0 || y < 0 || x > window.width || y > window.height) return "out";
  if (mixer && x >= mixer.left && x <= mixer.left + mixer.width && y >= mixer.top && y <= mixer.top + mixer.height) return "mixer";
  const [across, down] = [(x - box.left) / box.width, (y - box.top) / box.height];
  const near: [PanelSpot, number][] = [["top", down], ["bottom", 1 - down], ["left", across], ["right", 1 - across]];
  return near.sort((a, b) => a[1] - b[1])[0][0];
}
