// The sums behind the DJ decks: where each song has got to between answers from the engine, which
// beats are in view, and what the knobs say.

import type { Settings } from "./settings.ts";

export type Side = 0 | 1;

/** How a deck is doing. Times are in seconds. */
export type SideNow = { number: number; at: number; cue: number; rate: number; speed: number; playing: boolean; synced: boolean; locked: boolean; peak: number; /** The ends of its loop. With only the first there's no loop yet. */ from: number | null; to: number | null };

/** `eq` is low, middle and high. Knobs go from -1 to 1, with 0 in the middle. */
export type Strip = { gain: number; eq: [number, number, number]; kill: [boolean, boolean, boolean]; fader: number };
/** `cross` is 0 with only the first deck heard, and 1 with only the second. */
export type Mixer = { strips: [Strip, Strip]; cross: number; sharp: boolean };

const flat = (): Strip => ({ gain: 0, eq: [0, 0, 0], kill: [false, false, false], fader: 1 });
/** A mixer with everything in the middle. A song that's playing already is on the first deck, so it's across there. */
export const freshMixer = (playing: boolean, sharp = false): Mixer => ({ strips: [flat(), flat()], cross: playing ? 0 : 0.5, sharp });

export const withStrip = (mixer: Mixer, side: Side, change: Partial<Strip>): Mixer => ({
  ...mixer,
  strips: mixer.strips.map((strip, i) => (i === side ? { ...strip, ...change } : strip)) as Mixer["strips"],
});

/** What the engine is told: the mixer as it's set on the screen, after what the user has chosen about how it works. */
export function sent({ strips, cross, sharp }: Mixer, { crossOn, crossFlip, faders, cuts }: Pick<Settings, "crossOn" | "crossFlip" | "faders" | "cuts">): Mixer {
  // The engine squares a volume slider, which is what makes it sound smooth.
  const bend = { smooth: 1, even: 0.5, late: 2 }[faders];
  const strip = (one: Strip): Strip => ({ ...one, fader: one.fader ** bend, eq: one.eq.map((knob) => (knob < 0 && cuts === "down" ? knob * LEAST : knob)) as Strip["eq"] });
  // In the middle, a sharp crossfader lets all of both through.
  return { strips: [strip(strips[0]), strip(strips[1])], ...(crossOn ? { cross: crossFlip ? 1 - cross : cross, sharp } : { cross: 0.5, sharp: true }) };
}
/** How far down a knob really goes when it only turns things down, which leaves about a twentieth. */
const LEAST = 0.78;

/** How much of each deck is heard, once it's past the sliders. It's as the engine does it, from what it was sent. */
export function heard({ strips, cross, sharp }: Mixer): [number, number] {
  const through = (away: number) => (sharp ? Math.min(1, (1 - away) / 0.06) : Math.max(0, Math.cos((away * Math.PI) / 2)));
  return [through(cross) * strips[0].fader ** 2, through(1 - cross) * strips[1].fader ** 2];
}

const inside = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Where a song was at a moment, and how fast it was going. Moments are in seconds too. */
export type Clock = { at: number; when: number; rate: number };
export const placeAt = ({ at, when, rate }: Clock, now: number) => at + (now - when) * rate;

/** Takes in where the engine says it is. Small differences are smoothed out, so the wave doesn't shake. */
export function correct(old: Clock | null, at: number, rate: number, now: number): Clock {
  if (!old || rate === 0 || old.rate === 0) return { at, when: now, rate };
  const guess = placeAt(old, now);
  const off = at - guess;
  return { at: Math.abs(off) > 0.08 ? at : guess + off * 0.12, when: now, rate };
}

/** The first of these times, in order, that isn't before `t`. */
export function firstFrom(times: number[], t: number) {
  let [low, high] = [0, times.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] < t) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The widest the tempo slider can go, in percent each way. */
export const RANGES = [4, 8, 16, 50];

/** How many beats a loop can be. */
export const LOOPS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];
export const loopText = (beats: number) => ({ 0.25: "¼", 0.5: "½" })[beats] ?? String(beats);
/** The next size up or down, which stays as it is at either end. */
export const loopSize = (beats: number, way: 1 | -1, [least, most]: readonly [number, number] = [LOOPS[0], LOOPS.at(-1)!]) => LOOPS[inside(LOOPS.indexOf(beats) + way, LOOPS.indexOf(least), LOOPS.indexOf(most))];

/** The time that's left on a deck, to a tenth of a second. */
export const leftText = (seconds: number, withTenths = true) => {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6));
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}${withTenths ? `.${tenths % 10}` : ""}`;
};

export const percent = (speed: number) => {
  const change = (speed - 1) * 100;
  return Math.abs(change) < 0.05 ? "0.0%" : `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(1)}%`;
};

/** What a tone knob does, in the same way as the engine. */
export const toneText = (knob: number, boost = 6, cuts: Settings["cuts"] = "cut") => {
  if (knob <= -0.995 && cuts === "cut") return "Off";
  const db = knob > 0 ? knob * boost : 40 * Math.log10(1 + knob * (cuts === "cut" ? 1 : LEAST));
  return decibels(db);
};
export const gainText = (knob: number) => decibels(knob * 12);
const decibels = (db: number) => (Math.abs(db) < 0.05 ? "0 dB" : `${db > 0 ? "+" : "−"}${Math.abs(db).toFixed(1)} dB`);

/** How far up a meter goes for a peak from 0 to 1, over the top 36 dB. */
export const meter = (peak: number) => inside(1 + (20 * Math.log10(Math.max(peak, 1e-6))) / 36, 0, 1);

/** Seconds of a record for each degree it's turned, at this many turns a minute. */
export const turnOf = (turns: number) => 60 / turns / 360;

/** Where a tempo slider goes, in percent. One that catches stops at zero on its way in, but not on its way out. */
export const caught = (to: number, from: number, range: number, catches: boolean) => (catches && Math.abs(to) < range * 0.015 && Math.abs(from) > Math.abs(to) ? 0 : to);
/** The shortest way round from one direction to another, in degrees. */
export const turned = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;

/** How far it can be zoomed, in pixels for each second that's heard. */
export const ZOOM = { least: 20, most: 400, usual: 90 };
export const zoomed = (zoom: number, by: number) => inside(zoom * by, ZOOM.least, ZOOM.most);
