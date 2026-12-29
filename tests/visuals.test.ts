import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN, OURS } from "../src/builtIn.ts";

type Visual = { name: string; preset: { baseVals: object; shapes: unknown[]; waves: unknown[]; frame_eqs_eel: string; warp: string; comp: string } };
const folder = new URL("../src/visuals/", import.meta.url);
const sets = BUILT_IN.map((b) => ({ ...b, all: JSON.parse(readFileSync(new URL(`${b.id}.json`, folder), "utf8")) as Visual[] }));

test("the list of categories matches the visuals that are there", () => {
  assert.deepEqual(readdirSync(folder).sort(), BUILT_IN.map((b) => `${b.id}.json`).sort());
  for (const set of sets) assert.equal(set.all.length, set.count, set.name);
  assert.deepEqual(OURS.map((id) => sets.find((s) => s.id === id)!.count), [110, 20]);
});

test("every built-in visual has all its parts, and a name of its own", () => {
  const names = new Set<string>();
  for (const { all } of sets)
    for (const { name, preset } of all) {
      assert.ok(name && !names.has(name.toLowerCase()), name);
      names.add(name.toLowerCase());
      assert.ok(preset.baseVals && preset.shapes.length === 4 && preset.waves.length === 4, name);
      for (const part of ["frame_eqs_eel", "warp", "comp"] as const) assert.equal(typeof preset[part], "string", name);
    }
});
