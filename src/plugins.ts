// Sorting the plugins on this PC, so the right one is easy to find.

import type { FoundEffect } from "./engine";

/** What plugins call themselves, in their own words, under names that make sense together. */
const TYPES: Record<string, string[]> = {
  "Dynamics": ["dynamics", "compressor", "expander", "gate", "limiter", "transient-shaper", "de-esser"],
  "EQ": ["eq", "equalizer"],
  "Filter": ["filter"],
  "Delay, reverb and space": ["delay", "reverb", "spatial", "surround"],
  "Distortion": ["distortion"],
  "Modulation": ["modulation", "chorus", "flanger", "phaser", "tremolo"],
  "Pitch": ["pitch shift", "pitch-shifter", "pitch-correction"],
  "Mastering": ["mastering", "restoration"],
  "Synths": ["synth", "synthesizer"],
  "Samplers": ["sampler"],
  "Drums": ["drum"],
  "Pianos": ["piano"],
  "Tools": ["tools", "utility", "analyzer"],
};
const OTHER = "Other";

/** The first thing it says it is that means something here. */
export function typeOf({ kinds }: Pick<FoundEffect, "kinds">): string {
  for (const kind of kinds) {
    const type = Object.keys(TYPES).find((type) => TYPES[type].includes(kind.toLowerCase()));
    if (type) return type;
  }
  return kinds.some((kind) => kind.toLowerCase() === "instrument") ? "Synths" : OTHER;
}
export const makerOf = ({ vendor }: Pick<FoundEffect, "vendor">) => vendor || OTHER;

/** `flipped` is from the bottom to the top. */
export type Order = { by: "type" | "maker" | "newest"; flipped: boolean };
export type Wanted = { search: string; type: string; maker: string };

const day = (time: number) => (time ? new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "Earlier");
const alphabetical = (a: string, b: string) => Number(a === OTHER) - Number(b === OTHER) || a.localeCompare(b, "en", { sensitivity: "base", numeric: true });

/** The ones that match, under headings. An empty type or maker is for all of them. */
export function sortOut(found: FoundEffect[], { search, type, maker }: Wanted, { by, flipped }: Order): { heading: string; plugins: FoundEffect[] }[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = found
    .filter((f) => (!type || typeOf(f) === type) && (!maker || makerOf(f) === maker))
    .filter((f) => words.every((word) => `${f.name} ${f.vendor} ${typeOf(f)}`.toLowerCase().includes(word)))
    .sort((a, b) => alphabetical(a.name, b.name));
  const headingOf = { type: typeOf, maker: makerOf, newest: (f: FoundEffect) => day(f.added) }[by];
  if (by === "newest") matching.sort((a, b) => new Date(b.added).setHours(0, 0, 0, 0) - new Date(a.added).setHours(0, 0, 0, 0));
  const headings = [...new Set(matching.map(headingOf))];
  if (by !== "newest") headings.sort(alphabetical);
  if (flipped) [headings, matching].forEach((all) => all.reverse());
  return headings.map((heading) => ({ heading, plugins: matching.filter((f) => headingOf(f) === heading) }));
}

/** What there is to choose from, and how many of each. */
export function countOf(found: FoundEffect[], nameOf: (f: FoundEffect) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const f of found) counts.set(nameOf(f), (counts.get(nameOf(f)) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => alphabetical(a, b));
}
