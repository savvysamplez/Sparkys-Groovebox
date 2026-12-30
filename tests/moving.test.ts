import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILT_IN } from "../src/builtIn.ts";
import { ahead, bag, follow, Hits, kept, lit, pushed, type Light } from "../src/moving.ts";
import { kindsOn, PLAIN_SETTINGS, SETTINGS, settingsFrom, type SettingId } from "../src/settings.ts";
import { startWith } from "../src/using.ts";

test("the picture can follow the sound from a moment ago", () => {
  const at = (n: number) => ({ at: n, sound: new Uint8Array([n]) });
  const heard = [at(10), at(20), at(30), at(40)];
  assert.equal(ahead(heard, 5), null);
  assert.equal(ahead(heard, 34)![0], 30);
  assert.deepEqual(heard.map((h) => h.at), [30, 40]);
  assert.equal(ahead(heard, 99)![0], 40);
  assert.equal(ahead([], 99), null);
});

test("every visual comes up before any comes round again", () => {
  const all = ["a", "b", "c", "d"];
  assert.deepEqual(bag(all, null, false, () => 1).reverse(), ["a", "b", "c", "d"]);
  assert.deepEqual(bag(all, "b", false, () => 1).reverse(), ["c", "d", "a", "b"]);
  assert.deepEqual(bag(all, "b", true, () => 1).sort(), ["a", "c", "d"]);
  assert.deepEqual(bag(["a"], "a", true, () => 1), ["a"]);
  const many = Array.from({ length: 30 }, (_, i) => String(i));
  for (let i = 0; i < 200; i++) {
    const out = bag(many, null, true, (one) => (Number(one) < 3 ? 4 : 1));
    assert.equal(out.length, 39);
    assert.equal(out.filter((one) => one === "1").length, 4);
    assert.ok(out.every((one, at) => one !== out[at + 1]), out.join());
  }
});

test("kinds can be left out, but never all of them", () => {
  const ids = BUILT_IN.map((b) => b.id);
  assert.deepEqual(kindsOn(PLAIN_SETTINGS, ids), ids);
  assert.deepEqual(kindsOn(settingsFrom({ kindDancer: false }), ids), ids.filter((id) => id !== "dancer"));
  const kinds = Object.keys(SETTINGS).filter((id) => id.startsWith("kind")) as SettingId[];
  assert.deepEqual(kinds.map((id) => SETTINGS[id].name), BUILT_IN.map((b) => b.name));
  assert.deepEqual(kinds.map((id) => id.slice(4).toLowerCase()), ids);
  assert.deepEqual(kindsOn(settingsFrom(Object.fromEntries(kinds.map((id) => [id, false]))), ids), ids);
});

test("a steady picture keeps its brightness and a flash doesn’t", () => {
  let light: Light | null = null;
  for (let i = 0; i < 120; i++) light = lit(light, 0.8, 1 / 60);
  assert.equal(kept(light!, 0.8), 1);
  let most = 0;
  for (let i = 0; i < 240; i++) {
    const now = Math.floor(i / 3) % 2;
    light = lit(light, now, 1 / 60);
    if (i > 120) most = Math.max(most, now * kept(light, now));
  }
  assert.ok(most < 0.45, String(most));
});

test("a drum is a hit, and a long note isn’t", () => {
  const hits = new Hits();
  let count = 0;
  for (let i = 0; i < 300; i++) {
    hits.hear(i % 30 === 0 ? 2.4 : 0.7, 1 / 60);
    if (hits.hit) count++;
  }
  assert.equal(count, 10);
  for (let i = 0; i < 60; i++) hits.hear(1.3, 1 / 60);
  assert.equal(hits.hit, false);
});

test("how hard they hit changes the levels, and as they come nothing does", () => {
  assert.equal(pushed(2, 1.5), 2.5);
  assert.equal(pushed(0.2, 2), 0);
  assert.equal(pushed(3, 0), 1);
  const drawn = {
    audio: { timeArrayL: new Int8Array([100, -20]), timeArrayR: new Int8Array([0, 10]) },
    audioLevels: { val: new Float32Array(3), att: new Float32Array(3), updateAudioLevels() { this.val.set([2, 2, 2]); this.att.set([0.5, 1, 1.5]); } },
  };
  follow(drawn);
  drawn.audioLevels.updateAudioLevels();
  assert.deepEqual([...drawn.audioLevels.val, ...drawn.audio.timeArrayL], [2, 2, 2, 100, -20]);
  startWith({ viHit: 1.5, viTreble: 0 });
  drawn.audioLevels.updateAudioLevels();
  assert.deepEqual([...drawn.audioLevels.val], [2.5, 2.5, 1]);
  assert.deepEqual([...drawn.audioLevels.att], [0.25, 1, 1]);
  assert.deepEqual([...drawn.audio.timeArrayL], [127, -30]);
  startWith({});
});
