import assert from "node:assert/strict";
import { test } from "node:test";
import { keepHeights, planOf, read, write, freeSpot, type Clip, type Groove, type Track } from "../src/groove.ts";
import { mixOf } from "../src/desk.ts";
import { colouredBy, deepOf, dropTracks, endOf, groupUp, hushedOf, isGroup, landing, LOWEST, moveTracks, newTrack, parentOf, resize, rowAt, rowsOf, settle, standsFor, takeApart, takeNext, TALLEST, toneOf, topsOf } from "../src/nest.ts";

/** "a b> c>>" is c in b in a. Each has a clip with the number of where it began. */
const make = (text: string, part: Record<string, Partial<Track>> = {}): Groove => {
  const names = text.split(" ");
  const tracks = names.map((n, i): Track => ({ volume: 1, muted: false, id: i + 1, name: n.replaceAll(">", ""), ...(n.includes(">") && { deep: n.split(">").length - 1 }), ...part[n.replaceAll(">", "")] }));
  return { bpm: 120, looped: true, tracks, clips: names.map((n, i): Clip => ({ id: i + 1, track: i, path: n.replaceAll(">", ""), at: 0, long: 4, fit: true })) };
};
const show = ({ tracks }: Groove) => tracks.map((t) => t.name + ">".repeat(deepOf(t))).join(" ");
/** How loud each really is, through all the groups it's in. */
const levelsOf = (g: Groove) => {
  const { strips } = mixOf(g);
  const loud = (i: number): number => strips[i].gains[0] * (strips[i].into === undefined ? 1 : loud(strips[i].into!));
  return g.tracks.map((_, i) => loud(i));
};
/** Every sample has to stay on the track it was on. */
const together = (g: Groove) => g.clips.forEach((c) => assert.equal(g.tracks[c.track].name, c.path));

test("a track is a group while there are deeper ones under it", () => {
  const { tracks } = make("a b> c>> d> e");
  assert.deepEqual(tracks.map((_, i) => isGroup(tracks, i)), [true, true, false, false, false]);
  assert.deepEqual([endOf(tracks, 0), endOf(tracks, 1), endOf(tracks, 4)], [4, 3, 5]);
  assert.deepEqual(tracks.map((_, i) => parentOf(tracks, i)), [null, 0, 1, 0, null]);
  assert.equal(show({ ...make("a"), tracks: settle(make("a>> b>>> c> d>>>").tracks) }), "a b> c> d>>", "nothing is left hanging");
});

test("folding hides everything inside, groups too", () => {
  const { tracks } = make("a b> c>> d> e", { a: { folded: true }, b: { folded: true } });
  assert.deepEqual([rowsOf(tracks), standsFor(tracks)], [[0, 4], [0, 0, 0, 0, 4]]);
  assert.deepEqual(rowsOf(make("a b> c>> d> e", { b: { folded: true } }).tracks), [0, 1, 3, 4]);
});

test("a group turns up, turns down and mutes all that's in it", () => {
  const g = make("a b> c>> d> e", { a: { volume: 0.5 }, b: { volume: 0.5, muted: true }, d: { volume: 0.4 } });
  assert.deepEqual([levelsOf(g), hushedOf(g.tracks)], [[0.5, 0, 0, 0.2, 1], [false, true, true, false, false]]);
  assert.equal(planOf(g, {}).mix.strips.length, 5);
});

test("picked tracks go into a new group, and groups into groups", () => {
  const one = groupUp(make("a b c d"), [1, 3])!;
  assert.deepEqual([show(one.groove), one.group], ["a Group 1 b> d> c", 1]);
  together(one.groove);
  const two = groupUp(one.groove, [1, 4])!;
  assert.equal(show(two.groove), "a Group 2 Group 1> b>> d>> c>");
  together(two.groove);
  const inside = groupUp(make("a b> c>"), [1, 2])!;
  assert.equal(show(inside.groove), "a Group 1> b>> c>>", "it's made inside the group they're in");
  assert.equal(show(groupUp(make("a b> c"), [0, 1])!.groove), "Group 1 a> b>> c", "with a group picked, what's in it isn't taken out");
  assert.equal(groupUp({ ...make("a"), tracks: Array.from({ length: 100 }, () => make("a").tracks[0]) }, [0])!.groove.tracks.length, 101, "there can be as many as anyone likes");
  assert.equal(groupUp(make("a"), []), null);
});

test("the folder button takes in the next track, with all that's in it", () => {
  assert.equal(show(takeNext(make("a b c> d"), 0)!), "a b> c>> d");
  assert.deepEqual([takeNext(make("a b"), 1)!.tracks.map(deepOf), takeNext(make("a b"), 0, true)!.tracks.map(deepOf)], [[0, 0, 1], [0, 1, 0]]);
  together(takeNext(make("a b> c"), 1)!);
});

test("a group that's taken apart sounds the same, and the rest move up one", () => {
  const g = make("a b> c>> d> e", { a: { volume: 0.5, folded: true }, d: { volume: 0.4 } });
  const apart = takeApart(g, 0);
  assert.deepEqual([show(apart), levelsOf(apart)], ["a b c> d e", levelsOf(g)]);
  assert.ok(!apart.tracks[0].folded);
  assert.equal(takeApart(g, 0, false).tracks[3].volume, 0.4);
  const made = groupUp(make("x y"), [0, 1])!;
  assert.equal(show(takeApart(made.groove, made.group)), "x y", "one made just to hold them goes");
  together(takeApart(made.groove, made.group));
});

test("taking a group away takes what's in it, and there's always a track left", () => {
  const less = dropTracks(make("a b> c>> d> e"), [1]);
  assert.deepEqual([show(less), less.clips.map((c) => c.path)], ["a d> e", ["a", "d", "e"]]);
  together(less);
  assert.deepEqual([dropTracks(make("a b>"), [0]).tracks.length, dropTracks(make("a b>"), [0]).clips.length], [1, 0]);
});

test("tracks can be moved into and out of groups, with their samples and colours", () => {
  const g = make("a b> c>> d> e");
  const into = moveTracks(g, [4], 2, 2);
  assert.equal(show(into), "a b> e>> c>> d>");
  together(into);
  assert.deepEqual(into.tracks.map((_, i) => toneOf(into.tracks, i)), [0, 1, 4, 2, 3]);
  assert.equal(show(moveTracks(g, [1], 5, 0)), "a d> e b c>");
  assert.equal(moveTracks(g, [1], 1, 1), g, "nothing has changed");
  assert.equal(show(newTrack(g, 5, 0)!).split(" ").length, 6);
});

test("where a dragged track lands", () => {
  const { tracks } = make("a b> c>> d> e");
  const at = (picked: number, y: number, x: number) => {
    const { to, deep, into, onto } = landing(tracks, [picked], y, x);
    return [to, deep, into, onto];
  };
  assert.deepEqual(at(4, 3.5, 0), [4, 2, 3, 3], "on the middle of one, it's grouped with it");
  assert.deepEqual(at(4, 1.05, 0), [1, 1, 0, null], "just under a group, it can only be in it");
  assert.deepEqual(at(0, 5, 0), [5, 0, null, null], "after itself and all it holds");
  assert.deepEqual([at(4, 4, 0.5), at(4, 4, 1.5)], [[5, 0, null, null], [5, 1, 0, null]], "at the end of a group it's in or out, by how far along the mouse is");
  assert.deepEqual(at(1, 2.5, 5)[3], null, "nothing goes inside itself");
  const shut = make("a b> c", { a: { folded: true } }).tracks;
  assert.deepEqual(landing(shut, [2], 0.5, 0), { to: 2, deep: 1, into: 0, onto: 0, gap: 1 });
});

test("groups are kept in the file, and a damaged one still opens", () => {
  const g = make("a b> c>> d> e", { a: { folded: true, group: true, tone: 9 } });
  assert.deepEqual(read(JSON.parse(write(g))), g);
  const odd = read({ ...g, tracks: [{ deep: 5, folded: true, tone: 99 }, { deep: "x" }, { deep: 9 }] })!;
  assert.deepEqual(odd.tracks.map((t) => [t.deep, t.folded, t.tone]), [[undefined, undefined, undefined], [undefined, undefined, undefined], [1, undefined, undefined]]);
});

test("a sample that's added goes on a track of its own, not on a group", () => {
  const g = { ...make("a b>"), clips: [] };
  assert.deepEqual(freeSpot(g, 1), { track: 1, at: 0 });
  assert.deepEqual(freeSpot({ ...g, tracks: make("a b>", { a: { folded: true } }).tracks }, 1), { track: 2, at: 0 });
});

test("a track shows its group's colour, unless it was given its own", () => {
  const by = (g: Groove, together?: boolean) => g.tracks.map((_, i) => colouredBy(g.tracks, i, together));
  assert.deepEqual(by(make("a b> c>> d> e")), [0, 0, 0, 0, 4]);
  assert.deepEqual(by(make("a b> c>> d> e", { b: { tone: 3, own: true } })), [0, 1, 1, 0, 4], "a group inside passes its own on");
  assert.deepEqual(by(make("a b> c>>"), false), [0, 1, 2]);
  const g = make("a b", { b: { tone: 3, own: true } });
  assert.deepEqual(read(JSON.parse(write(g))), g);
});

test("each track can be as tall as the user likes", () => {
  const g = make("a b> c>> d", { b: { tall: 100 } });
  assert.deepEqual(topsOf(g.tracks, [0, 1, 2, 3], 50), [0, 50, 150, 200, 250]);
  const tops = topsOf(g.tracks, [0, 1, 2, 3], 50);
  assert.deepEqual([-5, 0, 25, 100, 249, 270].map((y) => Math.round(rowAt(tops, y, 40) * 100) / 100), [-1, 0, 0.5, 1.5, 3.98, 4.5]);
  const tall = (which: number[], to: (was?: number) => number | undefined, inside?: boolean) => resize(g.tracks, which, to, inside).map((t) => t.tall);
  assert.deepEqual(tall([0], () => 80), [80, 100, undefined, undefined]);
  assert.deepEqual(tall([1], () => 80, true), [undefined, 80, 80, undefined], "with what's in the group");
  assert.deepEqual(tall([0, 1, 2, 3], (was) => (was ?? 50) + 12), [62, 112, 62, 62], "they keep their differences with the keys");
  assert.deepEqual([tall([1], () => undefined)[1], tall([1], () => 1)[1], tall([1], () => 9999)[1]], [undefined, LOWEST, TALLEST]);
  const same = { ...g, tracks: resize(g.tracks, [0, 1, 2, 3], () => 90) };
  assert.equal(newTrack(same, 4, 0)!.tracks[4].tall, 90, "a new one is like the rest");
  assert.equal(newTrack(g, 4, 0)!.tracks[4].tall, undefined);
  assert.deepEqual(read(JSON.parse(write(g))), g);
  assert.deepEqual(keepHeights(g, same).tracks.map((t) => t.tall), [90, 90, 90, 90], "undo leaves them be");
});
