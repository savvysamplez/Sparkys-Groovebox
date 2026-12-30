// Working out which part of a waveform shows when it's zoomed in.

/** Part of a sound, in seconds. */
export type Span = { from: number; to: number };

/** Keeps a view inside the sound. `null` is all of it. */
export function fit({ from, to }: Span, total: number): Span | null {
  const long = to - from;
  if (!(long < total * 0.999)) return null;
  const start = Math.max(0, Math.min(total - long, from));
  return { from: start, to: start + long };
}

/** Zooms in if `by` is over 1, and out if it's under. What's at `at` stays where it is. */
export function closer(view: Span, total: number, by: number, at: number, shortest: number): Span | null {
  const long = view.to - view.from;
  const next = Math.max(Math.min(shortest, total), long / by);
  const from = at - ((at - view.from) / long) * next;
  return fit({ from, to: from + next }, total);
}

export const slide = (view: Span, total: number, by: number) => fit({ from: view.from + by, to: view.to + by }, total);

/** Keeps the music in the middle, but not if the user is looking somewhere else. */
export function glide(view: Span, total: number, before: number, now: number): Span | null {
  if (before < view.from || before > view.to) return view;
  const half = (view.to - view.from) / 2;
  return fit({ from: now - half, to: now + half }, total);
}

/** Turns to the next page when the music gets to the edge, but not if the user is looking somewhere else. */
export function follow(view: Span, total: number, before: number, now: number): Span | null {
  const inside = (t: number) => t >= view.from && t <= view.to;
  if (!inside(before) || inside(now)) return view;
  const long = view.to - view.from;
  return fit({ from: now - long * 0.05, to: now + long * 0.95 }, total);
}
