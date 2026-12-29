// The keys as they are now, for everything in this window. The list of them is in actions.ts.

import { useEffect, useRef, useSyncExternalStore } from "react";
import { actionFor, checkedKeys, keyMap, keyName, PLAIN_KEYS, zoomsMusic, type ActionId, type Place } from "./actions";

let now = { map: keyMap(PLAIN_KEYS), music: zoomsMusic(PLAIN_KEYS) };
const waiting = new Set<() => void>();

/** Starts using these keys, as they are in the settings. */
export function useKeys(kept: unknown) {
  useEffect(() => {
    const keys = checkedKeys(kept);
    now = { map: keyMap(keys), music: zoomsMusic(keys) };
    for (const tell of waiting) tell();
  }, [kept]);
}
const hear = (tell: () => void) => (waiting.add(tell), () => void waiting.delete(tell));

/** The first key that does something, to be shown beside it. */
export const keyOf = (id: ActionId): string | undefined => now.map.of[id][0];
export const useKeyOf = (id: ActionId) => useSyncExternalStore(hear, () => keyOf(id));
export const find = (key: string, places: Place[], letters?: boolean) => actionFor(now.map, key, places, letters);
/** Whether Ctrl and the wheel goes to a waveform it's over. */
export const wheelIsMusic = () => now.music;

// ---- What each area can do ----

type Does = Partial<Record<ActionId, () => void>>;
const areas = new Map<Place, { current: Does }>();
/** Says what an area does for its keys, for as long as it's showing. */
export function useDoes(place: Place, does: Does) {
  const latest = useRef(does);
  latest.current = does;
  useEffect(() => {
    areas.set(place, latest);
    return () => void (areas.get(place) === latest && areas.delete(place));
  }, [place]);
}
export const doneBy = (place: Place) => areas.get(place)?.current ?? {};

// ---- Choosing a new key ----

let catcher: ((key: string) => void) | null = null;
/** While something is given here it gets every key, and nothing else does. */
export const catchKeys = (take: typeof catcher) => void (catcher = take);
// This is set up before any other, so it hears them first.
window.addEventListener(
  "keydown",
  (e) => {
    if (!catcher) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const key = !e.repeat && keyName(e);
    if (key) catcher(key);
  },
  true,
);

/** What the browser inside the app would do by itself, such as load the page again. */
const BROWSERS = /^(F3|F5|F7|(Ctrl|Shift)\+F5|Alt\+(Left|Right)|Ctrl\+(Shift\+)?[GJOPRSU]|Ctrl\+[DFHN])$/;
export const isBrowsers = (key: string) => BROWSERS.test(key);
