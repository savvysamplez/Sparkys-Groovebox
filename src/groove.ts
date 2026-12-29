// Working out where samples go in the studio, and what the engine should play. Places and
// lengths are in beats, and there are four to a bar.

import type { Cut, Plan, Sample, SampleSound } from "./engine.ts";
import { WHOLE } from "./chops.ts";
import type { Grid } from "./snippet.ts";

/** `long` may be less than the sample, or many times round. With `fit`, it goes along with the tempo.
 * `skip` is how far in it starts, which the second half of one that was split has. With `cut`, the
 * sample is only that part of the file, as pieces from the sampler are. */
export type Clip = { id: number; track: number; path: string; at: number; long: number; fit: boolean; skip?: number; cut?: Cut };
export type Track = { volume: number; muted: boolean; name?: string };
/** Later clips are on top of earlier ones, and only what's on top is heard. With `loop`, only that part goes
 * round. `song` and `sample` are what it was last made into. */
export type Groove = { bpm: number; looped: boolean; loop?: Loop; tracks: Track[]; clips: Clip[]; song?: Sample; sample?: Sample };
export type Loop = { from: number; to: number };
/** What's known about each sample, by its `soundKey`. It's `null` if the file isn't there. */
export type Sounds = Record<string, SampleSound | null>;
/** Pieces of one file are different sounds. */
export const soundKey = ({ path, cut }: Pick<Clip, "path" | "cut">) => (cut ? JSON.stringify([path, cut.from, cut.to, cut.reverse, cut.speed, cut.fade, cut.gain]) : path);

export const BAR = 4;
export const MOST_TRACKS = 8;
/** More than anyone needs, but a laptop can still play them all at once. */
export const MOST_CLIPS = 1000;
/** In seconds, and the engine says the same. */
const LONGEST = 300;
export const [SLOWEST, FASTEST] = [60, 200];
export const SHORTEST = 0.25;
const TRACK: Track = { volume: 1, muted: false };
/** The longest name a track can have. */
export const NAME = 30;
export const EMPTY: Groove = { bpm: 120, looped: true, tracks: [TRACK, TRACK, TRACK, TRACK], clips: [] };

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

/** The tempo for a new groove, from the first sample that's put in it. */
export const tempoOf = (bpm: number) => Math.round(fold(bpm / 80, 1) * 80);

/** What samples in the studio catch on. The sampler's grid has fewer. */
export type Step = Grid | "twos" | "eighths" | "triplets" | "fastTriplets";
/** Each with its length in beats, and the name musicians know it by. */
export const STEPS: [Step, number, string][] = [
  ["off", 0, "Off"], ["bars", BAR, "1 bar"], ["twos", 2, "1/2"], ["beats", 1, "1/4 (a beat)"], ["halves", 0.5, "1/8"], ["quarters", 0.25, "1/16"], ["eighths", 0.125, "1/32"],
  ["triplets", 1 / 3, "1/8 triplets"], ["fastTriplets", 1 / 6, "1/16 triplets"],
];
export const stepOf = (step: Step) => STEPS.find(([s]) => s === step)?.[1] ?? 1;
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
export const placeName = (at: number) => {
  const beats = Math.round(at * 1000) / 1000;
  const bar = Math.floor(beats / BAR);
  return `Bar ${bar + 1}, beat ${Number((beats - bar * BAR + 1).toFixed(3))}`;
};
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
export const beatsLong = ({ clips }: Groove) => Math.max(BAR, Math.ceil(clips.reduce((most, c) => Math.max(most, c.at + c.long), 0) / BAR - 0.001) * BAR);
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
export const beatsMost = (bpm: number) => Math.floor((LONGEST * bpm) / 60 / BAR) * BAR;
/** The slowest it can go without taking longer than that. */
export const slowest = (groove: Groove) => Math.max(SLOWEST, Math.ceil((beatsLong(groove) * 60) / LONGEST));
export const secondsLong = (groove: Groove) => (beatsLong(groove) * 60) / groove.bpm;
/** How much to show, so there's always room for more. It only changes now and then, so things stay put. */
export function beatsShown(groove: Groove): number {
  let shown = 8 * BAR;
  while (shown < beatsLong(groove) + BAR) shown *= 2;
  return Math.min(shown, Math.max(beatsMost(groove.bpm), beatsLong(groove)));
}

/** Puts a clip somewhere, keeping it on the tracks and inside the time there is. */
export function place(groove: Groove, clip: Clip, to: Partial<Pick<Clip, "at" | "long" | "track">>): Clip {
  const most = Math.max(beatsMost(groove.bpm), beatsLong(groove));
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

/** Puts a track at the bottom if `track` is the one after the last, and there's room. */
export const withTrack = (groove: Groove, track: number): Groove => (track === groove.tracks.length && track < MOST_TRACKS ? { ...groove, tracks: [...groove.tracks, TRACK] } : groove);

/** Moves these together, as far as there's room for all of them. They go on top of what's there. */
export function moveAll(groove: Groove, ids: number[], along: number, down = 0): Groove {
  const [moving, still] = [groove.clips.filter((c) => ids.includes(c.id)), groove.clips.filter((c) => !ids.includes(c.id))];
  if (moving.length === 0) return groove;
  const most = Math.max(beatsMost(groove.bpm), beatsLong(groove));
  const by = between(-Math.min(...moving.map((c) => c.at)), along, most - Math.max(...moving.map(endOf)));
  const lanes = moving.map((c) => c.track);
  const under = between(-Math.min(...lanes), down, groove.tracks.length - 1 - Math.max(...lanes));
  if (by === 0 && under === 0) return groove;
  return { ...groove, clips: [...still, ...moving.map((c) => ({ ...c, at: Math.max(0, c.at + by), track: c.track + under }))] };
}

export const nextId = ({ clips }: Groove) => clips.reduce((most, c) => Math.max(most, c.id), 0) + 1;

/** Adds a sample. The first one sets the tempo. */
export function addClip(groove: Groove, path: string, sound: SampleSound, track: number, at: number, cut?: Cut): { groove: Groove; id: number } {
  const bpm = groove.clips.length === 0 && sound.bpm !== null ? between(SLOWEST, tempoOf(sound.bpm), FASTEST) : groove.bpm;
  const next = { ...withTrack(groove, track), bpm };
  const id = nextId(groove);
  const clip = place(next, { id, track, path, at: 0, long: fitOf(sound, bpm, true).every, fit: true, ...(cut && { cut }) }, { at, track });
  return { groove: { ...next, clips: [...next.clips, clip] }, id };
}

/** The end of the first empty track, or of the one with room soonest, on the next line of the grid. */
export function freeSpot({ tracks, clips }: Groove, step: number): { track: number; at: number } {
  const ends = tracks.map((_, i) => clips.reduce((most, c) => (c.track === i ? Math.max(most, c.at + c.long) : most), 0));
  const track = ends.indexOf(Math.min(...ends));
  return { track, at: step > 0 ? Math.max(0, Math.ceil(ends[track] / step - 0.001) * step) : ends[track] };
}

export const changeClip = (groove: Groove, id: number, change: (clip: Clip) => Clip): Groove => ({ ...groove, clips: groove.clips.map((c) => (c.id === id ? change(c) : c)) });

/** The same again straight after, if there's time for it. Several go on the next beat after the last one ends. */
export function repeat(groove: Groove, ids: number[]): { groove: Groove; ids: number[] } | null {
  const these = groove.clips.filter((c) => ids.includes(c.id));
  const [from, to] = [Math.min(...these.map((c) => c.at)), Math.max(...these.map(endOf))];
  const long = these.length > 1 ? Math.ceil(to - from - 0.001) : to - from;
  if (these.length === 0 || to + long > beatsMost(groove.bpm)) return null;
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
  if (end - start > beatsMost(groove.bpm)) return null;
  // They keep a track each, or they'd hide one another.
  while (groove.tracks.length <= bottom - top && groove.tracks.length < MOST_TRACKS) groove = withTrack(groove, groove.tracks.length);
  const last = groove.tracks.length - 1;
  const [first, lane] = [between(0, at, Math.max(beatsMost(groove.bpm), beatsLong(groove)) - (end - start)), Math.max(0, between(0, track, last - (bottom - top)))];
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

export const dropTrack = (groove: Groove, track: number): Groove => ({
  ...groove,
  tracks: groove.tracks.filter((_, i) => i !== track),
  clips: groove.clips.filter((c) => c.track !== track).map((c) => (c.track > track ? { ...c, track: c.track - 1 } : c)),
});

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
/** Where a clip lies over others, with what's under it there. */
export const coveredBy = (clips: Clip[], i: number): { under: Clip; from: number; to: number }[] =>
  clips.slice(0, i).flatMap((under) => {
    const [from, to] = [Math.max(under.at, clips[i].at), Math.min(endOf(under), endOf(clips[i]))];
    return under.track === clips[i].track && to - from > 0.001 ? [{ under, from, to }] : [];
  });

/** What the engine needs to know to play it. */
export function planOf(groove: Groove, sounds: Sounds): Plan {
  const around = groove.looped ? loopOf(groove) : null;
  // One whose file has gone doesn't hide what's under it.
  const clips = groove.clips.filter((c) => sounds[soundKey(c)]);
  const heard = heardOf(clips);
  return {
    beat: 60 / groove.bpm,
    beats: beatsLong(groove),
    looped: groove.looped,
    ...(around && { around }),
    levels: Array.from({ length: MOST_TRACKS }, (_, i) => (groove.tracks[i] && !groove.tracks[i].muted ? groove.tracks[i].volume : 0)),
    parts: clips.flatMap((clip, i) => {
      const { path, track, at, fit, skip = 0, cut } = clip;
      const { speed, every } = fitOf(sounds[soundKey(clip)]!, groove.bpm, fit);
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
export function read(data: unknown, made: Sample[] = []): Groove | null {
  const { bpm, looped, loop, tracks, clips } = (data ?? {}) as Partial<Groove>;
  if (!Array.isArray(tracks) || !Array.isArray(clips) || tracks.length === 0) return null;
  const known = new Set(made.map((m) => m.path));
  const kept = tracks.slice(0, MOST_TRACKS).map((t): Track => ({ volume: number(t?.volume, 0, 1.5, 1), muted: t?.muted === true, ...(typeof t?.name === "string" && t.name.trim() && { name: t.name.slice(0, NAME) }) }));
  const tempo = number(bpm, SLOWEST, FASTEST, 120);
  const most = beatsMost(tempo);
  const [from, to] = [number(loop?.from, 0, most, 0), number(loop?.to, 0, most, 0)];
  return {
    bpm: tempo,
    looped: looped !== false,
    ...(to > from && { loop: { from, to } }),
    tracks: kept,
    clips: clips
      .filter((c) => typeof c?.path === "string" && c.track >= 0 && c.track < kept.length && !(c.at >= most))
      .slice(0, MOST_CLIPS)
      .map((c, i) => {
        const path = known.has(c.path) ? c.path : (made.find((m) => tail(m.path) === tail(c.path))?.path ?? c.path);
        const at = number(c.at, 0, most, 0);
        const skip = number(c.skip, 0, Number.MAX_SAFE_INTEGER, 0);
        const cut = readCut(c.cut);
        return { id: i + 1, track: Math.floor(c.track), path, at, long: number(c.long, SHORTEST / 4, most - at, BAR), fit: c.fit !== false, ...(skip > 0 && { skip }), ...(cut && { cut }) };
      }),
  };
}

export const write = ({ bpm, looped, loop, tracks, clips }: Groove) => JSON.stringify({ bpm, looped, loop, tracks, clips }, null, 1);
