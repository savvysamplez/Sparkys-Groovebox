import assert from "node:assert/strict";
import test from "node:test";
import type { SampleSound } from "../src/engine.ts";
import { addClip, BARS, barOf, clock, freshGroove, goRound, keepLevels, playOf, trimUnder, withBar, catchOn, coveredBy, edgesOf, heardOf, loopOf, loopPart, moveAll, trimStart, beatsLong, beatsMost, beatsShown, EMPTY, fitOf, freeSpot, insideOf, linesBetween, nextStep, paste, place, placeName, planOf, read, refit, repeat, slowest, snapTo, soundKey, split, stepOf, tempoOf, write, type Clip, type Groove } from "../src/groove.ts";
import { dropTracks } from "../src/nest.ts";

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

test("samples can land on anything from a bar to a 1/32, or on triplets", () => {
  assert.deepEqual([snapTo(3.4, stepOf("twos")), snapTo(3.4, stepOf("halves")), snapTo(3.4, stepOf("eighths")), snapTo(3.4, stepOf("off"))], [4, 3.5, 3.375, 3.4]);
  near(snapTo(3.4, stepOf("triplets")), 10 / 3);
  assert.equal(snapTo(2.99, stepOf("fastTriplets")), 3);
  assert.deepEqual([nextStep("beats", 1), nextStep("quarters", 1), nextStep("eighths", 1), nextStep("beats", -1), nextStep("bars", -1), nextStep("off", 1)], ["halves", "eighths", "eighths", "twos", "bars", "beats"]);
  assert.deepEqual([nextStep("triplets", 1), nextStep("triplets", -1)], ["quarters", "halves"]);
});

test("lines that would be too close together are thinned out, and still land on the beats", () => {
  assert.deepEqual([linesBetween(0.125, 100, 7), linesBetween(0.125, 30, 7), linesBetween(0.125, 5, 7), linesBetween(1, 30, 7), linesBetween(0, 30, 7)], [0.125, 0.25, 0, 0, 0]);
  near(linesBetween(1 / 6, 30, 7), 1 / 3);
  assert.equal(linesBetween(1 / 3, 15, 7), 0);
});

test("a place is said as its bar and beat", () => {
  assert.deepEqual([placeName(0), placeName(6.5), placeName(4.125), placeName(3.99999), placeName(10 / 3)], ["Bar 1, beat 1", "Bar 2, beat 3.5", "Bar 2, beat 1.125", "Bar 2, beat 1", "Bar 1, beat 4.333"]);
});

test("another one goes straight after it", () => {
  const again = repeat(groove(clip({ at: 2, long: 3 })), [1])!;
  assert.deepEqual([again.ids, again.groove.clips[1].at, again.groove.clips.length], [[2], 5, 2]);
  assert.equal(repeat(groove(clip({ at: 590, long: 10 })), [1]), null);
  assert.equal(repeat(EMPTY, [1]), null);
  // Several keep their places, and go on the next beat, as a short last one would put them off it.
  const more = repeat(groove(clip({ long: 0.25 }), clip({ id: 2, track: 1, at: 1, long: 0.25 }), clip({ id: 5, at: 9 })), [1, 2])!;
  assert.deepEqual([more.ids, more.groove.clips.slice(3).map((c) => [c.track, c.at])], [[6, 7], [[0, 2], [1, 3]]]);
});

test("taking a track away takes what's on it, and moves the others up", () => {
  const less = dropTracks(groove(clip(), clip({ id: 2, track: 1 }), clip({ id: 3, track: 3 })), [1]);
  assert.deepEqual([less.tracks.length, less.clips.map((c) => [c.id, c.track])], [3, [[1, 0], [3, 2]]]);
});

test("the engine is told what to play, without samples that have gone", () => {
  const g = { ...groove(clip({ path: "a", at: 4, long: 8 }), clip({ id: 2, path: "gone" })), tracks: [{ volume: 0.5, muted: false }, { volume: 1, muted: true }] };
  const plan = planOf(g, { a: sound(2.4, 100), gone: null });
  assert.deepEqual([plan.beat, plan.beats, plan.looped, plan.mix.strips.map((s) => s.gains[0])], [0.5, 12, true, [0.5, 0]]);
  assert.deepEqual(plan.parts.map((p) => [p.path, p.track, p.at, p.long, p.every]), [["a", 0, 4, 8, 4]]);
  assert.equal(plan.parts[0].skip, 0);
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

test("a clip is split in two, and the second half starts where the first ends", () => {
  const one = split(groove(clip({ at: 4, long: 8 }), clip({ id: 2, track: 1 })), 1, 7)!;
  assert.deepEqual([one.id, one.groove.clips.map((c) => [c.id, c.at, c.long, c.skip ?? 0])], [3, [[1, 4, 3, 0], [3, 7, 5, 3], [2, 0, 4, 0]]]);
  const two = split(one.groove, 3, 9)!;
  assert.deepEqual(two.groove.clips.map((c) => [c.at, c.long, c.skip ?? 0]), [[4, 3, 0], [7, 2, 3], [9, 3, 5], [0, 4, 0]]);
  for (const beat of [4, 12, 1, 20, 4.01]) assert.equal(split(groove(clip({ at: 4, long: 8 })), 1, beat), null, `not at ${beat}`);
  assert.equal(split(EMPTY, 1, 2), null);
  assert.deepEqual(read(JSON.parse(write(two.groove)))!.clips.map((c) => c.skip), [undefined, 3, 5, undefined]);
  assert.deepEqual(planOf(two.groove, { a: sound(2.4, 100) }).parts.map((p) => p.skip), [0, 3, 5, 0]);
  assert.equal(repeat(two.groove, [3])!.groove.clips.at(-1)!.skip, 3, "another one is the same part");
});

test("a split goes to the nearest line that's inside, however short the clip", () => {
  const c = clip({ at: 4, long: 1 });
  assert.equal(insideOf(clip({ at: 4, long: 8 }), 6.4, 1), 6);
  assert.equal(insideOf(clip({ at: 4, long: 8 }), 4.1, 1), 5, "not a sliver at the start");
  assert.equal(insideOf(clip({ at: 4, long: 8 }), 11.9, 1), 11);
  assert.equal(insideOf(c, 4.6, 4), 4.5);
  assert.equal(insideOf(c, 4.6, 0), 4.6);
  assert.equal(insideOf(clip({ at: 4, long: 0.1 }), 4.05, 1), null);
});

test("a copy goes where it's put, and keeps its part of the sample", () => {
  const from = clip({ at: 8, long: 3, skip: 2 });
  const put = paste(groove(clip()), [from], 2, 5)!;
  assert.deepEqual(put.groove.clips[1], { ...from, id: 2, track: 2, at: 5 });
  assert.deepEqual(put.ids, [2]);
  assert.deepEqual([paste(EMPTY, [from], 9, -4)!.groove.clips[0].track, paste(EMPTY, [from], 9, -4)!.groove.clips[0].at], [3, 0]);
  assert.equal(paste({ ...EMPTY, bpm: 60 }, [clip({ long: 500 })], 0, 0), null, "too long for this one");
  // Several are laid out as they were, as far down as there's room for, and one track can be added.
  const several = [clip({ at: 8, track: 1 }), clip({ id: 2, at: 10, track: 2 })];
  assert.deepEqual(paste(EMPTY, several, 0, 1)!.groove.clips.map((c) => [c.track, c.at]), [[0, 1], [1, 3]]);
  assert.deepEqual(paste(EMPTY, several, 3, 1)!.groove.clips.map((c) => c.track), [2, 3]);
  assert.deepEqual([paste(EMPTY, [from], 4, 0)!.groove.tracks.length, paste(EMPTY, [from], 4, 0)!.groove.clips[0].track], [5, 4]);
  const far = paste(EMPTY, [clip({ track: 0 }), clip({ id: 2, track: 5 })], 2, 0)!.groove;
  assert.deepEqual([far.tracks.length, far.clips.map((c) => c.track)], [6, [0, 5]], "with a track each");
  assert.equal(paste(EMPTY, [], 0, 0), null);
});

test("following the tempo or not keeps the same part of a split sample", () => {
  const g = groove(); // 120, and the loop is 100
  const whole = refit(g, clip({ long: 8 }), sound(4.8, 100));
  assert.equal(whole.long, 16);
  const part = refit(g, clip({ long: 2, skip: 4 }), sound(4.8, 100));
  assert.equal(part.fit, false);
  near(part.long, 2.4);
  near(part.skip!, 4.8);
  const back = refit(g, part, sound(4.8, 100));
  near(back.long, 2);
  near(back.skip!, 4);
});

test("a piece from the sampler is part of the same file, and a sound of its own", () => {
  const cut = { from: 1, to: 1.5, reverse: false, speed: 1, fade: 0, gain: 1 };
  const { groove: g } = addClip(addClip(EMPTY, "a.mp3", sound(4, 120), 0, 0).groove, "a.mp3", sound(0.5, 120), 0, 8, cut);
  assert.deepEqual([g.clips[1].path, g.clips[1].long, g.clips[1].cut], ["a.mp3", 1, cut]);
  const [whole, piece] = g.clips.map(soundKey);
  assert.equal(whole, "a.mp3");
  assert.notEqual(piece, whole);
  assert.notEqual(piece, soundKey({ path: "a.mp3", cut: { ...cut, reverse: true } }));
  const { parts } = planOf(g, { [whole]: sound(4, 120), [piece]: sound(0.5, 120) });
  assert.deepEqual(parts.map((p) => [p.path, p.every, p.cut]), [["a.mp3", 8, undefined], ["a.mp3", 1, cut]]);
  // It's still a piece once it has been split, copied, saved and opened again.
  assert.deepEqual(split(g, 2, 8.5)!.groove.clips.at(-1)!.cut, cut);
  assert.deepEqual(repeat(g, [2])!.groove.clips.at(-1)!.cut, cut);
  assert.deepEqual(read(JSON.parse(write(g)))!.clips.map((c) => c.cut), [undefined, cut]);
  // One that makes no sense plays all of the file.
  assert.equal(read({ ...g, clips: [{ ...g.clips[1], cut: { from: 3, to: 2 } }] })!.clips[0].cut, undefined);
});

test("with nowhere chosen, a sample goes after what's there", () => {
  assert.deepEqual(freeSpot(groove(clip({ track: 0 })), 1), { track: 1, at: 0 });
  const full = groove(...[4, 2.3, 8, 9].map((long, track) => clip({ id: track + 1, track, long })));
  assert.deepEqual(freeSpot(full, 1), { track: 1, at: 3 });
  assert.deepEqual(freeSpot(full, 0), { track: 1, at: 2.3 });
});

test("a sample dropped below the tracks gets a track of its own, however many there are", () => {
  const added = addClip(EMPTY, "a", sound(2, 120), 4, 0).groove;
  assert.deepEqual([added.tracks.length, added.clips[0].track], [5, 4]);
  const many = { ...EMPTY, tracks: Array.from({ length: 200 }, () => EMPTY.tracks[0]) };
  const more = addClip(many, "a", sound(2, 120), 200, 0).groove;
  assert.deepEqual([more.tracks.length, more.clips[0].track], [201, 200]);
  const again = read(JSON.parse(write(more)))!;
  assert.deepEqual([again.tracks.length, again.clips[0].track, planOf(again, { a: sound(2, 120) }).mix.strips.length], [201, 200, 201]);
});

test("a sample catches on the grid, or on another one that's close", () => {
  const edges = edgesOf([clip({ at: 1, long: 2.3 }), clip({ id: 2, at: 8 })], [2]);
  assert.deepEqual(edges, [1, 3.3]);
  const on = { step: 1, edges, near: 0.2 };
  assert.deepEqual([catchOn(3.35, on), catchOn(3.6, on), catchOn(3.12, on), catchOn(3.35, { step: 1 })], [3.3, 4, 3, 3]);
  near(catchOn(1.28, { ...on, long: 2 }), 1.3); // its far end
  assert.equal(catchOn(3.35, { ...on, step: 0 }), 3.3, "with no grid");
  assert.equal(catchOn(3.6, { ...on, step: 0 }), 3.6);
  assert.equal(catchOn(3.36, { ...on, step: 0.125 }), 3.3, "over lines that are close together");
  assert.equal(catchOn(0.1, { step: 0, edges: [1], near: 5, long: 4 }), 1, "never before the start");
});

test("dragging the front edge starts further into the sample, and back again", () => {
  const less = trimStart(clip({ at: 4, long: 8 }), 6);
  assert.deepEqual(less, { id: 1, track: 0, path: "a", at: 6, long: 6, fit: true, skip: 2 });
  assert.deepEqual(trimStart(less, 1), clip({ at: 4, long: 8 }), "no further back than its own start");
  near(trimStart(less, 99).long, 0.0625);
  assert.equal(trimStart(clip({ at: 1, long: 4, skip: 3 }), -5).at, 0);
});

test("several move together, stop together, and go on top", () => {
  const g = groove(clip({ at: 2 }), clip({ id: 2, track: 2, at: 6 }), clip({ id: 3, track: 3 }));
  const at = (by: Groove) => by.clips.map((c) => [c.id, c.track, c.at]);
  assert.deepEqual(at(moveAll(g, [1, 2], 1, 1)), [[3, 3, 0], [1, 1, 3], [2, 3, 7]]);
  assert.deepEqual(at(moveAll(g, [1, 2], -9, 9)), [[3, 3, 0], [1, 1, 0], [2, 3, 4]]);
  assert.equal(moveAll(g, [1, 2], 9999).clips[2].at, 596);
  assert.equal(moveAll(g, [1], 0), g);
  assert.equal(moveAll(g, [9], 5), g);
});

test("only what's on top is heard, and the rest is still there", () => {
  const g = groove(clip({ at: 0, long: 8, skip: 1 }), clip({ id: 2, path: "b", at: 2, long: 2 }), clip({ id: 3, track: 1, at: 2 }));
  assert.deepEqual(heardOf(g.clips), [[[0, 2], [4, 8]], [[2, 4]], [[2, 6]]]);
  const all = { a: sound(4, 120), b: sound(1, 120) };
  assert.deepEqual(planOf(g, all).parts.map((p) => [p.path, p.track, p.at, p.long, p.skip]), [["a", 0, 0, 2, 1], ["a", 0, 4, 4, 5], ["b", 0, 2, 2, 0], ["a", 1, 2, 4, 0]]);
  assert.equal(planOf(g, { ...all, b: null }).parts.length, 2, "one that's gone hides nothing");
  assert.deepEqual(planOf(moveAll(g, [2], 10), all).parts.filter((p) => p.track === 0).map((p) => [p.at, p.long]), [[0, 8], [12, 2]]);
  assert.deepEqual(heardOf([clip(), clip({ id: 2 }), clip({ id: 3, at: 1, long: 1 })]), [[], [[0, 1], [2, 4]], [[1, 2]]]);
  assert.deepEqual(coveredBy(g.clips, 1).map((c) => [c.under.id, c.from, c.to]), [[1, 2, 4]]);
  assert.deepEqual([coveredBy(g.clips, 0), coveredBy(g.clips, 2), coveredBy([clip(), clip({ at: 4 })], 1)], [[], [], []], "end to end isn't over");
});

test("part of it can go round", () => {
  const g = groove(clip({ long: 16 }));
  const part = loopPart(g, 8, 4);
  assert.deepEqual([loopOf(part), planOf(part, { a: sound(8, 120) }).around, loopOf(g)], [[4, 8], [4, 8], null]);
  assert.equal(loopPart({ ...g, looped: false }, 4, 8).looped, true);
  assert.equal(planOf({ ...part, looped: false }, { a: sound(8, 120) }).around, undefined);
  for (const all of [loopPart(part, -3, 99), loopPart(part, 4, 4.1)]) assert.equal("loop" in all, false);
  assert.equal(loopOf({ ...part, clips: [clip({ long: 4 })] }), null, "it's past the end now");
  assert.deepEqual(loopOf({ ...part, clips: [clip({ long: 4 })], loop: { from: 2, to: 9 } }), [2, 4]);
  assert.deepEqual(read(JSON.parse(write(part))), part);
  assert.equal("loop" in read({ ...g, loop: { from: "x", to: -1 } })!, false);
});

test("tracks keep their names", () => {
  const g = { ...groove(clip()), tracks: [{ volume: 1, muted: false, name: "Drums", id: 1 }, { volume: 1, muted: false, id: 2 }] };
  assert.deepEqual(read(JSON.parse(write(g))), g);
  const odd = read({ ...g, tracks: [{ name: 5 }, { name: "  " }, { name: "x".repeat(99) }] })!;
  assert.deepEqual(odd.tracks.map((t) => t.name?.length), [undefined, undefined, 30]);
});

test("a bar can have another number of beats", () => {
  const three = withBar(groove(clip({ at: 5, long: 2 })), 3);
  assert.deepEqual([barOf(three), beatsLong(three), beatsShown(three), beatsMost(120, 7)], [3, 9, 24, 595]);
  assert.deepEqual([placeName(7, 3), stepOf("bars", 3), stepOf("beats", 3)], ["Bar 3, beat 2", 3, 1]);
  assert.equal(planOf(three, { a: sound(2, 120) }).beats, 9);
  for (const bar of BARS) assert.equal(barOf(read(JSON.parse(write(withBar(three, bar))))!), bar);
  assert.ok(!("bar" in withBar(three, 4)) && barOf(read({ ...EMPTY, bar: 40 })!) === 4);
  const full = withBar(groove(clip({ at: 596, long: 4 })), 7);
  assert.deepEqual([beatsLong(full), full.bpm], [602, 121], "it's never longer than there's time for");
});

test("a new one is as it's set in the options", () => {
  assert.deepEqual(freshGroove({ bpm: 120, tracks: 4, looped: true, bar: 4 }), EMPTY);
  const mine = freshGroove({ bpm: 90, tracks: 2, looped: false, bar: 3 });
  assert.deepEqual([mine.bpm, mine.tracks.length, mine.looped, mine.bar], [90, 2, false, 3]);
  const added = addClip(mine, "a", sound(4, 60), 0, 0, undefined, { fit: false, leads: false, once: true });
  assert.deepEqual([added.groove.bpm, added.groove.clips[0].fit, added.groove.clips[0].once, added.groove.clips[0].long], [90, false, true, 8]);
});

test("a clip can be silent past its end", () => {
  const long = clip({ long: 10, skip: 5 });
  const s = sound(2, 120); // four beats
  const once = goRound(groove(long), long, s, false);
  assert.deepEqual([once.skip, once.once, playOf(once, s, 120).every], [1, true, 12]);
  assert.equal(planOf(groove(once), { a: s }).parts[0].every, 12);
  assert.deepEqual(read(JSON.parse(write(groove(once))))!.clips[0], once);
  assert.deepEqual(goRound(groove(once), once, s, true), clip({ long: 10, skip: 1 }));
  assert.equal(playOf(long, s, 120).every, 4);
});

test("what's under another can be trimmed, and it sounds the same", () => {
  const g = groove(clip({ at: 0, long: 8 }), clip({ id: 2, track: 1, at: 0, long: 8 }), clip({ id: 3, track: 1, at: 1 }), clip({ id: 4, path: "b", at: 2, long: 2 }), clip({ id: 5, path: "b", at: 6, long: 4 }));
  const sounds = { a: sound(4, 120), b: sound(1, 120) };
  const next = trimUnder(g, [4]);
  assert.deepEqual(next.clips.map((c) => [c.id, c.track, c.at, c.long, c.skip ?? 0]), [[1, 0, 0, 2, 0], [6, 0, 4, 2, 4], [2, 1, 0, 8, 0], [3, 1, 1, 4, 0], [4, 0, 2, 2, 0], [5, 0, 6, 4, 0]]);
  assert.deepEqual(planOf(next, sounds), planOf(g, sounds));
  assert.equal(trimUnder(next, [4]), next, "there's nothing more to do");
  const under = trimUnder(groove(clip({ at: 1, long: 2 }), clip({ id: 2, long: 8 })), [2]);
  assert.deepEqual(under.clips.map((c) => c.id), [2], "one that's all hidden goes");
});

test("both can play, with the fades and the metronome that were asked for", () => {
  const g = withBar(groove(clip({ long: 8 }), clip({ id: 2, at: 2, long: 2 })), 3);
  const plan = planOf(g, { a: sound(4, 120) }, { both: true, ease: 0.01, clicks: { level: 0.7, always: true, count: 1 } });
  assert.deepEqual([plan.parts.map((p) => [p.at, p.long]), plan.ease, plan.clicks], [[[0, 8], [2, 2]], 0.01, { level: 0.7, always: true, count: 1, bar: 3 }]);
  assert.ok(!("clicks" in planOf(g, {})) && !("ease" in planOf(g, {})));
});

test("an undo can leave how loud the tracks are alone", () => {
  const now = { ...EMPTY, tracks: EMPTY.tracks.map((t, i) => (i === 1 ? { ...t, volume: 0.5, muted: true } : t)) };
  const was = { ...groove(clip()), tracks: EMPTY.tracks.map((t) => ({ ...t, name: "Drums" })) };
  const kept = keepLevels(was, now);
  assert.deepEqual([kept.clips, kept.tracks[1]], [was.clips, { name: "Drums", volume: 0.5, muted: true, id: 2 }]);
  const fewer = { ...was, tracks: was.tracks.slice(1) };
  assert.deepEqual(keepLevels(fewer, now).tracks.map((t) => t.volume), [0.5, 1, 1], "it's the same track, wherever it is");
});

test("times are in minutes and seconds", () => {
  assert.deepEqual([clock(0), clock(2.5), clock(65), clock(59.999, true), clock(65.25, true)], ["0:00", "0:02.5", "1:05", "1:00.00", "1:05.25"]);
});
