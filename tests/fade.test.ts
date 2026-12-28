import assert from "node:assert/strict";
import { test } from "node:test";
import { moved } from "../src/fade.ts";

const fade = { start: 100, end: 108 };

test("a fade slides without changing length", () => {
  assert.deepEqual(moved(fade, "all", -30, 10, 200), { start: 70, end: 78 });
  assert.deepEqual(moved(fade, "all", -500, 10, 200), { start: 12, end: 20 }, "not into what's already played");
  assert.deepEqual(moved(fade, "all", 500, 10, 200), { start: 192, end: 200 }, "not past the end of the song");
});

test("each end stretches a fade by itself", () => {
  assert.deepEqual(moved(fade, "start", -20, 10, 200), { start: 80, end: 108 });
  assert.deepEqual(moved(fade, "end", 20, 10, 200), { start: 100, end: 128 });
  assert.deepEqual(moved(fade, "start", 50, 10, 200), { start: 107, end: 108 }, "the ends can't cross");
  assert.deepEqual(moved(fade, "end", -50, 10, 200), { start: 100, end: 101 });
  assert.deepEqual(moved(fade, "end", 500, 10, 300), { start: 100, end: 220 }, "two minutes at most");
});

test("a fade at the end of the song stretches by starting sooner", () => {
  assert.deepEqual(moved({ start: 196, end: 200 }, "end", 10, 10, 200), { start: 186, end: 200 });
  assert.deepEqual(moved({ start: 196, end: 200 }, "end", 60, 170, 200), { start: 172, end: 200 }, "not into what's already played");
});

test("an echo that runs past the end of the song can still be moved", () => {
  const late = { start: 197, end: 203 };
  assert.deepEqual(moved(late, "all", 5, 10, 200), late);
  assert.deepEqual(moved(late, "all", -7, 10, 200), { start: 190, end: 196 });
  assert.deepEqual(moved(late, "end", 9, 10, 200), { start: 188, end: 203 });
});
