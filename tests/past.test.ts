import assert from "node:assert/strict";
import test from "node:test";
import { goBack, goOn, noPast, remember } from "../src/past.ts";

test("undo goes back, and redo comes forward again", () => {
  let past = remember(remember(noPast<number>(), 1, "", 60), 2, "", 60); // now 3
  const back = goBack(past, 3)!;
  const further = goBack(back.past, back.now)!;
  assert.deepEqual([back.now, further.now, goBack(further.past, further.now)], [2, 1, null]);
  const on = goOn(further.past, further.now)!;
  const last = goOn(on.past, on.now)!;
  assert.deepEqual([on.now, last.now, goOn(last.past, last.now)], [2, 3, null]);
  past = last.past;
  assert.equal(goBack(past, 3)!.now, 2, "and it can be undone again");
});

test("a new change leaves nothing to redo", () => {
  const back = goBack(remember(noPast<number>(), 1, "", 60), 2)!;
  assert.equal(goOn(remember(back.past, back.now, "", 60), 5), null);
});

test("changes of one kind are undone together, and only so many are kept", () => {
  let past = remember(remember(noPast<number>(), 1, "volume", 3), 2, "volume", 3);
  assert.equal(goBack(past, 3)!.now, 1);
  for (let i = 10; i < 20; i++) past = remember(past, i, "", 3);
  assert.deepEqual(past.all, [17, 18, 19]);
});

test("a drag that's let go of isn't kept for redo", () => {
  const { past, now } = goBack(remember(noPast<number>(), 1, "", 60), 2, false)!;
  assert.deepEqual([now, goOn(past, now)], [1, null]);
});
