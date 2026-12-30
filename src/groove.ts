// Working out where samples go in the studio, and what the engine should play. Places and
// lengths are in beats, and there are four to a bar unless the groove says otherwise.

import type { Cut, Plan, Sample, SampleSound } from "./engine.ts";
import { WHOLE } from "./chops.ts";
import { mixOf, readDesk, readStrip, soloed, type Desk, type Rules } from "./desk.ts";
import { readInserts, type Item } from "./inserts.ts";
import { isGroup, LOWEST, oneMore, settle, standsFor, TALLEST, TONES } from "./nest.ts";
import type { Grid } from "./snippet.ts";

/** `long` may be less than the sample, or many times round. With `fit`, it goes along with the tempo.
 * `skip` is how far in it starts, which the second half of one that was split has. With `cut`, the
 * sample is only that part of the file, as pieces from the sampler are. With `once`, it's silent after its end
 * and doesn't go round. */
export type Clip = { id: number; track: number; path: string; at: number; long: number; fit: boolean; skip?: number; cut?: Cut; once?: boolean };
/** `deep` is how many groups it's in, and nest.ts says what makes a group. One that's `folded` doesn't show what's
 * in it. With `group`, it was made just to hold others. `tone` is its
 * colour, which is the user's `own` choice or just from where it was, and `id` is only for telling them apart while they're open. */
export type Track = { volume: number; muted: boolean; name?: string; deep?: number; folded?: boolean; group?: boolean; tone?: number; own?: boolean; tall?: number; id?: number; /** From -1 on the left to 1 on the right. */ pan?: number; /** Only this is heard, and others that say so. */ solo?: boolean; /** How much goes to A and to B, from 0 to 1. */ sends?: [number, number]; /** Its rack: the user's own plugins that it goes through, from the first one on, and boxes of chains side by side. */ effects?: Item[] };
/** Later clips are on top of earlier ones, and only what's on top is heard. With `loop`, only that part goes
 * round. `bar` is how many beats are in one, if it isn't four. `song` and `sample` are what it was last made into. */
export type Groove = { bpm: number; bar?: number; looped: boolean; loop?: Loop; tracks: Track[]; clips: Clip[]; /** The rest of the mixer. */ desk?: Desk; song?: Sample; sample?: Sample };
export type Loop = { from: number; to: number };
/** What's known about each sample, by its `soundKey`. It's `null` if the file isn't there. */
export type Sounds = Record<string, SampleSound | null>;
/** Pieces of one file are different sounds. */
export const soundKey = ({ path, cut }: Pick<Clip, "path" | "cut">) => (cut ? JSON.stringify([path, cut.from, cut.to, cut.reverse, cut.speed, cut.fade, cut.gain]) : path);

/** The beats in a bar, unless a groove has its own. */
export const BAR = 4;
export const BARS = [3, 4, 5, 6, 7];
export const barOf = ({ bar = BAR }: Pick<Groove, "bar">) => bar;
/** More than anyone needs, but a laptop can still play them all at once. */
export const MOST_CLIPS = 1000;
/** In seconds, and the engine says the same. */
const LONGEST = 300;
export const [SLOWEST, FASTEST] = [60, 200];
export const SHORTEST = 0.25;
/** The first few, which are the same each time. */
const some = (count: number): Track[] => Array.from({ length: count }, (_, i) => ({ volume: 1, muted: false, id: i + 1 }));
/** The category that copies go in when they're made by themselves, as in studio.rs. */
export const SAFE = "Safe copies";
/** The longest name a track can have. */
export const NAME = 30;
export const EMPTY: Groove = { bpm: 120, looped: true, tracks: some(4), clips: [] };
/** An empty one, as the user likes them to start. */
export const freshGroove = ({ bpm, tracks, looped, bar, desk }: { bpm: number; tracks: number; looped: boolean; bar: number; desk?: Desk }): Groove => ({
  bpm, ...(bar !== BAR && { bar }), looped, tracks: some(Math.max(1, tracks)), clips: [], ...(desk && { desk }),
});

const between = (low: number, x: number, high: number) => Math.max(low, Math.min(high, x));

/** Keeps a tempo from sounding twice as fast or half as fast as it should. */
function fold(ratio: number, low: number) {
  while (ratio >= low * 2) ratio /= 2;
  while (ratio < low) ratio *= 2;
  return ratio;
}

/** How fast a sample plays, how much room it takes, and how often it goes round. */
export function fitOf(sound: SampleSound, bpm: number, fit: boolean): { speed: number; own: number; every: number } {
  const follows = fit && sound.bpm !== null;
  const speed = follows ? fold(bpm / sound.bpm!, Math.SQRT1_2) : 1;
  const own = ((sound.seconds / speed) * bpm) / 60;
  if (follows) {
    // One that was cut to the beat goes round exactly on it.
    const whole = Math.max(1, Math.round(own));
    return { speed, own, every: Math.abs(own - whole) < 0.15 ? whole : own };
  }
  // Anything else goes round on the next beat, or part of one, that it's finished by.
  let every = SHORTEST;
  while (every < own - 0.02) every *= 2;
  return { speed, own, every };
}
/** The same for a clip. One that plays once doesn't get to where it would go round. */
export function playOf(clip: Clip, sound: SampleSound, bpm: number) {
  const fitted = fitOf(sound, bpm, clip.fit);
  return clip.once ? { ...fitted, every: Math.max(fitted.every, (clip.skip ?? 0) + clip.long + 1) } : fitted;
}

/** The tempo for a new groove, from the first sample that's put in it. */
export const tempoOf = (bpm: number) => Math.round(fold(bpm / 80, 1) * 80);

/** What samples in the studio catch on. The sampler's grid has fewer. */
export type Step = Grid | "twos" | "eighths" | "triplets" | "fastTriplets";
/** Each with its length in beats, and the name musicians know it by. */
export const STEPS: [Step, number, string][] = [
  ["off", 0, "Off"], ["bars", BAR, "1 bar"], ["twos", 2, "1/2"], ["beats", 1, "1/4 (a beat)"], ["halves", 0.5, "1/8"], ["quarters", 0.25, "1/16"], ["eighths", 0.125, "1/32"],
  ["triplets", 1 / 3, "1/8 triplets"], ["fastTriplets", 1 / 6, "1/16 triplets"],
];
export const stepOf = (step: Step, bar = BAR) => (step === "bars" ? bar : (STEPS.find(([s]) => s === step)?.[1] ?? 1));
/** The next one that's finer, or wider if `by` is -1, leaving out triplets. From off, it's beats. */
export function nextStep(step: Step, by: 1 | -1): Step {
  if (step === "off") return "beats";
  const plain = STEPS.filter(([s]) => s !== "off" && !s.endsWith("riplets"));
  const now = stepOf(step);
  return (by === 1 ? plain.find(([, long]) => long < now) : plain.findLast(([, long]) => long > now))?.[0] ?? step;
}
/** How far apart to draw the lines between beats, where `wide` is the pixels to a beat. If they'd be too close together it's every other one, and so on. It's 0 if there's no room for any. */
export function linesBetween(step: number, wide: number, closest: number): number {
  if (step <= 0) return 0;
  let every = step;
  while (every * wide < closest) every *= 2;
  const parts = 1 / every; // they have to land on the beats as well
  return parts > 1.001 && Math.abs(parts - Math.round(parts)) < 0.001 ? every : 0;
}
/** A place in the words the ruler uses, such as "Bar 2, beat 3.5". */
export const placeName = (at: number, bar = BAR) => {
  const beats = Math.round(at * 1000) / 1000;
  const n = Math.floor(beats / bar);
  return `Bar ${n + 1}, beat ${Number((beats - n * bar + 1).toFixed(3))}`;
};
/** Minutes and seconds, such as "1:05". With `parts`, it goes to a hundredth. */
export function clock(seconds: number, parts = false): string {
  const all = Math.round(Math.max(0, seconds) * 100) / 100;
  const left = all - Math.floor(all / 60) * 60;
  return `${Math.floor(all / 60)}:${parts ? left.toFixed(2).padStart(5, "0") : String(Number(left.toFixed(1))).padStart(left % 1 > 0.01 ? 4 : 2, "0")}`;
}
export const snapTo = (beat: number, step: number) => (step > 0 ? Math.round(beat / step) * step : beat);

const endOf = (clip: Clip) => clip.at + clip.long;
/** Where the clips start and finish, for others to catch on, leaving out those that are being moved. */
export const edgesOf = (clips: Clip[], moving: number[] = []) => [...new Set(clips.filter((c) => !moving.includes(c.id)).flatMap((c) => [c.at, endOf(c)]))];
/** `near` is how close an edge has to be, in beats. With `long`, the far end of what's moving catches on them too. */
export type Catch = { step: number; edges?: number[]; near?: number; long?: number };
/** Where something lands: on the nearest line of the grid, or against another clip if one is close. */
export function catchOn(at: number, { step, edges = [], near = 0, long = 0 }: Catch): number {
  const line = snapTo(at, step);
  const spots = edges.flatMap((e) => (long > 0 ? [e, e - long] : [e])).filter((e) => e > -0.001 && Math.abs(e - at) <= near);
  if (spots.length === 0) return line;
  const edge = spots.reduce((best, e) => (Math.abs(e - at) < Math.abs(best - at) ? e : best));
  // A line that's nearer still wins, unless they're so close together that one always would be.
  return step > near * 2 && Math.abs(line - at) < Math.abs(edge - at) ? line : edge;
}

/** Where it finishes: the end of the last bar with something in it. */
export function beatsLong({ clips, bar = BAR }: Groove): number {
  return Math.max(bar, Math.ceil(clips.reduce((most, c) => Math.max(most, c.at + c.long), 0) / bar - 0.001) * bar);
}
/** The part that goes round, or `null` if that's all of it. */
export function loopOf(groove: Groove): [number, number] | null {
  const end = beatsLong(groove);
  const [from, to] = [groove.loop?.from ?? 0, Math.min(groove.loop?.to ?? end, end)];
  return to - from > SHORTEST - 0.001 && (from > 0.001 || to < end - 0.001) ? [from, to] : null;
}
/** Goes round just this part. If that's everything, or nothing, it goes round all of it. */
export function loopPart(groove: Groove, a: number, b: number): Groove {
  const { loop: _, ...rest } = groove;
  const end = beatsLong(groove);
  const [from, to] = [Math.min(a, b), Math.max(a, b)].map((x) => between(0, x, end));
  const next = { ...rest, looped: true, loop: { from, to } };
  return loopOf(next) ? next : { ...rest, looped: true };
}

/** The most beats there's time for. */
export const beatsMost = (bpm: number, bar = BAR) => Math.floor((LONGEST * bpm) / 60 / bar) * bar;
const mostOf = (groove: Groove) => beatsMost(groove.bpm, barOf(groove));
/** The slowest it can go without taking longer than that. */
export const slowest = (groove: Groove) => Math.max(SLOWEST, Math.ceil((beatsLong(groove) * 60) / LONGEST));
export const secondsLong = (groove: Groove) => (beatsLong(groove) * 60) / groove.bpm;
/** How much to show, so there's always room for more. It only changes now and then, so things stay put. */
export function beatsShown(groove: Groove): number {
  let shown = 8 * barOf(groove);
  while (shown < beatsLong(groove) + barOf(groove)) shown *= 2;
  return Math.min(shown, Math.max(mostOf(groove), beatsLong(groove)));
}
/** Counts another number of beats to a bar. Nothing moves, but it goes a little faster if it would end too late. */
export function withBar(groove: Groove, bar: number): Groove {
  const { bar: _, ...rest } = groove;
  const next = bar === BAR ? rest : { ...rest, bar };
  return { ...next, bpm: Math.max(next.bpm, slowest(next)) };
}

/** Puts a clip somewhere, keeping it on the tracks and inside the time there is. */
export function place(groove: Groove, clip: Clip, to: Partial<Pick<Clip, "at" | "long" | "track">>): Clip {
  const most = Math.max(mostOf(groove), beatsLong(groove));
  const long = between(SHORTEST / 4, to.long ?? clip.long, to.long === undefined ? Infinity : most - clip.at);
  return { ...clip, long, at: between(0, to.at ?? clip.at, Math.max(0, most - long)), track: between(0, to.track ?? clip.track, groove.tracks.length - 1) };
}

/** Drags the front edge, so it starts further into the sample, or back where it did. The rest stays where it is. */
export function trimStart(clip: Clip, to: number): Clip {
  const { skip = 0, ...rest } = clip;
  const at = between(Math.max(0, clip.at - skip), to, endOf(clip) - SHORTEST / 4);
  const into = skip + at - clip.at;
  return { ...rest, at, long: endOf(clip) - at, ...(into > 0.0005 && { skip: into }) };
}

/** Puts a track at the bottom if `track` is the one after the last. */
export const withTrack = (groove: Groove, track: number): Groove => (track === groove.tracks.length ? { ...groove, tracks: oneMore(groove.tracks) } : groove);

/** Moves these together, as far as there's room for all of them. They go on top of what's there. */
export function moveAll(groove: Groove, ids: number[], along: number, down = 0): Groove {
  const [moving, still] = [groove.clips.filter((c) => ids.includes(c.id)), groove.clips.filter((c) => !ids.includes(c.id))];
  if (moving.length === 0) return groove;
  const most = Math.max(mostOf(groove), beatsLong(groove));
  const by = between(-Math.min(...moving.map((c) => c.at)), along, most - Math.max(...moving.map(endOf)));
  const lanes = moving.map((c) => c.track);
  const under = between(-Math.min(...lanes), down, groove.tracks.length - 1 - Math.max(...lanes));
  if (by === 0 && under === 0) return groove;
  return { ...groove, clips: [...still, ...moving.map((c) => ({ ...c, at: Math.max(0, c.at + by), track: c.track + under }))] };
}

export const nextId = ({ clips }: Groove) => clips.reduce((most, c) => Math.max(most, c.id), 0) + 1;

/** How a new sample is: whether it follows the tempo, the first one sets that, and it's silent past its end. */
export type Fresh = { fit?: boolean; leads?: boolean; once?: boolean };
/** Adds a sample. The first one sets the tempo. */
export function addClip(groove: Groove, path: string, sound: SampleSound, track: number, at: number, cut?: Cut, { fit = true, leads = true, once = false }: Fresh = {}): { groove: Groove; id: number } {
  const bpm = leads && groove.clips.length === 0 && sound.bpm !== null ? between(SLOWEST, tempoOf(sound.bpm), FASTEST) : groove.bpm;
  const next = { ...withTrack(groove, track), bpm };
  const id = nextId(groove);
  const clip = place(next, { id, track, path, at: 0, long: fitOf(sound, bpm, fit).every, fit, ...(cut && { cut }), ...(once && { once }) }, { at, track });
  return { groove: { ...next, clips: [...next.clips, clip] }, id };
}

/** The end of the first empty track, or of the one with room soonest, on the next line of the grid. Groups, and
 * what's folded away in them, are left alone, and it's a new track if there's nowhere else. */
export function freeSpot({ tracks, clips }: Groove, step: number): { track: number; at: number } {
  const shown = standsFor(tracks);
  const plain = tracks.flatMap((_, i) => (shown[i] === i && !isGroup(tracks, i) ? [i] : []));
  if (plain.length === 0) return { track: tracks.length, at: 0 };
  const ends = tracks.map((_, i) => (!plain.includes(i) ? Infinity : clips.reduce((most, c) => (c.track === i ? Math.max(most, c.at + c.long) : most), 0)));
  const track = ends.indexOf(Math.min(...ends));
  return { track, at: step > 0 ? Math.max(0, Math.ceil(ends[track] / step - 0.001) * step) : ends[track] };
}

export const changeClip = (groove: Groove, id: number, change: (clip: Clip) => Clip): Groove => ({ ...groove, clips: groove.clips.map((c) => (c.id === id ? change(c) : c)) });

/** The same again straight after, if there's time for it. Several go on the next beat after the last one ends. */
export function repeat(groove: Groove, ids: number[]): { groove: Groove; ids: number[] } | null {
  const these = groove.clips.filter((c) => ids.includes(c.id));
  const [from, to] = [Math.min(...these.map((c) => c.at)), Math.max(...these.map(endOf))];
  const long = these.length > 1 ? Math.ceil(to - from - 0.001) : to - from;
  if (these.length === 0 || to + long > mostOf(groove)) return null;
  return addAll(groove, these.map((c) => ({ ...c, at: c.at + long })));
}
/** Adds clips that are already where they should be, with new numbers. */
function addAll(groove: Groove, clips: Clip[]): { groove: Groove; ids: number[] } | null {
  if (groove.clips.length + clips.length > MOST_CLIPS) return null;
  const first = nextId(groove);
  const fresh = clips.map((c, i) => ({ ...c, id: first + i }));
  return { groove: { ...groove, clips: [...groove.clips, ...fresh] }, ids: fresh.map((c) => c.id) };
}

/** The shortest a clip can be. */
const LEAST = SHORTEST / 4;
const splits = (clip: Clip, beat: number) => beat - clip.at > LEAST - 0.001 && clip.at + clip.long - beat > LEAST - 0.001;

/** The nearest line of the grid that's inside a clip, or of a finer grid if there isn't one. */
export function insideOf(clip: Clip, beat: number, step: number): number | null {
  for (let fine = step; fine >= LEAST; fine /= 2) {
    const line = snapTo(beat, fine);
    const inside = [line, line - fine, line + fine].filter((l) => splits(clip, l)).sort((a, b) => Math.abs(a - beat) - Math.abs(b - beat));
    if (inside.length > 0) return inside[0];
  }
  return splits(clip, beat) ? beat : null;
}

/** Cuts a clip in two, which sound the same as before until one is moved. Gives back the second one. */
export function split(groove: Groove, id: number, beat: number): { groove: Groove; id: number } | null {
  const clip = groove.clips.find((c) => c.id === id);
  if (!clip || groove.clips.length >= MOST_CLIPS || !splits(clip, beat)) return null;
  const into = beat - clip.at;
  const second = { ...clip, id: nextId(groove), at: beat, long: clip.long - into, skip: (clip.skip ?? 0) + into };
  return { groove: { ...groove, clips: groove.clips.flatMap((c) => (c.id === id ? [{ ...c, long: into }, second] : [c])) }, id: second.id };
}

/** Puts copies of clips somewhere, laid out as they were. They can be from another groove. */
export function paste(into: Groove, from: Clip[], track: number, at: number): { groove: Groove; ids: number[] } | null {
  if (from.length === 0) return null;
  let groove = withTrack(into, track);
  const [start, end, top, bottom] = [Math.min(...from.map((c) => c.at)), Math.max(...from.map(endOf)), Math.min(...from.map((c) => c.track)), Math.max(...from.map((c) => c.track))];
  if (end - start > mostOf(groove)) return null;
  // They keep a track each, or they'd hide one another.
  while (groove.tracks.length <= bottom - top) groove = withTrack(groove, groove.tracks.length);
  const last = groove.tracks.length - 1;
  const [first, lane] = [between(0, at, Math.max(mostOf(groove), beatsLong(groove)) - (end - start)), Math.max(0, between(0, track, last - (bottom - top)))];
  return addAll(groove, from.map((c) => ({ ...c, at: first + c.at - start, track: Math.min(last, lane + c.track - top) })));
}

/** Changes whether a clip follows the tempo. A whole one still goes round once, and part of one stays the same part. */
export function refit(groove: Groove, clip: Clip, sound: SampleSound): Clip {
  const [was, now] = [fitOf(sound, groove.bpm, clip.fit), fitOf(sound, groove.bpm, !clip.fit)];
  const next = { ...clip, fit: !clip.fit };
  if (!clip.skip && clip.long > was.every - 0.001) return place(groove, next, { long: now.every });
  const by = was.speed / now.speed;
  return place(groove, clip.skip ? { ...next, skip: clip.skip * by } : next, { long: clip.long * by });
}

/** Whether a clip goes round again past its end, or is silent there. One that had gone round starts at the same part of the sound. */
export function goRound(groove: Groove, clip: Clip, sound: SampleSound, round: boolean): Clip {
  const { once: _, skip = 0, ...rest } = clip;
  if (round) return { ...rest, ...(skip > 0 && { skip }) };
  const into = skip % fitOf(sound, groove.bpm, clip.fit).every;
  return { ...rest, ...(into > 0.0005 && { skip: into }), once: true };
}

type Piece = [from: number, to: number];
/** The parts of each clip that can be heard, as what's on top of it on the same track hides the rest. */
export function heardOf(clips: Clip[]): Piece[][] {
  const above: Piece[][] = [];
  return clips.reduceRight<Piece[][]>((all, clip) => {
    const over = (above[clip.track] ??= []);
    let left: Piece[] = [[clip.at, endOf(clip)]];
    for (const [from, to] of over) left = left.flatMap(([a, b]): Piece[] => (to <= a || from >= b ? [[a, b]] : [[a, from], [to, b]])).filter(([a, b]) => b - a > 0.001);
    over.push([clip.at, endOf(clip)]);
    all.unshift(left);
    return all;
  }, []);
}
/** Takes away what's hidden on the tracks these are on, so that nothing is left under anything. It sounds the same. */
export function trimUnder(groove: Groove, ids: number[]): Groove {
  const lanes = new Set(groove.clips.filter((c) => ids.includes(c.id)).map((c) => c.track));
  const heard = heardOf(groove.clips);
  if (!groove.clips.some((c, i) => lanes.has(c.track) && (heard[i].length !== 1 || heard[i][0][0] !== c.at || heard[i][0][1] !== endOf(c)))) return groove;
  let next = nextId(groove);
  const clips = groove.clips.flatMap((c, i) => {
    if (!lanes.has(c.track)) return [c];
    return heard[i]
      .filter(([from, to]) => to - from > LEAST - 0.001)
      .map(([from, to], n) => {
        const { skip = 0, ...rest } = c;
        const into = skip + from - c.at;
        return { ...rest, id: n === 0 ? c.id : next++, at: from, long: to - from, ...(into > 0.0005 && { skip: into }) };
      });
  });
  return clips.length > MOST_CLIPS ? groove : { ...groove, clips };
}
/** Where a clip lies over others, with what's under it there. */
export const coveredBy = (clips: Clip[], i: number): { under: Clip; from: number; to: number }[] =>
  clips.slice(0, i).flatMap((under) => {
    const [from, to] = [Math.max(under.at, clips[i].at), Math.min(endOf(under), endOf(clips[i]))];
    return under.track === clips[i].track && to - from > 0.001 ? [{ under, from, to }] : [];
  });

/** `both` lets samples that overlap play together. `ease` is how long to fade where one is cut, in seconds. `rules` are the mixer's. */
export type How = { rules?: Rules; both?: boolean; ease?: number; clicks?: Omit<NonNullable<Plan["clicks"]>, "bar"> };
/** What the engine needs to know to play it. */
export function planOf(groove: Groove, sounds: Sounds, { both = false, ease, clicks, rules }: How = {}): Plan {
  const around = groove.looped ? loopOf(groove) : null;
  // One whose file has gone doesn't hide what's under it.
  const there = groove.clips.filter((c) => sounds[soundKey(c)]);
  // A group with something soloed in it lets that through, but not the samples of its own.
  const solo = soloed(groove.tracks);
  const clips = there.filter((c) => solo[c.track] !== "through");
  const heard = both ? clips.map((c): Piece[] => [[c.at, endOf(c)]]) : heardOf(clips);
  return {
    beat: 60 / groove.bpm,
    ...(groove.tracks.some((t) => t.effects) && { wired: true }),
    beats: beatsLong(groove),
    looped: groove.looped,
    ...(around && { around }),
    ...(ease !== undefined && { ease }),
    ...(clicks && { clicks: { ...clicks, bar: barOf(groove) } }),
    mix: mixOf(groove, rules),
    parts: clips.flatMap((clip, i) => {
      const { path, track, at, skip = 0, cut } = clip;
      const { speed, every } = playOf(clip, sounds[soundKey(clip)]!, groove.bpm);
      return heard[i].map(([from, to]) => ({ path, track, at: from, long: to - from, speed, every, skip: skip + from - at, ...(cut && { cut }) }));
    }),
  };
}

const number = (x: unknown, low: number, high: number, plain: number) => (typeof x === "number" && Number.isFinite(x) ? between(low, x, high) : plain);
function readCut(data: unknown): Cut | undefined {
  const { from, to, reverse, speed, fade, gain } = (data ?? {}) as Partial<Cut>;
  const cut = { from: number(from, 0, WHOLE, 0), to: number(to, 0, WHOLE, 0), reverse: reverse === true, speed: number(speed, 0.25, 4, 1), fade: number(fade, 0, 60, 0), gain: number(gain, 0, 2, 1) };
  return cut.to > cut.from ? cut : undefined;
}
/** The last two parts of a sample's path: its category and its name. */
export const tail = (path: string) => path.toLowerCase().split(/[\\/]/).slice(-2).join("/");

/** Reads a saved groove, making sense of what it can. Samples are found again if the Groovebox has moved. */
/** Whether there's anything in it that would be missed: a sample, or a plugin on a track. */
export const worthKeeping = ({ clips, tracks }: Pick<Groove, "clips" | "tracks">) => clips.length > 0 || tracks.some((t) => t.effects);
export function read(data: unknown, made: Sample[] = []): Groove | null {
  const { bpm, bar, looped, loop, tracks, clips, desk } = (data ?? {}) as Partial<Groove>;
  if (!Array.isArray(tracks) || !Array.isArray(clips) || tracks.length === 0) return null;
  const known = new Set(made.map((m) => m.path));
  const keys = new Set<number>(); // no two of the plugins or chains in a groove can have the same
  const kept = settle(
    tracks.map((t, i): Track => ({
      volume: number(t?.volume, 0, 2, 1), muted: t?.muted === true, id: i + 1,
      ...(typeof t?.name === "string" && t.name.trim() && { name: t.name.slice(0, NAME) }),
      ...(Number.isInteger(t?.deep) && t.deep! > 0 && { deep: t.deep }), ...(t?.folded === true && { folded: true }), ...(t?.group === true && { group: true }), ...(t?.tall! > 0 && { tall: Math.round(number(t.tall, LOWEST, TALLEST, LOWEST)) }),
      ...(Number.isInteger(t?.tone) && t.tone! >= 0 && t.tone! < TONES && { tone: t.tone, ...(t.own === true && { own: true }) }), ...readStrip(t), ...readInserts(t, keys),
    })),
  );
  const tempo = number(bpm, SLOWEST, FASTEST, 120);
  const beats = BARS.includes(bar!) ? bar! : BAR;
  const most = beatsMost(tempo, beats);
  const mixer = readDesk(desk);
  const [from, to] = [number(loop?.from, 0, most, 0), number(loop?.to, 0, most, 0)];
  return {
    bpm: tempo,
    ...(beats !== BAR && { bar: beats }),
    looped: looped !== false,
    ...(to > from && { loop: { from, to } }),
    tracks: kept,
    ...(mixer && { desk: mixer }),
    clips: clips
      .filter((c) => typeof c?.path === "string" && c.track >= 0 && c.track < kept.length && !(c.at >= most))
      .slice(0, MOST_CLIPS)
      .map((c, i) => {
        const path = known.has(c.path) ? c.path : (made.find((m) => tail(m.path) === tail(c.path))?.path ?? c.path);
        const at = number(c.at, 0, most, 0);
        const skip = number(c.skip, 0, Number.MAX_SAFE_INTEGER, 0);
        const cut = readCut(c.cut);
        return { id: i + 1, track: Math.floor(c.track), path, at, long: number(c.long, SHORTEST / 4, most - at, BAR), fit: c.fit !== false, ...(skip > 0 && { skip }), ...(cut && { cut }), ...(c.once === true && { once: true }) };
      }),
  };
}

/** The groove as it was, but with the mixer as it is now, wherever the tracks have moved to. */
export function keepLevels({ desk: _, ...was }: Groove, { tracks, desk }: Groove): Groove {
  const now = new Map(tracks.map((t) => [t.id, t]));
  const levels = ({ volume, muted, pan, solo, sends }: Track) => ({ volume, muted, ...(pan && { pan }), ...(solo && { solo }), ...(sends && { sends }) });
  return {
    ...was, ...(desk && { desk }),
    tracks: was.tracks.map((t) => {
      if (!now.has(t.id)) return t;
      const { pan, solo, sends, ...rest } = t;
      return { ...rest, ...levels(now.get(t.id)!) };
    }),
  };
}

/** The groove as it was, but with the tracks as tall as they are now, as that isn't for undoing. */
export function keepHeights(was: Groove, { tracks }: Groove): Groove {
  const now = new Map(tracks.map((t) => [t.id, t.tall]));
  return { ...was, tracks: was.tracks.map((t) => (now.has(t.id) && now.get(t.id) !== t.tall ? { ...t, tall: now.get(t.id) } : t)) };
}

export const write = ({ bpm, bar, looped, loop, tracks, clips, desk }: Groove) => JSON.stringify({ bpm, bar, looped, loop, tracks: tracks.map(({ id: _, ...t }) => t), desk, clips }, null, 1);
