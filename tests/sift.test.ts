import assert from "node:assert/strict";
import { test } from "node:test";
import type { Song } from "../src/engine.ts";
import { EVERYTHING, LENGTHS, passes, readLength, sameSift, sifts, under, type Sift } from "../src/sift.ts";

const song = (id: number, part: Partial<Song> = {}): Song => ({ id, title: "", artist: "", seconds: 200, bpm: 120, checked: true, missing: false, problem: null, nudge: 0, barShift: 0, mixIn: null, mixOut: null, key: null, path: "", added: null, ...part });
const songs = [
  song(1),
  song(2, { seconds: 6.9, bpm: null, checked: false }),
  song(3, { seconds: 10, bpm: 124.6 }),
  song(4, { seconds: null, bpm: null, checked: false }),
  song(5, { bpm: null, problem: "Damaged" }),
  song(6, { seconds: 700, bpm: null }),
  song(7, { missing: true, bpm: null, checked: false }),
];
const show = (part: Partial<Sift>) => songs.filter((s) => passes(s, { ...EVERYTHING, ...part }, new Set([1, 3]))).map((s) => s.id);

test("nothing is left out to start with", () => {
  assert.equal(show({}).length, songs.length);
  assert.equal(sifts(EVERYTHING), false);
  assert.equal(sifts({ ...EVERYTHING, bpm: [null, 90] }), true);
});

test("a saved filter is known again", () => {
  assert.ok(sameSift({ seconds: [null, 30], bpm: [120, 128], only: "all" }, { seconds: [null, 30], bpm: [120, 128], only: "all" }));
  assert.ok(!sameSift({ seconds: [null, 30], bpm: [120, 128], only: "all" }, { seconds: [null, 30], bpm: [120, null], only: "all" }));
  assert.deepEqual([10, 60, 45].map(under), ["under 10 seconds", "under 1 minute", "under 45 seconds"]);
});

test("songs are picked out by length, and never one whose length isn't known", () => {
  assert.deepEqual(show({ seconds: [null, 10] }), [2]);
  assert.deepEqual(show({ seconds: [null, 30] }), [2, 3]);
  assert.deepEqual(show({ seconds: [600, null] }), [6]);
  assert.ok(LENGTHS.slice(1).every(([, seconds]) => !show({ seconds }).includes(4)));
});

test("songs are picked out by the BPM that's shown", () => {
  assert.deepEqual(show({ bpm: [125, 125] }), [3]);
  assert.deepEqual(show({ bpm: [null, 124] }), [1]);
});

test("songs are picked out by how they are", () => {
  assert.deepEqual(show({ only: "broken" }), [2, 5, 7]);
  assert.deepEqual(show({ only: "waiting" }), [2, 4]);
  assert.deepEqual(show({ only: "noBeat" }), [6]);
  assert.deepEqual(show({ only: "unplayed" }), [2, 4, 5, 6, 7]);
});

test("lengths are read as they're written", () => {
  assert.deepEqual(["1:30", "90", " 0:06 ", "12:00"].map(readLength), [90, 90, 6, 720]);
  assert.deepEqual(["", "1:75", "abc", "-4", "1:"].map(readLength), [null, null, null, null, null]);
});
