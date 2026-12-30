import assert from "node:assert/strict";
import { test } from "node:test";
import { closer, fit, follow, glide, slide } from "../src/span.ts";
import { beatsIn, firstPart, gridLines, mark, move, moveBeats, snap, toSample, toSound } from "../src/snippet.ts";

const all = { from: 0, to: 200 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} isn't ${b}`);

test("zooming keeps what's under the mouse where it is", () => {
  const view = closer(all, 200, 4, 50, 4)!;
  near(view.to - view.from, 50);
  near((50 - view.from) / 50, 0.25);
  const more = closer(view, 200, 2, 40, 4)!;
  near((40 - more.from) / 25, (40 - view.from) / 50);
  const least = closer(more, 200, 1000, 40, 4)!;
  near(least.to - least.from, 4);
  assert.equal(closer(view, 200, 0.1, 50, 4), null, "all the way out shows everything");
  assert.equal(closer({ from: 0, to: 3 }, 3, 2, 1, 4), null, "a short sound can't be zoomed past the closest");
});

test("the view stays inside the sound", () => {
  assert.deepEqual(slide({ from: 10, to: 30 }, 200, -50), { from: 0, to: 20 });
  assert.deepEqual(slide({ from: 10, to: 30 }, 200, 500), { from: 180, to: 200 });
  assert.equal(fit({ from: 5, to: 105 }, 60), null, "the next song is shorter");
});

test("it follows the music only while that's in view", () => {
  const view = { from: 100, to: 120 };
  assert.equal(follow(view, 200, 105, 106), view);
  assert.deepEqual(follow(view, 200, 119.9, 120.1), { from: 119.1, to: 139.1 });
  assert.equal(follow(view, 200, 50, 51), view, "the user is looking somewhere else");
  assert.deepEqual(follow(view, 200, 110, 2), { from: 1, to: 21 }, "the song was started again");
});

const times = Array.from({ length: 60 }, (_, i) => 0.3 + i * 0.5);
const rhythm = { times, bars: times.map((_, i) => i % 4 === 1), bpm: 120 };

test("cuts go just before the beat", () => {
  near(snap(5.2, times), 5.295);
  assert.equal(snap(5.2, []), 5.2);
  assert.equal(snap(45, times), 45, "there are no beats out there");
});

test("zoomed in, an end only catches on a beat that's close", () => {
  near(snap(5.31, times, 0.02), 5.295);
  assert.equal(snap(5.2, times, 0.02), 5.2);
  near(move({ from: 5.295, to: 7.295 }, "from", 5.24, 30, times, 0.02).from, 5.24);
  near(move({ from: 5.295, to: 7.295 }, "all", 5.35, 30, times, 0.02).to, 7.35);
});

test("the grid has the lines that were asked for", () => {
  const count = (grid: "off" | "bars" | "beats" | "halves" | "quarters") => gridLines(rhythm, grid).length;
  assert.deepEqual([count("off"), count("bars"), count("beats"), count("halves"), count("quarters")], [0, 15, 60, 120, 240]);
  const quarters = gridLines(rhythm, "quarters");
  near(quarters[5].time, times[1] + 0.125);
  assert.deepEqual(quarters.slice(0, 6).map((l) => l.weight), [1, 0, 0, 0, 2, 0]);
  assert.deepEqual(gridLines({ ...rhythm, bars: times.map(() => false) }, "bars")[1], { time: times[4], weight: 2 }, "a saved one has no bars");
  near(moveBeats(rhythm, { from: 5.42, to: 8 }, 0.03, 30, quarters.map((l) => l.time)).part.from, 5.45);
});

test("the beats move together, and take the ends that are on them", () => {
  const both = moveBeats(rhythm, { from: 5.295, to: 7.295 }, 0.03, 30);
  near(both.part.from, 5.325);
  near(both.part.to, 7.325);
  near(both.rhythm.times[10], times[10] + 0.03);
  assert.deepEqual(moveBeats(rhythm, { from: 5.2, to: 7.4 }, 0.03, 30).part, { from: 5.2, to: 7.4 });
  const edge = moveBeats(rhythm, { from: 0.295, to: 1.295 }, -5, 30).part;
  assert.ok(edge.from >= 0 && edge.to - edge.from >= 0.049);
});

test("it begins with the last whole bars", () => {
  const { from, to } = firstPart(30, rhythm);
  near(to - from, 8);
  near(to, times[57] - 0.005);
  assert.equal(beatsIn({ from, to }, times), 16);
  near(firstPart(4, { ...rhythm, times: times.slice(0, 8), bars: rhythm.bars.slice(0, 8) }).from, times[1] - 0.005);
  assert.deepEqual(firstPart(30, null), { from: 22, to: 30 });
  assert.deepEqual(firstPart(3, { ...rhythm, bars: times.map(() => false) }), { from: 0, to: 3 });
});

test("the ends can't cross or leave the sound", () => {
  const part = { from: 5, to: 9 };
  near(move(part, "from", 20, 30, []).from, 8.95);
  near(move(part, "to", -3, 30, []).to, 5.05);
  assert.deepEqual(move(part, "all", 28, 30, []), { from: 26, to: 30 });
  assert.deepEqual(mark(9, 4, 30, []), { from: 4, to: 9 });
  const tiny = mark(30, 30, 30, []);
  assert.ok(tiny.to <= 30 && tiny.to - tiny.from > 0.04);
});

test("places match after turning it round and changing its speed", () => {
  for (const reverse of [false, true]) {
    const edit = { from: 4, to: 10, reverse, speed: 1.5, fade: 0 };
    near(toSound(edit, 0), reverse ? 10 : 4);
    near(toSample(edit, toSound(edit, 2.5)), 2.5);
  }
});

test("the part that's picked can be longer, looser or all of it", () => {
  const times = Array.from({ length: 60 }, (_, i) => 0.25 + i * 0.5);
  const rhythm = { times, bars: times.map((_, i) => i % 4 === 0), bpm: 120 };
  const long = (bars: number) => { const { from, to } = firstPart(30, rhythm, bars); return to - from; };
  near(long(1), 2);
  near(long(2), 4);
  near(long(8), 16);
  assert.deepEqual(firstPart(30, rhythm, 0), { from: 0, to: 30 });
  assert.deepEqual(firstPart(30, rhythm, 2, false), { from: 26, to: 30 });
  assert.deepEqual(firstPart(3, rhythm, 4, false), { from: 0, to: 3 });
  // How long before the beat it cuts goes for everything that catches on one.
  near(firstPart(30, rhythm, 4, true, 0).to % 0.5, 0.25);
  near(snap(5.2, times, 1, 0.02), 5.23);
  near(move({ from: 1, to: 9 }, "from", 5.2, 30, times, 1, 0).from, 5.25);
});

test("sliding along keeps the music in the middle, unless you're looking somewhere else", () => {
  const view = { from: 100, to: 120 };
  assert.deepEqual(glide(view, 200, 112, 113), { from: 103, to: 123 });
  assert.deepEqual(glide({ from: 0, to: 20 }, 200, 3, 4), { from: 0, to: 20 });
  assert.deepEqual(glide({ from: 180, to: 200 }, 200, 196, 197), { from: 180, to: 200 });
  assert.equal(glide(view, 200, 50, 51), view);
});
