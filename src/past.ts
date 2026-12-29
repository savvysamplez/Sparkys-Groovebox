// What came before, for undo, and what was undone, for redo.

export type Past<T> = { all: T[]; ahead: T[]; what: string };
export const noPast = <T,>(): Past<T> => ({ all: [], ahead: [], what: "" });

/** Remembers how it was before a change. Changes with the same `what` are undone together. */
export function remember<T>(past: Past<T>, now: T, what: string, most: number): Past<T> {
  if (what !== "" && what === past.what) return { ...past, ahead: [] };
  return { all: [...past.all, now].slice(-most), ahead: [], what };
}
/** Goes back a step. With `keep`, redo can bring it back. */
export function goBack<T>(past: Past<T>, now: T, keep = true): { past: Past<T>; now: T } | null {
  if (past.all.length === 0) return null;
  return { past: { all: past.all.slice(0, -1), ahead: keep ? [...past.ahead, now] : past.ahead, what: "" }, now: past.all.at(-1)! };
}
export function goOn<T>(past: Past<T>, now: T): { past: Past<T>; now: T } | null {
  if (past.ahead.length === 0) return null;
  return { past: { all: [...past.all, now], ahead: past.ahead.slice(0, -1), what: "" }, now: past.ahead.at(-1)! };
}
