// Working out where a fade goes while it's being dragged.

export type Fade = { start: number; end: number };
export type Part = "start" | "end" | "all";

/** The least notice the engine needs before a mix, in seconds. */
export const NOTICE = 2;
const SHORTEST = 1;
const LONGEST = 120;

const between = (low: number, x: number, high: number) => Math.max(low, Math.min(high, x));

/** Moves one end of a fade, or all of it, by some seconds. `position` has already played. */
export function moved({ start, end }: Fade, part: Part, by: number, position: number, seconds: number): Fade {
  const soonest = position + NOTICE;
  if (part === "start") return { start: Math.min(end - SHORTEST, between(Math.max(soonest, end - LONGEST), start + by, end - SHORTEST)), end };
  if (part === "end") {
    // A fade can't outlast the song, so past there it gets longer by starting sooner.
    const last = Math.max(end, seconds);
    const over = Math.max(0, end + by - last);
    const from = Math.max(Math.min(start, Math.max(soonest, last - LONGEST)), start - over);
    return { start: from, end: between(start + SHORTEST, end + by, Math.min(last, Math.max(end, from + LONGEST))) };
  }
  const to = between(soonest, start + by, Math.max(start, seconds - (end - start)));
  return { start: to, end: to + end - start };
}
