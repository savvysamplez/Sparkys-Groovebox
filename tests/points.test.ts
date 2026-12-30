import assert from "node:assert/strict";
import { test } from "node:test";
import { marked, NO_POINTS } from "../src/points.ts";

test("a song keeps where it comes in and where it goes out", () => {
  const first = marked(NO_POINTS, "mixIn", 12);
  assert.deepEqual(first, { mixIn: 12, mixOut: null });
  assert.deepEqual(marked(first, "mixOut", 180), { mixIn: 12, mixOut: 180 });
  assert.deepEqual(marked({ mixIn: 12, mixOut: 180 }, "mixIn", 20), { mixIn: 20, mixOut: 180 });
  assert.equal(marked(NO_POINTS, "mixIn", -2).mixIn, 0);
});

test("a point that leaves nothing to play takes the other's place", () => {
  assert.deepEqual(marked({ mixIn: 60, mixOut: null }, "mixOut", 30), { mixIn: null, mixOut: 30 });
  assert.deepEqual(marked({ mixIn: null, mixOut: 30 }, "mixIn", 28), { mixIn: 28, mixOut: null });
  // The rest of the song isn't carried along with them.
  assert.deepEqual(Object.keys(marked({ mixIn: 1, mixOut: 90, title: "x" } as never, "mixIn", 2)).sort(), ["mixIn", "mixOut"]);
});
