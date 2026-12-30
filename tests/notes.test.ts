import assert from "node:assert/strict";
import test from "node:test";
import { turn, type Op } from "../src/desk.ts";
import { read, worthKeeping, write, type Groove, type Track } from "../src/groove.ts";
import { countText, freshBox, insertsOf, isBox, itemsOf, moveInsert, readRack, synthsFirst, wantedOf, writeRack, type Insert, type Item } from "../src/inserts.ts";
import { HIGHEST, keyDoes, LOWEST, makeFingers, noteName, rangeName, shifted, synthPlaces } from "../src/notes.ts";

const fx = (key: number, part: Partial<Insert> = {}): Insert => ({ key, name: `Plugin ${key}`, vendor: "", path: `C:/${key}.vst3`, id: String(key), on: true, state: "", ...part });
const synth = (key: number, part: Partial<Insert> = {}) => fx(key, { synth: true, ...part });
const make = (...effects: Item[]): Groove => ({ bpm: 120, looped: true, tracks: [{ volume: 1, muted: false, id: 1, ...(effects.length > 0 && { effects }) }], clips: [] });
const shape = (items: Item[]): unknown[] => items.map((e) => (isBox(e) ? e.chains.map((c) => shape(c.effects)) : e.key));
const at = (g: Groove) => shape(itemsOf(g.tracks[0]));
const add = (key: number, chain?: number): Op => {
  const { state: _, ...effect } = synth(key);
  return { do: "addSynth", id: 1, effect, beside: freshBox(0.5, "", ""), ...(chain && { chain }) };
};

test("all four rows play, as two pianos", () => {
  const notes = (codes: string[]) => codes.map((c) => (keyDoes(c, 48) as { note: number }).note - 48);
  assert.deepEqual(notes(["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"]), [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]);
  assert.deepEqual(notes(["KeyS", "KeyD", "KeyG", "KeyH", "KeyJ", "KeyL", "Semicolon"]), [1, 3, 6, 8, 10, 13, 15]);
  assert.deepEqual(notes(["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "BracketLeft", "BracketRight"]), [12, 14, 16, 17, 19, 21, 23, 24, 26, 28, 29, 31]);
  assert.deepEqual(notes(["Digit2", "Digit3", "Digit5", "Digit6", "Digit7", "Digit9", "Digit0"]), [13, 15, 18, 20, 22, 25, 27]);
  // Every other key of the four rows is kept from the shortcuts, and nothing else is.
  for (const code of ["KeyA", "KeyF", "KeyK", "Digit1", "Digit4", "Digit8", "Quote", "Backquote"]) assert.equal(keyDoes(code, 48), "nothing");
  for (const code of ["Space", "Enter", "Delete", "ArrowUp", "Escape", "Tab", "CapsLock", "F2", "ShiftLeft", "Numpad4", ""]) assert.equal(keyDoes(code, 48), null);
});

test("+ and - go up and down an octave, as far as there are notes", () => {
  assert.deepEqual(["Equal", "NumpadAdd", "Minus", "NumpadSubtract"].map((c) => keyDoes(c, 48)), [{ octave: 1 }, { octave: 1 }, { octave: -1 }, { octave: -1 }]);
  assert.deepEqual([shifted(48, 1), shifted(48, -1), shifted(LOWEST, -1), shifted(HIGHEST, 1)], [60, 36, LOWEST, HIGHEST]);
  assert.deepEqual(keyDoes("BracketRight", HIGHEST), { note: 127 });
  assert.deepEqual([noteName(60), noteName(61), noteName(0), rangeName(48)], ["C3", "C♯3", "C-2", "C2 to G4"]);
});

test("each note is let go of once, after it was pressed", async () => {
  const sent: string[] = [];
  let count = 0;
  let first = () => {};
  const fingers = makeFingers((note, loud) => (sent.push(`${note} ${loud}`), ++count === 1 ? new Promise<void>((done) => (first = done)) : Promise.resolve()));
  const settle = () => new Promise((done) => setTimeout(done));
  fingers.down("KeyZ", 60, 0.8);
  fingers.up("KeyZ");
  fingers.down("KeyX", 62, 0.8);
  await settle();
  assert.deepEqual(sent, ["60 0.8", "62 0.8"], "it waits for its own note, and others don't");
  first();
  await settle();
  assert.deepEqual(sent.splice(0), ["60 0.8", "62 0.8", "60 0"]);
  // Two keys on one note, as the pianos overlap, and an octave up while one is held.
  fingers.down("KeyQ", 62, 0.8);
  fingers.up("KeyX");
  fingers.up("KeyX");
  await settle();
  assert.deepEqual(sent.splice(0), ["62 0.8"]);
  fingers.down("KeyZ", 72, 0.8);
  fingers.allUp();
  await settle();
  assert.deepEqual(sent.splice(0).sort(), ["62 0", "72 0", "72 0.8"]);
});

test("a synth goes before the effects, and a second one beside it", () => {
  let g = turn(make(fx(1), fx(2)), add(3));
  assert.deepEqual(at(g), [3, 1, 2]);
  assert.equal(turn(g, add(3)), g);
  assert.deepEqual(synthPlaces(g.tracks[0]), [1]);
  g = turn(turn(g, add(4)), add(5));
  assert.deepEqual(at(g), [[[3], [4], [5]], 1, 2]);
  const [box] = itemsOf(g.tracks[0]);
  assert.ok(isBox(box));
  assert.deepEqual(box.chains.map((c) => [c.name, c.volume]), [["Plugin 3", 0.5], ["Plugin 4", 0.5], ["Plugin 5", 0.5]]);
  assert.deepEqual(synthPlaces(g.tracks[0]), box.chains.map((c) => c.key), "they all play");
  g = turn(g, { do: "effect", id: 1, key: 4, on: false });
  assert.deepEqual(synthPlaces(g.tracks[0]), [box.chains[0].key, box.chains[2].key]);
  // In a chain it's the same.
  const rack = freshBox(1, "Chain 1");
  g = turn(turn(make(fx(1)), { do: "addBox", id: 1, box: rack }), { do: "addEffect", id: 1, effect: fx(2), chain: rack.chains[0].key });
  assert.deepEqual(at(turn(g, add(3, rack.chains[0].key))), [1, [[3, 2]]]);
  assert.deepEqual([synthPlaces(undefined), synthPlaces(make().tracks[0]), synthPlaces(make(fx(1)).tracks[0])], [[], [], []]);
});

test("nothing can be put before a synth in its row", () => {
  const all = [synth(1), fx(2), fx(3)];
  assert.equal(synthsFirst(all), all);
  assert.equal(moveInsert(all, 2, 0), all);
  assert.equal(moveInsert(all, 1, 2), all);
  assert.deepEqual(shape(moveInsert(all, 3, 0)), [1, 3, 2]);
  const box = freshBox(1, "Chain 1");
  // A box starts a new row, and once that's gone there's just one.
  const g = make(fx(1), box, synth(2), fx(3));
  assert.deepEqual(at(g), [1, [[]], 2, 3]);
  assert.deepEqual(synthPlaces(g.tracks[0]), [box.key]);
  assert.deepEqual(at(turn(g, { do: "dropEffect", id: 1, key: box.key })), [2, 1, 3]);
  assert.deepEqual(shape(synthsFirst([synth(1), fx(3), synth(2)])), [1, 3, 2], "the first keeps its place");
});

test("synths are saved as synths, and the engine is told", () => {
  const g = make(synth(1, { state: "abc" }), fx(2));
  const again = read(JSON.parse(write(g)))!;
  assert.deepEqual(insertsOf(again.tracks[0] as Track).map((e) => !!e.synth), [true, false]);
  assert.deepEqual([make(), make(synth(1))].map(worthKeeping), [false, true], "it can be saved with no samples");
  assert.deepEqual(wantedOf(again.tracks)[0].effects.map((e) => e.synth), [true, undefined]);
  assert.deepEqual(readRack(writeRack(itemsOf(g.tracks[0])))!.map((e) => !isBox(e) && !!e.synth), [true, false]);
  assert.deepEqual([countText([synth(1)]), countText([synth(1), fx(2)]), countText([synth(1), synth(3), fx(2, { on: false })])], ["1 synth", "1 synth and 1 effect", "2 synths and 1 effect, 1 off"]);
});
