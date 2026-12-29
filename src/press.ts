// Pressing pads, and letting them go. Some stop when they're let go, so one must never be missed.

import { BANK } from "./chops.ts";

/** The letters that play the pads: the row from Q is bank A, and the row from A is bank B. */
export const LETTERS = "QWERTYUIASDFGHJK";

/** The pad a key plays, counting from 1. Keys go by where they are, so Caps Lock makes no difference. */
export function padOfKey(code: string, bank: number, letters: boolean) {
  if (/^(Digit|Numpad)[1-8]$/.test(code)) return bank * BANK + Number(code.at(-1));
  const letter = letters && /^Key[A-Z]$/.test(code) ? LETTERS.indexOf(code[3]) : -1;
  return letter < 0 ? null : letter + 1;
}

export type Presser = {
  /** Gives back the number of the press if the pad stops when it's let go. */
  press: (pad: number) => Promise<number | null>;
  /** Lets go of that press, and leaves any later one alone. */
  release: (pad: number, press: number) => Promise<unknown>;
};

export function makeHands({ press, release }: Presser) {
  /** What's held down: each key, finger or mouse, and the pad it's on. */
  const held = new Map<string, { pad: number; pressed: Promise<number | null> }>();
  const up = (by: string) => {
    const one = held.get(by);
    if (!one) return;
    held.delete(by);
    // If something else is holding the same pad, it goes on, and that lets go of both.
    const other = [...held.values()].find((h) => h.pad === one.pad);
    if (other) {
      other.pressed = Promise.all([one.pressed, other.pressed]).then(([a, b]) => (a === null ? b : Math.max(a, b ?? 0)));
      return;
    }
    // The press has to get there first.
    void one.pressed.then((number) => number !== null && release(one.pad, number)).catch(() => {});
  };
  return {
    /** Pads count from 1. */
    down(by: string, pad: number) {
      up(by);
      held.set(by, { pad, pressed: press(pad).catch(() => null) });
    },
    up,
    allUp: () => [...held.keys()].forEach(up),
  };
}
