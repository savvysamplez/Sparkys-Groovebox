import assert from "node:assert/strict";
import { test } from "node:test";
import { armAt, EMPTY, INNER, LENGTH, OUTER, PIVOT, progressAt, REST, seat, step, wishes, type Turntable, type Wish } from "../src/turntable.ts";

const needle = (arm: number) => Math.hypot(PIVOT.x + LENGTH * Math.cos((arm * Math.PI) / 180), PIVOT.y + LENGTH * Math.sin((arm * Math.PI) / 180));
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} should be near ${b}`);
/** Runs a turntable at 60 frames a second. */
function run(table: Turntable, wish: Wish, seconds: number, look?: (t: Turntable, old: Turntable) => void) {
  for (let i = 0; i < seconds * 60; i++) {
    const old = table;
    table = step(table, wish, 1 / 60);
    look?.(table, old);
  }
  return table;
}
const playing = (progress: number, song = 1): Wish => ({ song, progress, down: true, spinning: true });

test("the needle goes from the outside edge in to the label", () => {
  near(needle(armAt(0)), OUTER);
  near(needle(armAt(0.5)), (OUTER + INNER) / 2);
  near(needle(armAt(1)), INNER);
  assert.ok(needle(REST) > 110, "at rest it's clear of the record");
  for (const p of [0, 0.3, 1]) near(progressAt(armAt(p)), p, 1e-6);
});

test("a record is put on before the arm comes over, and the arm comes down last", () => {
  const table = run(EMPTY, playing(0), 2.5, (t) => {
    if (t.away > 0) near(t.arm, REST, 1e-9);
    if (Math.abs(t.arm - armAt(0)) > 0.6 && Math.abs(t.arm - REST) > 0.6) assert.equal(t.lift, 1, "it never drags across the record");
  });
  near(table.arm, armAt(0));
  assert.equal(table.lift, 0);
  assert.equal(table.speed, 1);
});

test("playing on, the arm creeps in without lifting", () => {
  let table = run(EMPTY, playing(0), 2.5);
  for (let i = 0; i < 600; i++) {
    table = step(table, playing(i / 10800), 1 / 60);
    assert.equal(table.lift, 0);
    near(table.arm, armAt(i / 10800), 0.01);
  }
});

test("paused, it slows to a stop and the arm stays put", () => {
  const going = run(EMPTY, playing(0.4), 3);
  const paused = { ...playing(0.4), spinning: false };
  const stopped = run(going, paused, 3);
  assert.equal(stopped.speed, 0);
  assert.equal(stopped.arm, going.arm);
  assert.equal(stopped.lift, 0);
  assert.equal(step(stopped, paused, 1 / 60), stopped, "then there's nothing left to draw");
});

test("for another song the arm goes back to rest before the record changes", () => {
  const table = run(run(EMPTY, playing(0.9), 3), playing(0, 2), 5, (t, old) => {
    if (t.song !== old.song || t.away > old.away) near(old.arm, REST, 0.01);
  });
  assert.equal(table.song, 2);
  near(table.arm, armAt(0));
});

test("songs take turns on the two turntables", () => {
  let seats = seat({ on: 0, current: null, next: null }, 1, 2);
  assert.equal(seats.on, 0);
  seats = seat(seats, 2, 3);
  assert.equal(seats.on, 1, "the next song plays where it was put");
  assert.deepEqual(seat(seats, 2, 3), seats);
  assert.equal(seat(seats, 9, 3).on, 1, "another song played straight away goes in its place");
  assert.equal(seat(seats, 3, 4).on, 0);
});

test("the next record is made ready just before the mix, and is in step after it", () => {
  const song = (id: number, seconds: number) => ({ id, title: "", artist: "", bpm: 120, seconds, outline: [], loading: false });
  const mix = { kind: "beatMatch", bpmA: 120, bpmB: 120, change: 0, mixStart: 90, mixEnd: 98, settled: 100, total: 290, bStart: 0 } as const;
  const now = { current: song(1, 100), next: song(2, 200), mix, playing: true };
  assert.equal(wishes(now, 50)[1].progress, null);
  assert.deepEqual(wishes(now, 87)[1], { song: 2, progress: 0, down: false, spinning: true });
  assert.equal(wishes(now, 91)[1].down, true);
  near(wishes(now, 100)[1].progress!, 10 / 200);
  near(wishes(now, 110)[1].progress!, 20 / 200);
  near(wishes(now, 50)[0].progress!, 0.5);
  assert.equal(wishes(now, 99)[0].progress, null, "the song that's faded out is finished with");
  assert.equal(wishes(now, 99)[0].spinning, false);
});
