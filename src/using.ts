// The settings as they are now, for everything in this window. The list of them is in settings.ts.

import { useEffect, useSyncExternalStore } from "react";
import { PLAIN_SETTINGS, settingsFrom, type Settings } from "./settings.ts";

let now = PLAIN_SETTINGS;
const waiting = new Set<() => void>();
const hear = (tell: () => void) => (waiting.add(tell), () => void waiting.delete(tell));

/** Starts using these, as they are in what's kept. */
export function startWith(kept: unknown) {
  now = settingsFrom(kept);
  for (const tell of waiting) tell();
  return now;
}
export const useKept = (kept: unknown) => useEffect(() => void startWith(kept), [kept]);
/** All of them, which draws this again when one changes. */
export const useSettings = () => useSyncExternalStore(hear, () => now);
/** All of them at this moment, for things that are drawn or done outside React. */
export const settingsNow = (): Settings => now;
