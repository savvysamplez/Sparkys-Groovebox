// Keeps the samples' colours, the same in every window.

import { useEffect, useSyncExternalStore, type CSSProperties } from "react";
import { giveTones, readTones, renamed, toneOf, withTone, type Tones } from "./tones";

const NOTE = "sampleColours";
let now = readTones(localStorage.getItem(NOTE));
const waiting = new Set<() => void>();
const listen = (again: () => void) => (waiting.add(again), () => void waiting.delete(again));
window.addEventListener("storage", (e) => {
  if (e.key !== NOTE) return;
  now = readTones(e.newValue);
  waiting.forEach((again) => again());
});

function change(work: (tones: Tones) => Tones) {
  const before = readTones(localStorage.getItem(NOTE)); // another window may just have changed it
  const next = work(before);
  if (next === before) return;
  now = next;
  localStorage.setItem(NOTE, JSON.stringify(next));
  waiting.forEach((again) => again());
}

export const paint = (path: string, tone: number) => change((tones) => withTone(tones, path, tone));
export const keepColour = (from: string, to: string) => change((tones) => renamed(tones, from, to));
export const colourNow = (path: string) => toneOf(now, path);

/** Gives back the style with a sample's colour in it, as `--mine`. Those without one get one. */
export function useColours(paths: string[]) {
  const tones = useSyncExternalStore(listen, () => now);
  const all = paths.join("\n");
  useEffect(() => {
    if (all) change((tones) => giveTones(tones, all.split("\n")));
  }, [all]);
  return (path: string) => {
    const tone = toneOf(tones, path);
    return { "--mine": tone === undefined ? "var(--main)" : `var(--pad${tone})` } as CSSProperties;
  };
}
