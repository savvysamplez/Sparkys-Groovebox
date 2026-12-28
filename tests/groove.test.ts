import assert from "node:assert/strict";
import test from "node:test";
import type { SampleSound } from "../src/engine.ts";
import { addClip, beatsLong, beatsMost, beatsShown, dropTrack, EMPTY, fitOf, place, planOf, read, repeat, slowest, snapTo, tempoOf, write, type Clip, type Groove } from "../src/groove.ts";

const sound = (seconds: number, bpm: number | null): SampleSound => ({ seconds, bpm, picture: [] });
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`);
const clip = (part: Partial<Clip> = {}): Clip => ({ id: 1, track: 0, path: "a", at: 0, long: 4, fit: true, ...part });
const groove = (...clips: Clip[]): Groove => ({ ...EMPTY, clips });

test("a loop follows the tempo and goes round on the beat", () => {
  const { speed, own, every } = fitOf(sound(4.79, 100), 125, true); // eight beats, cut a little short
  near(speed, 1.25);
  assert.equal(every, 8);
  assert.ok(own < 8 && own > 7.9);
  near(fitOf(sound(8, 60), 120, true).speed, 1); // twice as fast is the same beat
  near(fitOf(sound(4, 174), 90, true).speed, 90 / 87);
});

test("other sounds keep their own speed, and go round on a beat they're finished by", () => {
  assert.deepEqual(fitOf(sound(0.3, null), 120, true), { speed: 1, own: 0.6, every: 1 });
  assert.equal(fitOf(sound(0.05, null), 120, true).every, 0.25);
  assert.equal(fitOf(sound(3, null), 120, true).every, 8);
  assert.equal(fitOf(sound(4, 100), 120, false).speed, 1);
});

test("the first sample sets the tempo, and the others go along with it", () => {
  const first = addClip(EMPTY, "a", sound(4, 60), 2, 3);
  assert.deepEqual([first.groove.bpm, first.groove.clips[0]], [120, { id: 1, track: 2, path: "a", at: 3, long: 8, fit: true }]);
  const second = addClip(first.groove, "b", sound(2.4, 100), 9, -5);
  assert.deepEqual([second.groove.bpm, second.id, second.groove.clips[1].track, second.groove.clips[1].at, second.groove.clips[1].long], [120, 2, 3, 0, 4]);
  assert.equal(addClip(EMPTY, "a", sound(4, null), 0, 0).groove.bpm, 120);
  assert.deepEqual([tempoOf(174), tempoOf(79), tempoOf(80), tempoOf(45)], [87, 158, 80, 90]);
});

test("it's as long as its last bar, with room to spare on the screen", () => {
  assert.deepEqual([beatsLong(EMPTY), beatsShown(EMPTY)], [4, 32]);
  assert.equal(beatsLong(groove(clip({ at: 4, long: 4 }))), 8);
  assert.equal(beatsLong(groove(clip({ at: 4, long: 4.5 }))), 12);
  assert.equal(beatsShown(groove(clip({ at: 24, long: 4 }))), 32);
  assert.equal(beatsShown(groove(clip({ at: 28, long: 4 }))), 64);
  assert.equal(beatsMost(120), 600);
  const full = { ...EMPTY, clips: [{ id: 1, track: 0, path: "a", at: 590, long: 10, fit: true }] };
  assert.deepEqual([slowest(EMPTY), slowest(full)], [60, 120], "it can't be slowed until it's too long");
  assert.equal(beatsShown(groove(clip({ at: 590, long: 10 }))), 600);
});

test("clips stay on the tracks and inside the time there is", () => {
  const g = groove(clip());
  const put = (to: Parameters<typeof place>[2]) => place(g, g.clips[0], to);
  assert.deepEqual([put({ at: -3 }).at, put({ at: 9999 }).at, put({ track: 9 }).track, put({ track: -1 }).track], [0, 596, 3, 0]);
  assert.ok(put({ long: -2 }).long > 0);
  assert.equal(place(g, clip({ at: 590 }), { long: 50 }).long, 10);
  assert.deepEqual([snapTo(3.4, 1), snapTo(3.4, 0.25), snapTo(3.4, 0), snapTo(7, 4)], [3, 3.5, 3.4, 8]);
});

test("another one goes straight after it", () => {
  const again = repeat(groove(clip({ at: 2, long: 3 })), 1)!;
  assert.deepEqual([again.id, again.groove.clips[1].at, again.groove.clips.length], [2, 5, 2]);
  assert.equal(repeat(groove(clip({ at: 590, long: 10 })), 1), null);
  assert.equal(repeat(EMPTY, 1), null);
});

test("taking a track away takes what's on it, and moves the others up", () => {
  const less = dropTrack(groove(clip(), clip({ id: 2, track: 1 }), clip({ id: 3, track: 3 })), 1);
  assert.deepEqual([less.tracks.length, less.clips.map((c) => [c.id, c.track])], [3, [[1, 0], [3, 2]]]);
});

test("the engine is told what to play, without samples that have gone", () => {
  const g = { ...groove(clip({ path: "a", at: 4, long: 8 }), clip({ id: 2, path: "gone" })), tracks: [{ volume: 0.5, muted: false }, { volume: 1, muted: true }] };
  const plan = planOf(g, { a: sound(2.4, 100), gone: null });
  assert.deepEqual([plan.beat, plan.beats, plan.looped, plan.levels], [0.5, 12, true, [0.5, 0, 0, 0, 0, 0, 0, 0]]);
  assert.deepEqual(plan.parts.map((p) => [p.path, p.track, p.at, p.long, p.every]), [["a", 0, 4, 8, 4]]);
  near(plan.parts[0].speed, 1.2);
});

test("a groove is read back as it was, and samples are found if they've moved", () => {
  const g = groove(clip({ path: "C:\\Old\\My Samples\\Drums\\Kick.wav" }));
  assert.deepEqual(read(JSON.parse(write(g))), g);
  const moved = { path: "D:\\New\\My Samples\\Drums\\kick.wav", name: "kick", category: "Drums" };
  assert.equal(read(JSON.parse(write(g)), [moved])!.clips[0].path, moved.path);
  for (const wrong of [null, 5, {}, { tracks: [], clips: [] }, { tracks: 1, clips: [] }]) assert.equal(read(wrong), null);
  const odd = read({ bpm: "x", tracks: [{}, null], clips: [{ path: "a", track: 0, at: -4, long: 0 }, { path: 5, track: 0 }, { path: "a", track: 7 }, null] })!;
  assert.deepEqual([odd.bpm, odd.tracks.length, odd.clips.length, odd.clips[0].at], [120, 2, 1, 0]);
  assert.ok(odd.clips[0].long > 0);
});
