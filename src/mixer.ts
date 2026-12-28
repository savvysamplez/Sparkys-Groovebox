// The sums behind the DJ decks: where each song has got to between answers from the engine, which
// beats are in view, and what the knobs say.

export type Side = 0 | 1;

/** How a deck is doing. Times are in seconds. */
export type SideNow = { number: number; at: number; cue: number; rate: number; speed: number; playing: boolean; synced: boolean; locked: boolean; peak: number };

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

export const percent = (speed: number) => {
  const change = (speed - 1) * 100;
  return Math.abs(change) < 0.05 ? "0.0%" : `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(1)}%`;
};

/** What a tone knob does, in the same way as the engine. */
export const toneText = (knob: number) => {
  if (knob <= -0.995) return "Off";
  const db = knob > 0 ? knob * 6 : 40 * Math.log10(1 + knob);
  return decibels(db);
};
export const gainText = (knob: number) => decibels(knob * 12);
const decibels = (db: number) => (Math.abs(db) < 0.05 ? "0 dB" : `${db > 0 ? "+" : "−"}${Math.abs(db).toFixed(1)} dB`);

/** How far up a meter goes for a peak from 0 to 1, over the top 36 dB. */
export const meter = (peak: number) => inside(1 + (20 * Math.log10(Math.max(peak, 1e-6))) / 36, 0, 1);

/** Seconds of a record for each degree it's turned, at 33⅓ turns a minute. */
export const TURN = 1.8 / 360;
/** The shortest way round from one direction to another, in degrees. */
export const turned = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;

/** How far it can be zoomed, in pixels for each second that's heard. */
export const ZOOM = { least: 20, most: 400, usual: 90 };
export const zoomed = (zoom: number, by: number) => inside(zoom * by, ZOOM.least, ZOOM.most);
