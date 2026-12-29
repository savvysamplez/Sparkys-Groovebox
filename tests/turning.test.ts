import assert from "node:assert/strict";
import test from "node:test";
import { notch, turnedTo } from "../src/turning.ts";

test("a notch of the wheel is 5 in 100, or a step when there are only a few", () => {
  assert.equal(turnedTo({ value: 80, min: 0, max: 100, step: 1 }, 1, false), 85);
  assert.equal(turnedTo({ value: 80, min: 0, max: 100, step: 1 }, -1, true), 79);
  assert.equal(turnedTo({ value: 0, min: -12, max: 12, step: 1 }, 1, false), 1);
  assert.equal(turnedTo({ value: 1, min: 0, max: 1.5, step: 0.05 }, -1, false), 0.95);
  assert.equal(turnedTo({ value: 0, min: -1, max: 1, step: 0.01 }, 1, false), 0.1);
  assert.equal(notch(5000, true), 0.005);
});

test("it stops at the ends", () => {
  assert.equal(turnedTo({ value: 98, min: 0, max: 100, step: 1 }, 1, false), 100);
  assert.equal(turnedTo({ value: -12, min: -12, max: 12, step: 1 }, -1, false), -12);
});

test("a slider can have a smaller notch of its own, like the DJ tempo", () => {
  for (const range of [6, 8, 16, 50]) {
    const tempo = { value: 0, min: -range, max: range, step: range / 200 };
    const to = turnedTo(tempo, 1, false, 0.1);
    assert.ok(to > 0 && to <= 0.25, `${range}: ${to}`);
    assert.ok(turnedTo(tempo, 1, true, undefined) > 0);
  }
});
