// Working out where samples go in the studio, and what the engine should play. Places and
// lengths are in beats, and there are four to a bar.

import type { Plan, Sample, SampleSound } from "./engine.ts";
import type { Grid } from "./snippet.ts";

/** `long` may be less than the sample, or many times round. With `fit`, it goes along with the tempo. */
export type Clip = { id: number; track: number; path: string; at: number; long: number; fit: boolean };
export type Track = { volume: number; muted: boolean };
/** `song` and `sample` are what it was last made into. */
export type Groove = { bpm: number; looped: boolean; tracks: Track[]; clips: Clip[]; song?: Sample; sample?: Sample };
/** What's known about each sample. It's `null` if the file isn't there. */
export type Sounds = Record<string, SampleSound | null>;

export const BAR = 4;
export const MOST_TRACKS = 8;
/** More than anyone needs, but a laptop can still play them all at once. */
export const MOST_CLIPS = 1000;
/** In seconds, and the engine says the same. */
const LONGEST = 300;
export const [SLOWEST, FASTEST] = [60, 200];
export const SHORTEST = 0.25;
const TRACK: Track = { volume: 1, muted: false };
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

export const stepOf = (grid: Grid) => ({ off: 0, bars: BAR, beats: 1, halves: 0.5, quarters: 0.25 })[grid];
export const snapTo = (beat: number, step: number) => (step > 0 ? Math.round(beat / step) * step : beat);

/** Where it finishes: the end of the last bar with something in it. */
export const beatsLong = ({ clips }: Groove) => Math.max(BAR, Math.ceil(clips.reduce((most, c) => Math.max(most, c.at + c.long), 0) / BAR - 0.001) * BAR);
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

export const nextId = ({ clips }: Groove) => clips.reduce((most, c) => Math.max(most, c.id), 0) + 1;

/** Adds a sample. The first one sets the tempo. */
export function addClip(groove: Groove, path: string, sound: SampleSound, track: number, at: number): { groove: Groove; id: number } {
  const bpm = groove.clips.length === 0 && sound.bpm !== null ? between(SLOWEST, tempoOf(sound.bpm), FASTEST) : groove.bpm;
  const next = { ...groove, bpm };
  const id = nextId(groove);
  const clip = place(next, { id, track, path, at: 0, long: fitOf(sound, bpm, true).every, fit: true }, { at, track });
  return { groove: { ...next, clips: [...next.clips, clip] }, id };
}

export const changeClip = (groove: Groove, id: number, change: (clip: Clip) => Clip): Groove => ({ ...groove, clips: groove.clips.map((c) => (c.id === id ? change(c) : c)) });

/** Another one straight after it, if there's time for it. */
export function repeat(groove: Groove, id: number): { groove: Groove; id: number } | null {
  const clip = groove.clips.find((c) => c.id === id);
  if (!clip || groove.clips.length >= MOST_CLIPS || clip.at + clip.long * 2 > beatsMost(groove.bpm)) return null;
  const copy = { ...clip, id: nextId(groove), at: clip.at + clip.long };
  return { groove: { ...groove, clips: [...groove.clips, copy] }, id: copy.id };
}

export const dropTrack = (groove: Groove, track: number): Groove => ({
  ...groove,
  tracks: groove.tracks.filter((_, i) => i !== track),
  clips: groove.clips.filter((c) => c.track !== track).map((c) => (c.track > track ? { ...c, track: c.track - 1 } : c)),
});

/** What the engine needs to know to play it. */
export function planOf(groove: Groove, sounds: Sounds): Plan {
  return {
    beat: 60 / groove.bpm,
    beats: beatsLong(groove),
    looped: groove.looped,
    levels: Array.from({ length: MOST_TRACKS }, (_, i) => (groove.tracks[i] && !groove.tracks[i].muted ? groove.tracks[i].volume : 0)),
    parts: groove.clips.flatMap(({ path, track, at, long, fit }) => {
      const sound = sounds[path];
      if (!sound) return [];
      const { speed, every } = fitOf(sound, groove.bpm, fit);
      return [{ path, track, at, long, speed, every }];
    }),
  };
}

const number = (x: unknown, low: number, high: number, plain: number) => (typeof x === "number" && Number.isFinite(x) ? between(low, x, high) : plain);
/** The last two parts of a sample's path: its category and its name. */
const tail = (path: string) => path.toLowerCase().split(/[\\/]/).slice(-2).join("/");

/** Reads a saved groove, making sense of what it can. Samples are found again if the Groovebox has moved. */
export function read(data: unknown, made: Sample[] = []): Groove | null {
  const { bpm, looped, tracks, clips } = (data ?? {}) as Partial<Groove>;
  if (!Array.isArray(tracks) || !Array.isArray(clips) || tracks.length === 0) return null;
  const known = new Set(made.map((m) => m.path));
  const kept = tracks.slice(0, MOST_TRACKS).map((t): Track => ({ volume: number(t?.volume, 0, 1.5, 1), muted: t?.muted === true }));
  const tempo = number(bpm, SLOWEST, FASTEST, 120);
  const most = beatsMost(tempo);
  return {
    bpm: tempo,
    looped: looped !== false,
    tracks: kept,
    clips: clips
      .filter((c) => typeof c?.path === "string" && c.track >= 0 && c.track < kept.length && !(c.at >= most))
      .slice(0, MOST_CLIPS)
      .map((c, i) => {
        const path = known.has(c.path) ? c.path : (made.find((m) => tail(m.path) === tail(c.path))?.path ?? c.path);
        const at = number(c.at, 0, most, 0);
        return { id: i + 1, track: Math.floor(c.track), path, at, long: number(c.long, SHORTEST / 4, most - at, BAR), fit: c.fit !== false };
      }),
  };
}

export const write = ({ bpm, looped, tracks, clips }: Groove) => JSON.stringify({ bpm, looped, tracks, clips }, null, 1);
