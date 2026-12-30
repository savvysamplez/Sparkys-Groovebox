import assert from "node:assert/strict";
import test from "node:test";
import { dragged, notch, turnedTo } from "../src/turning.ts";
import { startWith } from "../src/using.ts";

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

test("a knob can be turned three ways", () => {
  const knob = { left: 0, top: 0, width: 40, height: 40 };
  const [from, up, right] = [{ x: 20, y: 5 }, { x: 20, y: -75 }, { x: 100, y: 5 }];
  assert.equal(dragged(up, from, knob, { knobDrag: "up", knobTravel: 160 }), 0.5);
  assert.equal(dragged(right, from, knob, { knobDrag: "up", knobTravel: 160 }), 0);
  assert.equal(dragged(right, from, knob, { knobDrag: "side", knobTravel: 80 }), 1);
  // A quarter of the way round is a third of what a knob turns, which way ever it goes past the join.
  const round = { knobDrag: "round" as const, knobTravel: 160 };
  assert.ok(Math.abs(dragged({ x: 40, y: 20 }, { x: 20, y: 0 }, knob, round) - 1 / 3) < 1e-9);
  assert.ok(Math.abs(dragged({ x: 0, y: 19 }, { x: 0, y: 21 }, knob, round)) < 0.05);
  assert.equal(dragged({ x: 40, y: 20 }, { x: 21, y: 20 }, knob, round), 0);
});

test("each click of the wheel can be smaller or bigger, and always does something", () => {
  const by = (wheelSize: number, step: number) => (startWith({ wheelSize }), turnedTo({ value: 0, min: 0, max: 100, step }, 1, false));
  assert.deepEqual([by(0.4, 1), by(1, 1), by(2, 1), by(0.4, 5)], [2, 5, 10, 5]);
  startWith({});
});
