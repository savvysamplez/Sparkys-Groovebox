import assert from "node:assert/strict";
import { test } from "node:test";
import { ahead, isEffectOp, nameOfOp, turn, type Board, type Op, type Sent } from "../src/desk.ts";
import { keepLevels, planOf, read, write, type Groove, type Track } from "../src/groove.ts";
import { allShown, asOne, bare, chainOf, countText, everyItem, freshKey, insertsOf, isBox, itemsOf, keepSettings, moveInsert, nameOf, putItems, readInserts, readRack, rehoused, runOf, sameWanted, splitsOf, wantedOf, writeRack, type Box, type Chain, type Insert, type Item } from "../src/inserts.ts";
import { groupUp, moveTracks, takeApart } from "../src/nest.ts";

const fx = (key: number, part: Partial<Insert> = {}): Insert => ({ key, name: `Plugin ${key}`, vendor: "Someone", path: `C:/plugins/${key}.vst3`, id: String(key), on: true, state: "", ...part });
const track = (id: number, part: Partial<Track> = {}): Track => ({ volume: 1, muted: false, id, ...part });
const make = (...tracks: Track[]): Groove => ({ bpm: 120, looped: true, tracks, clips: [] });
const keys = (g: Groove, i = 0) => insertsOf(g.tracks[i]).map((e) => e.key);
const { state: _, ...plain } = fx(7);

test("effects are added, moved, turned off and taken away", () => {
  let g = turn(make(track(1), track(2)), { do: "addEffect", id: 2, effect: plain });
  assert.deepEqual([keys(g, 0), g.tracks[1].effects], [[], [fx(7)]]);
  assert.equal(turn(g, { do: "addEffect", id: 2, effect: plain }), g, "the same one can't be there twice");
  g = turn(turn(g, { do: "addEffect", id: 2, effect: { ...plain, key: 8 } }), { do: "addEffect", id: 2, effect: { ...plain, key: 9 } });
  g = turn(g, { do: "moveEffect", id: 2, key: 9, to: 0 });
  assert.deepEqual(keys(g, 1), [9, 7, 8]);
  g = turn(g, { do: "effect", id: 2, key: 7, on: false });
  assert.deepEqual(insertsOf(g.tracks[1]).map((e) => e.on), [true, false, true]);
  for (const op of [{ do: "effect", id: 2, key: 7, on: false }, { do: "moveEffect", id: 2, key: 9, to: 0 }, { do: "dropEffect", id: 2, key: 1 }, { do: "dropEffect", id: 5, key: 9 }] satisfies Op[]) assert.equal(turn(g, op), g, "nothing to do leaves nothing to undo");
  g = [9, 7, 8].reduce((now, key) => turn(now, { do: "dropEffect", id: 2, key }), g);
  assert.ok(!("effects" in g.tracks[1]), "none at all isn't kept");
});

test("each change to them is undone by itself", () => {
  assert.deepEqual(([{ do: "effect", id: 1, key: 1, on: true }, { do: "dropEffect", id: 1, key: 1 }] satisfies Op[]).map((op) => [isEffectOp(op), nameOfOp(op)]), [[true, ""], [true, ""]]);
  assert.equal(isEffectOp({ do: "openEffect", id: 1, key: 1 }), false);
});

test("moving goes no further than the ends", () => {
  const all = [fx(1), fx(2), fx(3)];
  assert.deepEqual([moveInsert(all, 1, 9), moveInsert(all, 3, -4)].map((l) => l.map((e) => e.key)), [[2, 3, 1], [3, 1, 2]]);
  assert.equal(moveInsert(all, 2, 1), all);
  assert.equal(moveInsert(all, 5, 0), all);
});

test("what plugins say they're set to goes in the groove", () => {
  const g = make(track(1, { effects: [fx(1), fx(2)] }), track(2, { effects: [fx(3)] }));
  const next = keepSettings(g, [{ id: 1, key: 2, state: "a", touched: true }, { id: 1, key: 2, state: "b", touched: true }, { id: 3, key: 8, state: "c", touched: true }]);
  assert.deepEqual(next.tracks.map((t) => insertsOf(t).map((e) => e.state)), [["", "b"], [""]]);
  assert.equal(next.tracks[1], g.tracks[1]);
  assert.equal(keepSettings(next, [{ id: 1, key: 2, state: "b", touched: false }]), next);
  assert.equal(keepSettings(next, [{ id: 1, key: 9, state: "b", touched: false }]), next, "one that has gone since");
});

test("the engine is told what's wanted, only when that's different", () => {
  const g = make(track(1), track(2, { effects: [fx(1)] }));
  assert.deepEqual(wantedOf(g.tracks), [{ id: 2, effects: [fx(1)] }]);
  const louder = turn(g, { do: "strip", id: 2, set: { volume: 0.5, pan: 0.2 } });
  assert.ok(sameWanted(wantedOf(g.tracks), wantedOf(louder.tracks)));
  assert.ok(!sameWanted(wantedOf(g.tracks), wantedOf(turn(g, { do: "effect", id: 2, key: 1, on: false }).tracks)));
  assert.deepEqual([planOf(g, {}).wired, planOf(make(track(1)), {}).wired], [true, undefined]);
});

test("effects go along with their track", () => {
  const g = make(track(1, { effects: [fx(1)] }), track(2), track(3));
  assert.deepEqual(wantedOf(moveTracks(g, [0], 3, 0).tracks), wantedOf(g.tracks));
  const grouped = groupUp(g, [0, 1])!;
  assert.deepEqual(wantedOf(grouped.groove.tracks), wantedOf(g.tracks));
  assert.deepEqual(wantedOf(takeApart(grouped.groove, 0).tracks), wantedOf(g.tracks));
});

test("undo brings effects back, even when it leaves the mixer alone", () => {
  const was = make(track(1, { effects: [fx(1)] }));
  const now = turn(turn(was, { do: "dropEffect", id: 1, key: 1 }), { do: "strip", id: 1, set: { volume: 0.3 } });
  const back = keepLevels(was, now);
  assert.deepEqual([keys(back), back.tracks[0].volume], [[1], 0.3]);
});

test("they're saved with the groove, and read back whatever is in the file", () => {
  const g = make(track(1, { effects: [fx(1, { state: "AAEC" }), fx(4_000_000_000, { on: false })] }), track(2));
  assert.deepEqual(read(JSON.parse(write(g)))!.tracks, g.tracks);
  const odd = readInserts({ effects: [null, 3, { path: "x" }, { path: "", id: "a" }, { ...fx(5) }, { ...fx(5), state: 7, vendor: null }, { path: "y", id: "b", key: -2 }, { path: "z", id: "c", key: 2 ** 32 }] }).effects!;
  assert.deepEqual([odd.length, odd[0]], [4, fx(5)]);
  assert.equal(new Set(odd.map((e) => e.key)).size, 4, "each has a number of its own");
  assert.ok(odd.every((e) => Number.isInteger(e.key) && e.key > 0 && e.key < 2 ** 32 && !isBox(e) && typeof e.state === "string" && e.name));
  assert.deepEqual([readInserts({}), readInserts(null), readInserts({ effects: "no" }), readInserts({ effects: [] })], [{}, {}, {}, {}]);
  for (let i = 0; i < 1000; i++) assert.ok(freshKey() > 0 && freshKey() < 2 ** 32);
});

test("other windows get them without all their settings, and see a change at once", () => {
  const heavy = track(1, { effects: [fx(1, { state: "x".repeat(1000) })] });
  assert.equal(bare(heavy), bare(heavy), "it's the same each time, so it isn't drawn again");
  assert.equal(insertsOf(bare(heavy))[0].state, "");
  const none = track(2);
  assert.equal(bare(none), none);
  const board = { ...make(bare(heavy)), finding: false } as unknown as Board;
  const sent = (op: Op, n: number): Sent => ({ from: "inserts", n, op });
  const next = ahead(board, [sent({ do: "finding", on: true }, 1), sent({ do: "effect", id: 1, key: 1, on: false }, 2), sent({ do: "openEffect", id: 1, key: 1 }, 3)]);
  assert.deepEqual([next.finding, insertsOf(next.tracks[0])[0].on], [true, false]);
});

test("how many there are, in words", () => {
  assert.deepEqual([countText([]), countText([fx(1)]), countText([fx(1, { on: false })]), countText([fx(1), fx(2)]), countText([fx(1), fx(2, { on: false })])], ["No effects", "1 effect", "1 effect, turned off", "2 effects", "2 effects, 1 off"]);
});

// ---- Racks in the rack ----

const K = 2_000_000;
const chain = (n: number, effects: Item[] = [], part: Partial<Chain> = {}): Chain => ({ key: K + n, name: `Chain ${n}`, volume: 1, muted: false, effects, ...part });
const box = (n: number, ...chains: Chain[]): Box => ({ key: K + n, chains });
/** Such as "1 [2 | 3 4] 5", with a box's chains between the lines. */
const shape = (items: Item[]): string => items.map((e) => (isBox(e) ? `[${e.chains.map((c) => shape(c.effects)).join("|")}]` : e.key)).join(" ");
/** A synth with two effects, which is a rack in a rack, beside another chain, with more before and after it all. */
const nested = () => [fx(1), box(10, chain(11, [box(20, chain(21, [fx(2), fx(3), fx(4)])), fx(5)], { volume: 0.5 }), chain(12, [], { volume: 0.5 })), fx(6)];
const rack = (g: Groove, i = 0) => shape(itemsOf(g.tracks[i]));

test("racks go inside racks, and everything in them can be changed", () => {
  let g = make(track(1, { effects: nested() }), track(2));
  assert.equal(rack(g), "1 [[2 3 4] 5|] 6");
  g = turn(g, { do: "effect", id: 1, key: 3, on: false });
  assert.deepEqual(insertsOf(g.tracks[0]).map((e) => e.on), [true, true, false, true, true, true]);
  g = turn(g, { do: "addEffect", id: 1, effect: plain, chain: K + 12 });
  g = turn(g, { do: "addBox", id: 1, chain: K + 12, box: box(30, chain(31), chain(32)) });
  assert.equal(rack(g), "1 [[2 3 4] 5|7 [|]] 6");
  g = turn(g, { do: "addBox", id: 1, around: 6, box: box(40, chain(41), chain(42)) });
  g = turn(g, { do: "addChain", id: 1, key: K + 20, chain: chain(22) });
  assert.equal(rack(g), "1 [[2 3 4|] 5|7 [|]] [|6]");
  g = turn(turn(g, { do: "dropEffect", id: 1, key: K + 32 }), { do: "dropEffect", id: 1, key: K + 31 });
  assert.equal(rack(g), "1 [[2 3 4|] 5|7] [|6]", "a rack goes with its last chain");
  g = turn(g, { do: "nameBox", id: 1, key: K + 20, name: "Big synth" });
  assert.deepEqual(everyItem(itemsOf(g.tracks[0])).filter(isBox).map(nameOf), ["Side by side", "Big synth", "Side by side"]);
  assert.equal(nameOf(turn(g, { do: "nameBox", id: 1, key: K + 20, name: "" }).tracks[0].effects!.flatMap((e) => everyItem([e])).find((e) => e.key === K + 20)!), "Side by side");
  for (const op of [{ do: "addChain", id: 1, key: 3, chain: chain(60) }, { do: "addEffect", id: 1, effect: { ...plain, key: 90 }, chain: 5 }, { do: "nameBox", id: 1, key: 3, name: "x" }, { do: "chain", id: 1, key: 3, set: { volume: 0 } }] satisfies Op[]) assert.equal(rack(turn(g, op)), rack(g), `${op.do} with nowhere to go`);
});

test("things are moved in and out of racks, and on to other tracks", () => {
  const g = make(track(1, { effects: nested() }), track(2, { effects: [box(50, chain(51, [fx(8)]))] }));
  const move = (key: number, to: number, part: { chain?: number; into?: number } = {}, from = g) => turn(from, { do: "moveEffect", id: 1, key, to, ...part });
  assert.equal(rack(move(1, 1, { chain: K + 21 })), "[[2 1 3 4] 5|] 6");
  assert.equal(rack(move(3, 0)), "3 1 [[2 4] 5|] 6");
  assert.equal(rack(move(K + 20, 9, { chain: K + 12 })), "1 [5|[2 3 4]] 6");
  assert.equal(rack(move(K + 20, 1)), "1 [2 3 4] [5|] 6");
  assert.deepEqual([rack(move(K + 10, 0, { chain: K + 51, into: 2 }), 0), rack(move(K + 10, 0, { chain: K + 51, into: 2 }), 1)], ["1 6", "[[[2 3 4] 5|] 8]"]);
  assert.equal(rack(move(2, 99, { into: 2 }), 1), "[8] 2");
  for (const same of [move(K + 10, 0, { chain: K + 11 }), move(K + 10, 0, { chain: K + 21 }), move(2, 0, { chain: K + 21 }), move(2, 0, { into: 9 }), move(2, 0, { into: 2, chain: K + 12 })]) assert.equal(same, g, "it can't go inside itself, or nowhere");
});

test("folding is only for show", () => {
  const g = make(track(1, { effects: nested() }));
  const one = turn(g, { do: "foldEffect", id: 1, key: 3, folded: true });
  assert.deepEqual(insertsOf(one.tracks[0]).map((e) => !!e.folded), [false, false, true, false, false, false]);
  assert.equal(turn(one, { do: "foldEffect", id: 1, key: 3, folded: true }), one);
  const all = turn(one, { do: "foldEffect", id: 1, folded: true });
  assert.ok(everyItem(itemsOf(all.tracks[0])).every((e) => e.folded) && !isEffectOp({ do: "foldEffect", id: 1, folded: true }));
  assert.deepEqual(turn(all, { do: "foldEffect", id: 1, folded: false }), g, "nothing is left of it");
  assert.deepEqual(read(JSON.parse(write(all)))!.tracks, all.tracks, "it's still folded next time");
});

test("the engine is told where each plugin is", () => {
  const g = make(track(1, { effects: nested() }), track(2, { effects: [box(50, chain(51))] }));
  assert.deepEqual(wantedOf(g.tracks).map((w) => [w.id, w.effects.map((e) => e.key)]), [[1, [1]], [K + 21, [2, 3, 4]], [K + 20, [5]], [K + 10, [6]]]);
  assert.deepEqual([runOf(g.tracks, 5), runOf(g.tracks, 9)], [K + 20, undefined]);
  const half: [number, number] = [0.5, 0.5];
  assert.deepEqual(splitsOf(itemsOf(g.tracks[0])), [{ id: K + 10, lanes: [{ id: K + 11, gains: half, splits: [{ id: K + 20, lanes: [{ id: K + 21, gains: [1, 1] }] }] }, { id: K + 12, gains: half }] }]);
  assert.deepEqual(planOf(g, {}).mix.strips.map((s) => s.splits?.length), [1, 1]);
  assert.equal(planOf(turn(g, { do: "strip", id: 1, set: { muted: true } }), {}).mix.strips[0].splits?.length, 1, "a silent one is still wired the same");
  assert.deepEqual([rehoused(g.tracks, turn(g, { do: "moveEffect", id: 1, key: 2, to: 2, chain: K + 21 }).tracks), rehoused(g.tracks, turn(g, { do: "moveEffect", id: 1, key: 2, to: 0 }).tracks), rehoused(g.tracks, turn(g, { do: "dropEffect", id: 1, key: 2 }).tracks)], [false, true, false]);
});

test("mute and solo are only for the chains beside them", () => {
  const g = make(track(1, { effects: [box(10, chain(11, [box(20, chain(21), chain(22))]), chain(12), chain(13, [], { muted: true }))] }));
  const lanes = (now: Groove) => splitsOf(itemsOf(now.tracks[0])).map((s) => [s.lanes.map((l) => l.gains[0]), s.lanes[0].splits![0].lanes.map((l) => l.gains[0])])[0];
  assert.deepEqual(lanes(g), [[1, 1, 0], [1, 1]]);
  const solo = turn(turn(g, { do: "chain", id: 1, key: K + 12, set: { solo: true } }), { do: "chain", id: 1, key: K + 21, set: { solo: true } });
  assert.deepEqual(lanes(solo), [[0, 1, 0], [1, 0]]);
  assert.deepEqual(lanes(turn(solo, { do: "chain", id: 1, key: K + 11, set: { solo: true }, only: true })), [[1, 0, 0], [1, 0]]);
  assert.deepEqual(turn(turn(g, { do: "chain", id: 1, key: K + 12, set: { solo: true } }), { do: "chain", id: 1, key: K + 12, set: { solo: false } }), g);
  assert.deepEqual([nameOfOp({ do: "chain", id: 1, key: 5, set: { volume: 1 } }), nameOfOp({ do: "chain", id: 1, key: 5, set: { muted: true } })], ["chain 5", ""], "a slider is one thing to undo");
});

test("a plugin's settings find it wherever it has gone", () => {
  const g = make(track(1, { effects: nested() }));
  const say = (id: number, key: number) => insertsOf(keepSettings(g, [{ id, key, state: "new", touched: true }]).tracks[0]).filter((e) => e.state).map((e) => e.key);
  assert.deepEqual([say(K + 21, 3), say(1, 3), say(K + 21, 77)], [[3], [3], []]);
});

test("how a track is doing comes from all along it", () => {
  const t = track(1, { effects: nested() });
  const at = (id: number, delay: number, part = {}) => ({ id, delay, busy: false, trouble: {}, ...part });
  const shown = allShown(t, [at(1, 10), at(K + 21, 20), at(K + 20, 5), at(K + 12, 22), at(K + 10, 1, { busy: true, trouble: { 6: "gone" } }), at(9, 500)]);
  assert.deepEqual(shown, { id: 1, busy: true, delay: 36, trouble: { 6: "gone" } });
  assert.deepEqual(allShown(undefined, [at(1, 10)]), { id: 0, busy: false, delay: 0, trouble: {} });
});

test("racks are saved by themselves, and are new ones each time they're used", () => {
  const saved = writeRack(nested());
  const [a, b] = [readRack(saved)!, readRack(saved)!];
  assert.deepEqual([shape(a).replace(/\d+/g, "x"), a.length], ["x [[x x x] x|] x", 3]);
  const all = [...everyItem(a), ...everyItem(b), ...everyItem(nested())].flatMap((e) => [e.key, ...(isBox(e) ? e.chains.map((c) => c.key) : [])]);
  assert.equal(new Set(all).size, all.length);
  assert.equal(nameOf(asOne(a, "Dirty")), "Dirty");
  assert.equal(asOne(a.slice(0, 1), "Dirty"), a[0]);
  assert.equal(shape(putItems([fx(1)], [asOne([fx(2), fx(3)], "Dirty")])), "1 [2 3]");
  assert.deepEqual([readRack("{}"), readRack("no"), readRack('{"items":[]}'), readRack("null")], [null, null, null, null]);
});

test("odd racks in a file are made sense of", () => {
  const odd = readInserts({ effects: [{ chains: [] }, { chains: "no" }, { chains: [null, 4] }, { key: K, chains: [{ key: K, volume: 9, effects: [fx(1), { key: K, chains: [{ volume: "x", muted: 1 }] }] }, { key: 7, name: 3, volume: -1 }] }] }).effects!;
  assert.deepEqual([shape(odd), odd.length], ["[1 []|]", 1]);
  const chains = (odd[0] as Box).chains;
  assert.deepEqual(chains.map((c) => [c.name, c.volume, c.muted]), [["Chain 1", 2, false], ["Chain 2", 0, false]]);
  const all = everyItem(odd).flatMap((e) => [e.key, ...(isBox(e) ? e.chains.map((c) => c.key) : [])]);
  assert.ok(new Set(all).size === all.length && chains[1].key > 1_000_000, "none of them can be taken for a track");
  let deep: unknown = { chains: [{ effects: [fx(1)] }] };
  for (let i = 0; i < 60; i++) deep = { chains: [{ effects: [deep] }] };
  assert.ok(everyItem(readInserts({ effects: [deep] }).effects!).length <= 31);
});

test("a rack that's off lets the plain sound through, and is as it was when it's on again", () => {
  const g = make(track(1, { effects: nested() }));
  const off = turn(g, { do: "effect", id: 1, key: K + 10, on: false });
  assert.deepEqual(wantedOf(off.tracks).flatMap((w) => w.effects.map((e) => [e.key, e.on])), [[1, true], [2, false], [3, false], [4, false], [5, false], [6, true]]);
  assert.ok(sameWanted(wantedOf(off.tracks), wantedOf(off.tracks)), "it's the same each time, so nothing is told twice");
  const gains = (s: ReturnType<typeof splitsOf>): unknown => s.map((b) => b.lanes.map((l) => [l.gains[0], ...(l.splits ? [gains(l.splits)] : [])]));
  assert.deepEqual(gains(splitsOf(itemsOf(off.tracks[0]))), [[[1, [[[1]]]], [0]]]);
  assert.deepEqual(turn(off, { do: "effect", id: 1, key: K + 10, on: true }).tracks, g.tracks);
  assert.equal(turn(g, { do: "effect", id: 1, key: K + 10, on: true }), g);
  const inner = turn(g, { do: "effect", id: 1, key: K + 20, on: false });
  assert.deepEqual(wantedOf(inner.tracks).flatMap((w) => w.effects).filter((e) => !e.on).map((e) => e.key), [2, 3, 4], "only what's in it");
});

test("things are added at a place, and synths still come first", () => {
  const g = make(track(1, { effects: nested() }));
  const add = (at: number, part = {}) => rack(turn(g, { do: "addEffect", id: 1, effect: plain, at, ...part }));
  assert.deepEqual([add(1), add(0), add(1, { chain: K + 21 }), add(99)], ["1 7 [[2 3 4] 5|] 6", "7 1 [[2 3 4] 5|] 6", "1 [[2 7 3 4] 5|] 6", "1 [[2 3 4] 5|] 6 7"]);
  assert.equal(rack(turn(g, { do: "addBox", id: 1, at: 1, box: box(30, chain(31)) })), "1 [] [[2 3 4] 5|] 6");
  assert.equal(rack(turn(make(track(1, { effects: [fx(8, { synth: true }), fx(1)] })), { do: "addEffect", id: 1, effect: plain, at: 0 })), "8 7 1");
});

test("the chain, the page and the knobs that show are kept", () => {
  let g = make(track(1, { effects: nested() }));
  const first = () => itemsOf(g.tracks[0])[1] as Box;
  assert.equal(chainOf(first()).key, K + 11);
  g = turn(g, { do: "chainShown", id: 1, key: K + 12 });
  assert.equal(chainOf(first()).key, K + 12);
  assert.equal(turn(g, { do: "chainShown", id: 1, key: K + 12 }), g);
  g = turn(turn(g, { do: "page", id: 1, key: 1, page: "Filter 1" }), { do: "knobs", id: 1, key: 1, knobs: [4, 0xffff_ffff] });
  assert.deepEqual(read(JSON.parse(write(g)))!.tracks, g.tracks);
  assert.deepEqual(insertsOf(bare(g.tracks[0]))[0].knobs, [4, 0xffff_ffff]);
  const again = readRack(writeRack(itemsOf(g.tracks[0])))!;
  assert.equal(chainOf(again[1] as Box).name, "Chain 12", "a saved rack shows the same one");
  assert.equal(chainOf(itemsOf(turn(g, { do: "dropEffect", id: 1, key: K + 12 }).tracks[0])[1] as Box).key, K + 11, "or another, if that's gone");
  assert.equal(chainOf(itemsOf(turn(g, { do: "addChain", id: 1, key: K + 10, chain: chain(13) }).tracks[0])[1] as Box).key, K + 13);
  g = turn(g, { do: "knobs", id: 1, key: 1, knobs: [] });
  assert.equal("knobs" in insertsOf(g.tracks[0])[0], false);
  const odd = readInserts({ effects: [{ ...fx(1), knobs: [1, "2", -3, 1.5, 1, null], page: 7 }, { ...fx(2), knobs: "no" }, { ...box(9, chain(8)), shows: 3, off: "yes" }] }).effects!;
  assert.deepEqual([odd[0], odd[1], odd[2]], [{ ...fx(1), knobs: [1] }, fx(2), box(9, chain(8))]);
});
