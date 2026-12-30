import assert from "node:assert/strict";
import test from "node:test";
import type { FoundEffect } from "../src/engine.ts";
import { countOf, makerOf, sortOut, typeOf } from "../src/plugins.ts";

const on = (day: number, hour = 12) => new Date(2026, 10, day, hour).getTime();
const make = (name: string, vendor: string, kinds: string[], added: number): FoundEffect => ({ name, vendor, kinds, added, path: name, id: name });
const found = [
  make("Squash", "Beta", ["Fx", "Dynamics"], on(18, 9)),
  make("Echo", "Alpha", ["Fx", "Delay"], on(20)),
  make("Band 10", "Beta", ["audio-effect", "equalizer"], on(18, 15)),
  make("Band 2", "Beta", ["Fx", "EQ"], on(18, 8)),
  make("Mystery", "", ["Fx"], 0),
];
const all = { search: "", type: "", maker: "" };
const names = (groups: ReturnType<typeof sortOut>) => groups.map((g) => `${g.heading}: ${g.plugins.map((p) => p.name).join(", ")}`);

test("plugins go under the type they say they are, in either format's words", () => {
  assert.equal(typeOf({ kinds: ["audio-effect", "stereo", "compressor"] }), "Dynamics");
  assert.equal(typeOf({ kinds: ["Fx", "Pitch Shift"] }), "Pitch");
  assert.deepEqual([["Instrument", "Synth"], ["Instrument"], ["Instrument", "Drum"], ["instrument", "sampler"]].map((kinds) => typeOf({ kinds })), ["Synths", "Synths", "Drums", "Samplers"]);
  assert.equal(typeOf({ kinds: [] }), "Other");
  assert.deepEqual(names(sortOut(found, all, { by: "type", flipped: false })), ["Delay, reverb and space: Echo", "Dynamics: Squash", "EQ: Band 2, Band 10", "Other: Mystery"]);
});

test("they can go under who made them, or the day they were added", () => {
  assert.deepEqual(names(sortOut(found, all, { by: "maker", flipped: false })), ["Alpha: Echo", "Beta: Band 2, Band 10, Squash", "Other: Mystery"]);
  assert.deepEqual(names(sortOut(found, all, { by: "newest", flipped: false })), ["20 November 2026: Echo", "18 November 2026: Band 2, Band 10, Squash", "Earlier: Mystery"]);
});

test("the whole list can be turned upside down", () => {
  assert.deepEqual(names(sortOut(found, all, { by: "maker", flipped: true })), ["Other: Mystery", "Beta: Squash, Band 10, Band 2", "Alpha: Echo"]);
});

test("the type, maker and search work together", () => {
  assert.deepEqual(names(sortOut(found, { search: "10", type: "EQ", maker: "Beta" }, { by: "type", flipped: false })), ["EQ: Band 10"]);
  assert.deepEqual(names(sortOut(found, { search: "reverb", type: "", maker: "" }, { by: "maker", flipped: false })), ["Alpha: Echo"]);
  assert.deepEqual(sortOut(found, { ...all, type: "EQ", maker: "Alpha" }, { by: "type", flipped: false }), []);
  assert.deepEqual(countOf(found, makerOf), [["Alpha", 1], ["Beta", 3], ["Other", 1]]);
});
