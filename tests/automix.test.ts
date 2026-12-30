import assert from "node:assert/strict";
import { test } from "node:test";
import { across, mixerFor, workings } from "../src/automix.ts";
import type { Mix, Now, OnDeck } from "../src/engine.ts";

const song = (id: number, seconds: number): OnDeck => ({ id, title: `Song ${id}`, artist: "", bpm: 120, seconds, outline: [], loading: false });
// The second comes in at 2 seconds of its own, 4% faster for 8 seconds, and is itself again 8 seconds later.
const mix: Mix = { kind: "beatMatch", bpmA: 125, bpmB: 120, change: 4, mixStart: 100, mixEnd: 108, settled: 116, total: 298, bStart: 2 };
const now = (part: Partial<Mix> = {}): Now => ({ number: 1, playing: true, current: song(1, 110), next: song(2, 200), mix: { ...mix, ...part }, byHand: false, busy: false, queue: [], played: [], hands: null });
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} should be near ${b}`);

test("before the mix, only the first song plays and the other waits where it'll come in", () => {
  const [first, second] = workings(now(), 50);
  assert.deepEqual([first.at, first.level, first.playing, first.low], [50, 1, true, 0]);
  assert.deepEqual([second.at, second.level, second.playing, second.low], [2, 0, false, -1]);
  near(second.speed, 1.04);
});

test("the bass changes hands half way, and the second song goes back to its own speed", () => {
  const early = workings(now(), 102);
  assert.deepEqual([early[0].low, early[1].low, early[1].playing], [0, -1, true]);
  const late = workings(now(), 105);
  assert.deepEqual([late[0].low, late[1].low], [-1, 0]);
  near(late[0].level ** 2 + late[1].level ** 2, 1);
  const after = workings(now(), 120);
  assert.deepEqual([after[0].playing, after[0].level < 0.01, after[1].speed, after[1].at], [false, true, 1, 22]);
});

test("the second song never goes backwards or jumps", () => {
  let last = workings(now(), 95)[1].at;
  for (let t = 95; t < 130; t += 0.1) {
    const { at } = workings(now(), t)[1];
    assert.ok(at >= last - 1e-9 && at - last < 0.2, `${last} to ${at} at ${t}`);
    last = at;
  }
});

test("an echo stops the first song at once, and the second drops in after it", () => {
  const echo = now({ kind: "echoOut", mixStart: 100, settled: 101, mixEnd: 104, total: 299, bStart: 0 });
  const between = workings(echo, 100.5);
  assert.deepEqual([between[0].playing, between[1].playing, between[1].at], [false, false, 0]);
  const after = workings(echo, 102);
  assert.deepEqual([after[1].playing, after[1].at, after[1].speed], [true, 3, 1]);
  assert.equal(across(echo, 101), 1);
});

test("the crossfader goes from whichever deck is playing to the other", () => {
  assert.equal(mixerFor(now(), 50, 0).cross, 0);
  assert.equal(mixerFor(now(), 104, 0).cross, 0.5);
  assert.equal(mixerFor(now(), 50, 1).cross, 1);
  // Once it's across, the second song is the one that's playing, and nothing moves.
  assert.equal(mixerFor(now(), 120, 0).cross, mixerFor({ ...now(), current: song(2, 200), next: null, mix: null }, 22, 1).cross);
  assert.equal(mixerFor(now(), 105, 1).strips[1].eq[0], -1);
});

test("with nothing on, everything is in the middle", () => {
  const nothing = { ...now(), current: null, next: null, mix: null, playing: false };
  assert.equal(mixerFor(nothing, 0, 0).cross, 0.5);
  assert.ok(workings(nothing, 0).every((w) => !w.playing && w.level === 0));
});
