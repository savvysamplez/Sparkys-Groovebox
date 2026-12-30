import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isEffectOp, nameOfOp, turn, type Op } from "../src/desk.ts";
import { read, write, type Groove, type Track } from "../src/groove.ts";
import { isMover, itemsOf, pluginsIn, readRack, wantedOf, writeRack, type Box, type Insert, type Item } from "../src/inserts.ts";
import { amountOf, amountText, BEATS, finishedOf, heightAt, levelAt, marksOf, moversIn, movesOf, nearest, placeIn, rangeOf, reachOf, SHAPES, tidyMoves, tonesOf, withMove, type Move, type Mover } from "../src/movers.ts";

const fx = (key: number): Insert => ({ key, name: `Plugin ${key}`, vendor: "Someone", path: `C:/plugins/${key}.vst3`, id: String(key), on: true, state: "" });
const move = (key: number, knob = 0, amount = 0.2, part: Partial<Move> = {}): Move => ({ key, knob, name: `Knob ${knob}`, amount, ...part });
const wave = (key: number, moves: Move[] = [], part: Partial<Mover> = {}): Mover => ({ key, moves, wave: { shape: "smooth", every: 1 }, ...part });
const knob = (key: number, moves: Move[] = [], part: Partial<Mover> = {}): Mover => ({ key, moves, at: 0.5, ...part });
const box = (key: number, ...chains: Item[][]): Box => ({ key, chains: chains.map((effects, i) => ({ key: key + 1 + i, effects, volume: 1 })) });
const make = (...lists: Item[][]): Groove => ({ bpm: 120, looped: true, tracks: lists.map((effects, i): Track => ({ volume: 1, muted: false, id: i + 1, effects })), clips: [] });
const one = (g: Groove, key: number) => moversIn(itemsOf(g.tracks[0])).find((m) => m.key === key)!;

test("the shapes are the ones that the engine has", () => {
  const rust = readFileSync(new URL("../src-tauri/player/src/moves.rs", import.meta.url), "utf8");
  const names = rust.match(/enum Shape \{([^}]*)\}/)![1].replace(/\/\/.*/g, "").match(/[A-Z]\w+/g)!.map((n) => n.toLowerCase());
  assert.deepEqual(names.sort(), SHAPES.map(([s]) => s).sort());
  for (const [shape] of SHAPES) {
    const all = Array.from({ length: 1000 }, (_, i) => heightAt(shape, i / 1000));
    assert.ok(Math.max(...all) > 0.99 && Math.min(...all) < -0.99 && all.every((n) => Math.abs(n) <= 1), shape);
  }
});

test("where a wave is, and how far it takes a knob", () => {
  assert.equal(placeIn({ shape: "smooth", every: 4 }, 5, 0), 0.25);
  assert.equal(placeIn({ shape: "smooth", every: 4, free: true }, 5, 2), 0.5);
  assert.equal(levelAt({ wave: { shape: "falling", every: 1, free: true, up: true } }, 9.5, 3.25), 0.75, "as in moves.rs");
  assert.equal(levelAt(knob(1), 3, 3), 0.5);
  assert.deepEqual([rangeOf(wave(1), 0.25, 0.5), rangeOf(wave(1), 0.25, 0.9), rangeOf(knob(1), -0.25, 0.5)], [[0.25, 0.75], [0.65, 1], [0.25, 0.5]]);
  assert.deepEqual([amountText(wave(1), 0.2), amountText(wave(1), -0.2), amountText(knob(1), 0.2), amountText(knob(1), -0.2), amountText(knob(1), 0)], ["±20", "∓20", "+20", "−20", "0"]);
  assert.deepEqual([amountOf(0.12345), amountOf(-4), nearest(BEATS, 3)], [0.12, -1, 4]);
});

test("they're added, joined to knobs, muted and taken away", () => {
  let g = turn(make([fx(1), fx(2)]), { do: "addMover", id: 1, mover: wave(9) });
  assert.deepEqual(itemsOf(g.tracks[0]).map((e) => e.key), [1, 2, 9]);
  g = turn(g, { do: "move", id: 1, key: 9, move: move(1, 7) });
  assert.deepEqual(one(g, 9).moves, [move(1, 7)]);
  g = turn(g, { do: "move", id: 1, key: 9, move: move(1, 7, -0.4) });
  assert.deepEqual(one(g, 9).moves, [move(1, 7, -0.4)], "a knob is only there once");
  assert.equal(turn(g, { do: "move", id: 1, key: 9, move: move(1, 7, -0.4) }), g, "nothing new, nothing to undo");
  g = turn(g, { do: "muteMove", id: 1, key: 9, of: 1, knob: 7, muted: true });
  assert.deepEqual([one(g, 9).moves[0].muted, movesOf(g.tracks)], [true, []]);
  g = turn(turn(g, { do: "mover", id: 1, key: 9, set: { wave: { shape: "square", every: 0.5 } } }), { do: "muteMove", id: 1, key: 9, of: 1, knob: 7, muted: false });
  assert.deepEqual(movesOf(g.tracks), [{ id: 1, moves: [{ key: 1, knob: 7, by: [{ amount: -0.4, how: { kind: "wave", shape: "square", every: 0.5 } }] }] }]);
  assert.deepEqual(movesOf(turn(g, { do: "effect", id: 1, key: 9, on: false }).tracks), [], "turned off");
  assert.equal(movesOf(turn(g, { do: "foldEffect", id: 1, key: 9, folded: true }).tracks).length, 1, "folded, it still works");
  assert.deepEqual(one(turn(g, { do: "dropMove", id: 1, key: 9, of: 1, knob: 7 }), 9).moves, []);
  assert.deepEqual(one(turn(g, { do: "dropEffect", id: 1, key: 1 }), 9).moves, [], "it goes with its plugin");
  assert.deepEqual(movesOf(turn(g, { do: "dropEffect", id: 1, key: 9 }).tracks), []);
});

test("turning one is a single thing to undo, and joining each knob is its own", () => {
  const ops: Op[] = [{ do: "move", id: 1, key: 9, move: move(1, 7) }, { do: "mover", id: 1, key: 9, set: { at: 0.4 } }];
  assert.ok(ops.every(isEffectOp) && ops.every((op) => nameOfOp(op) !== ""));
  assert.equal(nameOfOp(ops[0]), nameOfOp({ do: "move", id: 1, key: 9, move: move(1, 7, 0.9) }));
  assert.notEqual(nameOfOp(ops[0]), nameOfOp({ do: "move", id: 1, key: 9, move: move(1, 8) }));
});

test("they reach their own row and the racks inside it, and no further", () => {
  const items: Item[] = [fx(1), box(10, [fx(2), wave(8, [move(2), move(1)])], [box(20, [fx(3)])]), knob(9, [move(1), move(3)])];
  assert.deepEqual([[...reachOf(items, 9)].sort(), [...reachOf(items, 8)]], [[1, 2, 3], [2]]);
  const tidy = tidyMoves(items);
  assert.deepEqual(moversIn(tidy).map((m) => m.moves.map((x) => x.key)), [[2], [1, 3]]);
  assert.equal(tidyMoves(tidy), tidy);
  const sent = movesOf(make(tidy).tracks);
  assert.deepEqual(sent.map((m) => [m.id, m.moves.map((x) => x.key)]), [[1, [1]], [11, [2]], [21, [3]]], "by where the plugins are");
  const places = new Set(wantedOf(make(tidy).tracks).map((w) => w.id));
  assert.ok(sent.every((m) => places.has(m.id)), "the engine has all those places");
  assert.deepEqual(finishedOf(make(tidy).tracks).filter((w) => w.moves?.length).map((w) => w.id).sort(), [1, 11, 21]);
});

test("a plugin and a mover can be moved about, and lose what's out of reach", () => {
  const g = make([fx(1), box(10, [fx(2)]), wave(9, [move(1), move(2)])]);
  assert.equal(one(turn(g, { do: "moveEffect", id: 1, key: 9, to: 0 }), 9).moves.length, 2);
  assert.deepEqual(one(turn(g, { do: "moveEffect", id: 1, key: 9, chain: 11, to: 0 }), 9).moves.map((m) => m.key), [2]);
});

test("a knob can have several, and each has a colour of its own", () => {
  const items: Item[] = [fx(1), wave(7, [move(1)]), wave(8, [move(1)], { off: true }), knob(9, [move(1, 0, -0.3)])];
  assert.deepEqual(marksOf(items).get(1)!.get(0)!.map((m) => [m.mover.key, m.on]), [[7, true], [8, false], [9, true]]);
  assert.equal(new Set(tonesOf(items).values()).size, 3);
  assert.deepEqual(movesOf(make(items).tracks)[0].moves[0].by.map((b) => b.how.kind), ["wave", "still"]);
  assert.equal(withMove(items[1] as Mover, move(1)), items[1]);
});

test("they're kept in a groove and a saved rack, and a copy moves its own plugins", () => {
  const list: Item[] = [fx(1), box(10, [fx(2)]), wave(9, [move(1, 3), move(2, 4, -0.5, { muted: true })], { name: "Wobble", folded: true })];
  const back = itemsOf(read(JSON.parse(write(make(list))))!.tracks[0]);
  const names = (items: Item[]) => moversIn(items).map((m) => m.moves.map((x) => [pluginsIn(items).find((p) => p.key === x.key)?.name, x.knob, x.amount, !!x.muted]));
  assert.deepEqual([moversIn(back)[0].name, names(back)], ["Wobble", names(list)]);
  const again = readRack(writeRack(list))!;
  assert.deepEqual(names(again), names(list));
  assert.ok(pluginsIn(again).every((p) => p.key !== 1 && p.key !== 2), "with new keys, so that it can go beside the first");
  // Two tracks in a groove file that have the same keys, as after copying one by hand.
  const twice = JSON.parse(write(make(list, list)));
  assert.deepEqual(read(twice)!.tracks.map((t) => names(itemsOf(t))), [names(list), names(list)]);
});

test("an odd file does no harm", () => {
  const text = write(make([fx(1), wave(9, [move(1)])]));
  const with9 = (part: object) => {
    const data = JSON.parse(text);
    const track = data.tracks[0];
    track.effects = track.effects.map((e: { moves?: unknown }) => (e.moves ? { ...e, ...part } : e));
    return itemsOf(read(data)!.tracks[0]).filter(isMover)[0];
  };
  assert.deepEqual(with9({ wave: { shape: "wobbly", every: "often", free: 1 } }).wave, { shape: "smooth", every: 1 });
  assert.deepEqual(with9({ moves: [null, 4, { key: 77, knob: 1, amount: 1 }, { key: "a" }] }).moves, []);
  assert.deepEqual([with9({ wave: null, at: 40 }).at, with9({ wave: null }).wave], [1, undefined]);
});
