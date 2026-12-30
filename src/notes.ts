// Playing notes with the computer's keys: which key is which note, and keeping hold of those that are down.

import { itemsOf, placesOf } from "./inserts.ts";
import type { Track } from "./groove.ts";

/** Two pianos, one over the other, going up from C. The Z row and the Q row are the white keys, with the black ones
 * in the row above each, where they'd be on a piano. The upper one starts an octave higher. */
const ROWS: [number, string[]][] = [
  [0, ["KeyZ", "KeyS", "KeyX", "KeyD", "KeyC", "KeyV", "KeyG", "KeyB", "KeyH", "KeyN", "KeyJ", "KeyM", "Comma", "KeyL", "Period", "Semicolon", "Slash"]],
  // The next black key after 0 would be on the +, which goes up an octave.
  [12, ["KeyQ", "Digit2", "KeyW", "Digit3", "KeyE", "KeyR", "Digit5", "KeyT", "Digit6", "KeyY", "Digit7", "KeyU", "KeyI", "Digit9", "KeyO", "Digit0", "KeyP", "BracketLeft", "", "BracketRight"]],
];
const STEP = new Map(ROWS.flatMap(([from, codes]) => codes.flatMap((code, i) => (code ? [[code, from + i] as const] : []))));
/** The rest of those rows, where a piano has no black key. They do nothing, so a finger that slips doesn't set off a shortcut. */
const GAPS = new Set(["KeyA", "KeyF", "KeyK", "Quote", "Digit1", "Digit4", "Digit8", "Backquote", "Backslash", "IntlBackslash"]);
const OCTAVES: Record<string, 1 | -1> = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1 };

/** How far it is from the lowest note to the highest. */
const REACH = Math.max(...STEP.values());
export const LOWEST = 0;
export const HIGHEST = 96;
export const OCTAVE = 12;
export const shifted = (low: number, by: number) => Math.max(LOWEST, Math.min(HIGHEST, low + by * OCTAVE));

/** What a key does: a note, up or down an octave, or nothing, or `null` if it isn't one of these. Keys go by where they
 * are, so Caps Lock makes no difference. */
export function keyDoes(code: string, low: number): { note: number } | { octave: 1 | -1 } | "nothing" | null {
  if (code in OCTAVES) return { octave: OCTAVES[code] };
  const step = STEP.get(code);
  return step !== undefined ? { note: low + step } : GAPS.has(code) ? "nothing" : null;
}

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
/** Such as "C3", which is the middle C, as Ableton, Bitwig and Cubase have it. */
export const noteName = (note: number) => `${NAMES[note % 12]}${Math.floor(note / 12) - 2}`;
export const rangeName = (low: number) => `${noteName(low)} to ${noteName(low + REACH)}`;

/** Where the synths are that play on a track, as the engine knows them. */
export const synthPlaces = (track: Pick<Track, "id" | "effects"> | undefined): number[] =>
  track && itemsOf(track).length > 0 ? placesOf(track).flatMap((p) => (p.effects[0]?.synth && p.effects[0].on ? [p.id] : [])) : [];

/** Keeps track of the keys that are down. A note that two keys hold goes on until both are up, and each note's messages
 * are sent one after another, so one can't be let go of before it was pressed. */
export function makeFingers(send: (note: number, loud: number) => Promise<unknown>) {
  const held = new Map<string, number>();
  const last = new Map<number, Promise<unknown>>();
  const tell = (note: number, loud: number) => {
    const before = last.get(note);
    const now = (before ? before.then(() => send(note, loud)) : send(note, loud)).catch(() => {});
    last.set(note, now);
    void now.then(() => last.get(note) === now && last.delete(note));
  };
  const up = (code: string) => {
    const note = held.get(code);
    if (note === undefined) return;
    held.delete(code);
    if (![...held.values()].includes(note)) tell(note, 0);
  };
  return {
    down(code: string, note: number, loud: number) {
      up(code);
      held.set(code, note);
      tell(note, loud);
    },
    up,
    allUp: () => [...held.keys()].forEach(up),
  };
}
