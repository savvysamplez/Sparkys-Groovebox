import assert from "node:assert/strict";
import { test } from "node:test";
import { extras, kindOf, stillHere, swaps, type Copy } from "../src/copies.ts";
import type { Song } from "../src/engine.ts";

const copy = (id: number, path = `${id}.mp3`, size = 5_000_000): Copy => ({ id, path, size });
const groups = [[copy(3), copy(1), copy(2)], [copy(8), copy(9)]];

test("the best of each is kept to start with", () => {
  assert.deepEqual(extras(groups), [1, 2, 9]);
  assert.deepEqual(swaps(groups, new Set(extras(groups))), [{ keep: 3, remove: [1, 2] }, { keep: 8, remove: [9] }]);
});

test("another can be kept, or more than one", () => {
  assert.deepEqual(swaps(groups, new Set([3, 2])), [{ keep: 1, remove: [3, 2] }]);
  assert.deepEqual(swaps(groups, new Set([2])), [{ keep: 3, remove: [2] }]);
  assert.deepEqual(swaps(groups, new Set()), []);
});

test("one always stays", () => {
  assert.deepEqual(swaps(groups, new Set([1, 2, 3, 8, 9])), [{ keep: 3, remove: [1, 2] }, { keep: 8, remove: [9] }]);
});

test("songs that have gone aren't copies any more", () => {
  const songs = new Map([1, 3, 8].map((id) => [id, {} as Song]));
  assert.deepEqual(stillHere(groups, songs), [[copy(3), copy(1)]]);
});

test("files are described by kind and size", () => {
  assert.deepEqual(kindOf(copy(1, "C:\\Music\\a.b.flac", 33_554_432)), "FLAC, 32 MB");
  assert.deepEqual(kindOf(copy(1, "a.mp3", 8_800_000)), "MP3, 8.4 MB");
  assert.deepEqual(kindOf(copy(1, "a.mp3", 10)), "MP3, 0.1 MB");
});
