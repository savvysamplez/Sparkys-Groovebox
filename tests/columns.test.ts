import assert from "node:assert/strict";
import test from "node:test";
import { clockOf, COLUMNS, BUTTON, folderOf, keyText, typeOf, valueOf } from "../src/columns.ts";
import type { Song } from "../src/engine.ts";
import { isDue } from "../src/frames.ts";
import { PLAIN_SETTINGS } from "../src/settings.ts";

const song = (path: string, more: Partial<Song> = {}) => ({ id: 1, title: "A", artist: "", seconds: 0, bpm: null, key: null, added: null, path, ...more }) as Song;

test("the columns that show at first are the ones there always were", () => {
  const plain = COLUMNS.filter((c) => c.on(PLAIN_SETTINGS));
  assert.deepEqual(plain.map((c) => c.name), ["Title", "Artist", "Status", "BPM", "Length"]);
  assert.equal(plain.reduce((sum, c) => sum + c.wide, BUTTON), 100);
});

test("keys can be letters or numbers on the clock", () => {
  // C major and A minor share their notes, and so a number.
  const keys = { "0": ["C", "8B"], "21": ["Am", "8A"], "7": ["G", "9B"], "16": ["Em", "9A"], "5": ["F", "7B"], "12": ["Cm", "5A"], "11": ["B", "1B"], "20": ["G♯m", "1A"], "18": ["F♯m", "11A"] };
  for (const [key, texts] of Object.entries(keys)) assert.deepEqual([keyText(+key, "letters"), keyText(+key, "numbers")], texts);
  assert.equal(new Set(Array.from({ length: 24 }, (_, key) => keyText(key, "numbers"))).size, 24);
  assert.equal(keyText(null, "letters"), "–");
  assert.equal(clockOf(4), 12);
});

test("a song's type and folder come from where it is", () => {
  const one = song("C:\\Music\\90s.rave\\Out of Space.FLAC");
  assert.deepEqual([typeOf(one), folderOf(one)], ["FLAC", "90s.rave"]);
  assert.deepEqual([typeOf(song("C:\\90s.rave\\none")), folderOf(song("none"))], ["", ""]);
});

test("a column with nothing in it sorts last", () => {
  const none = song("none");
  for (const column of ["artist", "bpm", "seconds", "key", "added", "type", "folder"] as const) assert.equal(valueOf(none, column), null, column);
  assert.equal(valueOf(song("x", { key: 0 }), "key", "letters"), "C");
  assert.ok((valueOf(song("x", { key: 0 }), "key", "numbers") as number) > (valueOf(song("x", { key: 21 }), "key", "numbers") as number));
});

test("fewer pictures a second still come evenly on a 60 Hz screen", () => {
  const drawn = (most: number) => {
    let [last, count] = [-Infinity, 0];
    for (let i = 0; i < 60; i++) if (isDue((i * 1000) / 60, last, most)) [last, count] = [(i * 1000) / 60, count + 1];
    return count;
  };
  assert.deepEqual([drawn(0), drawn(60), drawn(30), drawn(15)], [60, 60, 30, 15]);
});
