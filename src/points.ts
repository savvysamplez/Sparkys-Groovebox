// Where the user has marked a song to come in and go out when Auto mix mixes it.

export type Points = { mixIn: number | null; mixOut: number | null };
export const NO_POINTS: Points = { mixIn: null, mixOut: null };
/** The fewest seconds there can be between them. */
const APART = 5;

/** The points once one of them has been put at `at` seconds. If that leaves no song between them, the other one goes. */
export function marked(points: Points, which: keyof Points, at: number): Points {
  const next = { mixIn: points.mixIn, mixOut: points.mixOut, [which]: Math.max(0, at) };
  if (next.mixIn !== null && next.mixOut !== null && next.mixOut - next.mixIn < APART) next[which === "mixIn" ? "mixOut" : "mixIn"] = null;
  return next;
}
