// What a new sample is called until the user changes it.

/** The longest that a name can be. */
const LONGEST = 60;
const clock = (at: Date) => `${String(at.getHours()).padStart(2, "0")}-${String(at.getMinutes()).padStart(2, "0")}`;

/** After the song it came from and when it was grabbed, or only when, if nobody knows the song. */
export const songName = (song: string | undefined, at: number | undefined) => {
  const time = at === undefined ? "" : clock(new Date(at));
  const title = (song ?? "").trim().slice(0, 40).trim();
  return [title || (time ? "Grab" : ""), time].filter(Boolean).join(" ");
};

/** With its speed on the end, unless that's there already. */
export const withBpm = (name: string, bpm: number | null) => {
  if (bpm === null || /\bBPM$/i.test(name)) return name;
  const end = ` ${Math.round(bpm)} BPM`;
  return name.slice(0, LONGEST - end.length).trim() + end;
};

/** The same name, with a number after it if it's taken. */
export function notTaken(name: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n++) {
    const next = n === 1 ? name : `${name.slice(0, LONGEST - 4).trim()} ${n}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}
