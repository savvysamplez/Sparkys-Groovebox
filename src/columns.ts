// The columns of the song list: which there are, how wide, and what each shows for a song.

import type { Column, Song } from "./engine";
import type { Settings } from "./settings.ts";

type Shows = Column | "status";
/** `wide` is its share of the room, where the six that show at first come to 100 with the queue button. */
export const COLUMNS: { column: Shows; name: string; wide: number; on: (s: Settings) => boolean }[] = [
  { column: "title", name: "Title", wide: 30, on: () => true },
  { column: "artist", name: "Artist", wide: 23, on: (s) => s.colArtist },
  { column: "status", name: "Status", wide: 19, on: (s) => s.colStatus },
  { column: "key", name: "Key", wide: 8, on: (s) => s.colKey },
  { column: "bpm", name: "BPM", wide: 10, on: (s) => s.colBpm },
  { column: "seconds", name: "Length", wide: 11, on: (s) => s.colLength },
  { column: "added", name: "Added", wide: 16, on: (s) => s.colAdded },
  { column: "type", name: "Type", wide: 9, on: (s) => s.colType },
  { column: "folder", name: "Folder", wide: 20, on: (s) => s.colFolder },
];
/** The button at the end of each row. */
export const BUTTON = 7;

const MAJOR = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const MINOR = ["Cm", "C♯m", "Dm", "E♭m", "Em", "Fm", "F♯m", "Gm", "G♯m", "Am", "B♭m", "Bm"];
/** Its place on a clock of keys, where the ones next to each other go together. A minor key has the same number as the major one it shares its notes with. */
export const clockOf = (key: number) => ((((key % 12) + (key >= 12 ? 3 : 0)) * 7 + 7) % 12) + 1;
/** `key` is as the engine has it: 0 is C major, up to 11 for B major, and 12 is C minor. */
export const keyText = (key: number | null, as: Settings["keysAs"]) => (key === null ? "–" : as === "numbers" ? `${clockOf(key)}${key >= 12 ? "A" : "B"}` : key >= 12 ? MINOR[key - 12] : MAJOR[key]);

const parts = (song: Song) => song.path.split(/[\\/]/);
export const typeOf = (song: Song) => /\.([^.\\/]+)$/.exec(song.path)?.[1].toUpperCase() ?? "";
export const folderOf = (song: Song) => parts(song).at(-2) ?? "";
export const dateText = (at: number | null) => (at === null ? "–" : new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));

/** What a column is sorted by. Songs with nothing go last. */
export function valueOf(song: Song, column: Column, as: Settings["keysAs"] = "letters"): string | number | null {
  if (column === "key") return song.key === null ? null : as === "numbers" ? clockOf(song.key) + (song.key >= 12 ? 0 : 0.5) : keyText(song.key, as);
  if (column === "type") return typeOf(song) || null;
  if (column === "folder") return folderOf(song) || null;
  return song[column] || null;
}
