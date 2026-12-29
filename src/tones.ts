// Which of the sixteen colours each sample has, so it looks the same wherever it's used.

import { tail } from "./groove.ts";
import { SIXTEEN } from "./look.ts";

/** By the sample's category and name, so that moving the Groovebox's folder changes nothing. */
export type Tones = Record<string, number>;

export const toneOf = (tones: Tones, path: string): number | undefined => tones[tail(path)];

/** Gives each new sample the colour that's used least. It's the same object if there's nothing new. */
export function giveTones(tones: Tones, paths: string[]): Tones {
  const fresh = [...new Set(paths.map(tail))].filter((name) => tones[name] === undefined);
  if (fresh.length === 0) return tones;
  const next = { ...tones };
  const used = SIXTEEN.map(() => 0);
  Object.values(next).forEach((tone) => used[tone]++);
  for (const name of fresh) {
    const tone = used.indexOf(Math.min(...used));
    next[name] = tone;
    used[tone]++;
  }
  return next;
}
export const withTone = (tones: Tones, path: string, tone: number): Tones => ({ ...tones, [tail(path)]: tone });
/** It was saved under another name, and keeps its colour. */
export const renamed = (tones: Tones, from: string, to: string): Tones => (toneOf(tones, from) === undefined ? tones : withTone(tones, to, tones[tail(from)]));

/** Reads what was kept, leaving out what makes no sense. */
export function readTones(text: string | null): Tones {
  try {
    const all: unknown = JSON.parse(text ?? "{}");
    return Object.fromEntries(Object.entries(all ?? {}).filter(([, tone]) => Number.isInteger(tone) && tone >= 0 && tone < SIXTEEN.length));
  } catch {
    return {};
  }
}
