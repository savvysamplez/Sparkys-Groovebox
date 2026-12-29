import type { Song } from "./engine";

/** One of the copies of a song. */
export type Copy = { id: number; path: string; size: number };
/** What a song that's in the library more than once is kept as, and the copies that go. */
export type Swap = { keep: number; remove: number[] };

/** The copies that would go, if the best one of each song is kept. The best comes first in each group. */
export const extras = (groups: Copy[][]) => groups.flatMap((group) => group.slice(1).map((copy) => copy.id));

/** Leaves out songs that have gone, and any that don't have a copy any more. */
export const stillHere = (groups: Copy[][], songs: Map<number, Song>) => groups.map((group) => group.filter((copy) => songs.has(copy.id))).filter((group) => group.length > 1);

/** What to keep if these go. One of each song always stays, even if they were all picked. */
export function swaps(groups: Copy[][], going: Set<number>): Swap[] {
  return groups.flatMap((group) => {
    const keep = (group.find((copy) => !going.has(copy.id)) ?? group[0]).id;
    const remove = group.map((copy) => copy.id).filter((id) => id !== keep && going.has(id));
    return remove.length > 0 ? [{ keep, remove }] : [];
  });
}

/** What kind of file it is and how big, such as "MP3, 8.4 MB". */
export function kindOf({ path, size }: Copy) {
  const kind = path.slice(path.lastIndexOf(".") + 1).toUpperCase();
  const big = size / 1048576;
  return `${kind}, ${big < 10 ? Math.max(big, 0.1).toFixed(1) : Math.round(big).toLocaleString("en-GB")} MB`;
}
