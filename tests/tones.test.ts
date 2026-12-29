import assert from "node:assert/strict";
import test from "node:test";
import { SIXTEEN } from "../src/look.ts";
import { giveTones, readTones, renamed, toneOf, withTone } from "../src/tones.ts";

const path = (name: string) => `C:\\Groovebox\\My Samples\\Drums\\${name}.wav`;

test("each sample gets a colour of its own until they run out", () => {
  const names = Array.from({ length: 20 }, (_, i) => path(`s${i}`));
  const tones = giveTones({}, names);
  assert.equal(new Set(names.slice(0, 16).map((n) => toneOf(tones, n))).size, 16);
  assert.ok(names.every((n) => toneOf(tones, n)! < SIXTEEN.length));
  assert.equal(giveTones(tones, names), tones, "nothing new");
  assert.equal(toneOf(giveTones(tones, [path("new")]), names[3]), toneOf(tones, names[3]), "the others keep theirs");
});

test("a colour stays when the folder moves, or the sample is renamed", () => {
  const tones = withTone({}, path("Kick"), 5);
  assert.equal(toneOf(tones, "D:/Else/My Samples/drums/kick.wav"), 5);
  assert.equal(toneOf(renamed(tones, path("Kick"), path("Boom")), path("Boom")), 5);
  assert.equal(renamed(tones, path("Gone"), path("Boom")), tones);
});

test("nonsense that was kept is left out", () => {
  assert.deepEqual(readTones('{"a":3,"b":99,"c":"x","d":-1,"e":1.5}'), { a: 3 });
  for (const text of [null, "", "nope", "null", "5"]) assert.deepEqual(readTones(text), {});
});
