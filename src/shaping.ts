// How the equaliser's sliders move each other, and the settings to choose from.

import type { Sound } from "./engine.ts";

/** How many of the eighteen sliders come along when one is moved. */
export type Reach = "one" | "near" | "wide";
/** A setting the user has saved. `many` says whether it's for the eighteen bands or the five. */
export type Preset = { name: string; many: boolean; gains: number[] };

export const LOUDEST = 12;
/** How many sliders away it takes for the pull to fall to about a third. */
const WIDTHS: Record<Reach, number> = { one: 0, near: 1.5, wide: 3.5 };

/** Moves one slider, and the ones around it by less and less. `gains` are from before it was picked
 *  up, so bringing it back puts the others back too. */
export function pull(gains: number[], band: number, to: number, reach: Reach): number[] {
  const by = to - gains[band];
  return gains.map((gain, i) => {
    if (i === band) return to;
    const share = WIDTHS[reach] ? Math.exp(-(((i - band) / WIDTHS[reach]) ** 2)) : 0;
    return Math.max(-LOUDEST, Math.min(LOUDEST, gain + Math.round(by * share)));
  });
}

/** For eighteen bands, from 55 Hz up to 20 kHz. */
export const STANDARD: { name: string; gains: number[] }[] = [
  { name: "Bass boost", gains: [6, 6, 5, 4, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: "Treble boost", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 6, 6] },
  { name: "Clear voices", gains: [-4, -4, -3, -2, -1, 0, 1, 2, 3, 4, 4, 4, 3, 2, 1, 0, 0, 0] },
  { name: "Warm", gains: [2, 3, 3, 3, 2, 2, 1, 0, 0, -1, -1, -2, -2, -3, -3, -3, -4, -4] },
  { name: "Dance", gains: [6, 5, 4, 2, 0, -1, -2, -2, -1, 0, 1, 2, 3, 4, 4, 4, 4, 3] },
  { name: "Rock", gains: [4, 4, 3, 2, 0, -1, -2, -2, -1, 1, 3, 4, 4, 4, 3, 3, 3, 2] },
  { name: "Acoustic", gains: [2, 2, 3, 3, 2, 1, 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 2, 2] },
  { name: "Quiet listening", gains: [6, 5, 4, 2, 1, 0, -1, -1, -1, 0, 0, 1, 2, 3, 4, 5, 5, 5] },
  { name: "Small speakers", gains: [-6, -4, 0, 3, 4, 3, 1, 0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 2] },
];
/** Where the five bands are among the eighteen, near enough. */
const FIVE = [0, 4, 8, 12, 16];

/** A standard setting, for whichever set of bands is in use. */
export const standard = (gains: number[], many: boolean): Omit<Preset, "name"> => ({ many, gains: many ? gains : FIVE.map((i) => gains[i]) });
export const presetOf = (name: string, { many, bands, eq }: Sound): Preset => ({ name, many, gains: many ? bands : eq });
export const use = (sound: Sound, { many, gains }: Omit<Preset, "name">): Sound => ({ ...sound, many, [many ? "bands" : "eq"]: gains });
export const isUsing = (sound: Sound, { many, gains }: Omit<Preset, "name">) => sound.many === many && (many ? sound.bands : sound.eq).every((g, i) => g === gains[i]);
