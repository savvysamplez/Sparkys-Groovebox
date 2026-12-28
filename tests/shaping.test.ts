import assert from "node:assert/strict";
import { test } from "node:test";
import { isUsing, LOUDEST, presetOf, pull, STANDARD, standard, use } from "../src/shaping.ts";

const flat = Array<number>(18).fill(0);
const sound = { volume: 1, muted: false, eq: [1, 2, 3, 4, 5], bands: flat, many: false };

test("a slider moves alone, or takes the ones around it along", () => {
  assert.deepEqual(pull(flat, 5, 8, "one"), flat.with(5, 8));
  const near = pull(flat, 5, 8, "near");
  assert.deepEqual(near.slice(1, 10), [0, 0, 1, 5, 8, 5, 1, 0, 0]);
  const wide = pull(flat, 5, -8, "wide");
  assert.ok(wide[5] === -8 && wide[4] === wide[6] && wide.slice(5, 11).every((g, i, all) => i === 0 || g >= all[i - 1]) && wide[7] < near[7] * -1);
  assert.equal(wide[17], 0);
});

test("bringing it back puts the others back, and none go past the end", () => {
  const start = flat.map((_, i) => (i % 5) - 2).with(4, 11);
  assert.deepEqual(pull(start, 5, start[5], "wide"), start);
  const up = pull(start, 5, LOUDEST, "wide");
  assert.ok(up.every((g) => Math.abs(g) <= LOUDEST) && up[4] === LOUDEST);
  assert.ok(pull(flat, 0, 6, "near")[1] > 0 && pull(flat, 17, 6, "near")[16] > 0);
});

test("settings fit either set of bands, and leave the other alone", () => {
  for (const { name, gains } of STANDARD) assert.ok(gains.length === 18 && gains.every((g) => Math.abs(g) <= 6), name);
  const five = use(sound, standard(STANDARD[0].gains, false));
  assert.deepEqual([five.eq, five.many], [[6, 3, 0, 0, 0], false]);
  const all = use(sound, standard(STANDARD[0].gains, true));
  assert.deepEqual([all.bands, all.eq, all.many], [STANDARD[0].gains, sound.eq, true]);
  const mine = presetOf("Mine", all);
  assert.ok(isUsing(all, mine) && !isUsing(sound, mine) && isUsing(use(sound, mine), mine));
});
