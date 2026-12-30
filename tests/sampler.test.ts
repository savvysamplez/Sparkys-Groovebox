import assert from "node:assert/strict";
import test from "node:test";
import { addCut, cutOfPad, cutOfWork, cutsOnPads, evenCuts, fillPads, freePads, isFree, numberPads, padOf, PADS, padExtras, piecesOf, plainPad, unfillPads, WHOLE } from "../src/chops.ts";
import type { Edit, Pad } from "../src/engine.ts";
import { colourOf, controlsOf, LOOK, SIXTEEN, withControls } from "../src/look.ts";
import { notTaken, songName, withBpm } from "../src/named.ts";
import { LETTERS, makeHands, padOfKey } from "../src/press.ts";

const edit: Edit = { from: 2, to: 6, reverse: false, speed: 1, fade: 0 };
const empty = (): (Pad | null)[] => Array(PADS).fill(null);

test("pieces are where they'll be in the finished sample", () => {
  // The cut at 1 second is outside the part that's kept, and the one at 5.99 leaves next to nothing.
  const pieces = piecesOf(edit, [4, 3, 1, 5.99]);
  assert.deepEqual(pieces.map((p) => [p.number, p.from, p.to, ...p.part]), [[1, 2, 3, 0, 1], [2, 3, 4, 1, 2], [3, 4, 6, 2, 4]]);
  assert.deepEqual(piecesOf(edit, []).map((p) => p.part), [[0, 4]]);
  // Backwards and at half the speed, the last piece is heard first.
  const back = piecesOf({ ...edit, reverse: true, speed: 0.5 }, [3]);
  assert.deepEqual(back.map((p) => [p.number, p.from, p.to, ...p.part]), [[1, 3, 6, 0, 6], [2, 2, 3, 6, 8]]);
});

test("even parts are even, and never too short", () => {
  assert.deepEqual(evenCuts(edit, 4), [3, 4, 5]);
  assert.deepEqual(evenCuts({ ...edit, to: 2.12 }, 16).length, 1);
  const short = { ...edit, from: 0, to: 0.4 };
  assert.equal(piecesOf(short, evenCuts(short, 8)).length, 8);
  assert.deepEqual(evenCuts({ ...edit, to: 2.01 }, 4), []);
});

test("undoing a fill leaves what was put on the pads since", () => {
  const [own, kept, later] = [plainPad("own"), { ...plainPad("kept"), keep: true }, plainPad("later")];
  const before = [own, kept, null, null];
  const { pads } = fillPads(before, "a", piecesOf(edit, [3, 4]));
  assert.deepEqual(unfillPads(pads, before, "a"), before);
  const [first, , third, fourth] = pads;
  assert.ok(first?.part && third?.part && fourth?.part);
  const changed = [first, { ...kept, pitch: 3 }, later, { ...fourth, keep: true }];
  assert.deepEqual(unfillPads(changed, before, "a"), [own, { ...kept, pitch: 3 }, later, changed[3]]);
});

test("pieces are numbered again when the sample is turned round", () => {
  const { pads } = fillPads([null, { ...plainPad("kept"), keep: true }, null], "a", piecesOf(edit, [3, 4, 5]));
  // The file has them the other way round now, and the last two never had a pad.
  const turned = pads.map((p) => (p?.part ? { ...p, part: [4 - p.part[1], 4 - p.part[0]] as [number, number] } : p));
  const now = numberPads(turned, "a", piecesOf({ ...edit, reverse: true }, [3, 4, 5]));
  assert.deepEqual(now.map((p) => p?.piece), [4, null, 3]);
});

test("cuts by hand go in order, and only where they fit", () => {
  assert.deepEqual(addCut(edit, [4], 3), [3, 4]);
  assert.match(addCut(edit, [4], 4.01) as string, /already/);
  assert.match(addCut(edit, [], 1) as string, /outside/);
  assert.match(addCut(edit, evenCuts(edit, 16), 2.1) as string, /16 pieces/);
});

test("filling leaves kept pads alone, and clears old pieces", () => {
  const pads = empty();
  pads[1] = { ...plainPad("voice.wav"), keep: true };
  pads[2] = { ...plainPad("old.wav"), part: [0, 1], pitch: 3 };
  pads[5] = { ...plainPad("old.wav"), part: [1, 2] };
  pads[7] = plainPad("whole.wav");
  assert.equal(freePads(pads), 15);
  const pieces = piecesOf(edit, [3, 4]);
  const { pads: now, first, used } = fillPads(pads, "new.wav", pieces);
  assert.deepEqual([first, used], [0, 3]);
  assert.deepEqual(now.map((p) => p && [p.path, p.piece]).slice(0, 8), [["new.wav", 1], ["voice.wav", null], ["new.wav", 2], ["new.wav", 3], null, null, null, ["whole.wav", null]]);
  assert.equal(now[2]!.pitch, 0, "a new piece starts plain");
  assert.equal(padOf(now, "new.wav", pieces[2]), 3, "its colour is its pad's");
  assert.equal(padOf(now, "other.wav", pieces[2]), 2);
  assert.deepEqual(cutsOnPads(now, "new.wav"), [1, 2, 4]);
  assert.equal(fillPads(empty(), "new.wav", piecesOf({ ...edit, to: 60 }, evenCuts({ ...edit, to: 60 }, 20))).used, 16);
});

test("every pad has a colour of its own, that black can be read on", () => {
  const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  assert.equal(new Set(SIXTEEN).size, PADS);
  SIXTEEN.forEach((a, i) => {
    const [r, g, b] = parts(a);
    assert.ok(0.299 * r + 0.587 * g + 0.114 * b > 130, a);
    for (const other of SIXTEEN.slice(i + 1)) assert.ok(Math.hypot(...parts(a).map((x, k) => x - parts(other)[k])) > 45, `${a} and ${other}`);
  });
  assert.equal(colourOf("red", 3), colourOf("red", 9));
});

test("each plan keeps its own knobs or sliders", () => {
  assert.equal(controlsOf(LOOK), "sliders");
  const look = withControls(LOOK, "knobs");
  assert.equal(controlsOf(look), "knobs");
  assert.equal(controlsOf({ ...look, plan: "padsFirst" }), "sliders");
  assert.equal(controlsOf({ ...look, plan: "hardware" }), "knobs");
});

test("the letters play all the pads, and only when they're on", () => {
  assert.equal(new Set(LETTERS).size, PADS);
  assert.deepEqual(["KeyQ", "KeyI", "KeyA", "KeyK"].map((code) => padOfKey(code, 1, true)), [1, 8, 9, 16]);
  for (const code of ["KeyO", "KeyL", "KeyZ", "Space", "Digit9"]) assert.equal(padOfKey(code, 0, true), null, code);
  assert.equal(padOfKey("KeyQ", 0, false), null);
  assert.deepEqual([padOfKey("Digit1", 0, true), padOfKey("Numpad8", 1, false)], [1, 16], "the numbers go by the bank");
});

test("a pad is always let go, after it was pressed", async () => {
  const log: string[] = [];
  let arrive = () => {};
  let number = 0;
  const hands = makeHands({
    press: (pad) => new Promise<number | null>((done) => (arrive = () => (log.push(`press ${pad}`), done(pad === 5 ? null : ++number)))),
    release: async (pad, press) => void log.push(`release ${pad} ${press}`),
  });
  const settle = () => new Promise((done) => setTimeout(done));
  hands.down("Digit1", 9);
  hands.up("Digit1"); // before the press has got there
  await settle();
  assert.deepEqual(log, []);
  arrive();
  await settle();
  assert.deepEqual(log, ["press 9", "release 9 1"]);
  hands.down("Digit2", 2), arrive();
  hands.down("mouse", 2), arrive();
  hands.up("mouse");
  hands.up("mouse");
  await settle();
  assert.ok(!log.some((l) => l.startsWith("release 2")), "the key still holds it");
  hands.allUp(); // the window lost the focus
  await settle();
  assert.deepEqual(log.filter((l) => l.startsWith("release 2")), ["release 2 3"], "that lets go of the later press too");
  hands.down("Digit5", 5), arrive();
  hands.up("Digit5");
  await settle();
  assert.ok(!log.includes("release 5 null"), "it plays to its end");
});

test("a pad goes to the studio as part of its file", () => {
  assert.equal(cutOfPad(plainPad("a.flac")), undefined);
  assert.deepEqual(cutOfPad({ ...plainPad("a.flac"), part: [1, 2], volume: 0.5 }), { from: 1, to: 2, reverse: false, speed: 1, fade: 0, gain: 0.5 });
  assert.deepEqual(cutOfPad({ ...plainPad("a.flac"), reverse: true }), { from: 0, to: WHOLE, reverse: true, speed: 1, fade: 0, gain: 1 });
  assert.deepEqual([padExtras(plainPad("a")), padExtras({ ...plainPad("a"), pitch: 2 })], [false, true]);
});

test("what's open in the sampler plays from its own file, unless it has to be saved", () => {
  const whole = { edit: { ...edit, from: 0, to: 10 }, gain: 1 };
  assert.equal(cutOfWork(null, edit, 1), null, "it was only grabbed");
  assert.equal(cutOfWork(whole, { ...whole.edit }, 1), undefined, "it's just the file");
  const changed = { from: 2, to: 6, reverse: true, speed: 1.2, fade: 0.5 };
  assert.deepEqual(cutOfWork(whole, changed, 0.8), { ...changed, gain: 0.8 });
  // It was saved from 2 to 6, so the file starts at 2.
  const saved = { edit, gain: 1 };
  assert.deepEqual(cutOfWork(saved, { ...edit, from: 3 }, 1), { ...edit, from: 1, to: 4, gain: 1 });
  assert.equal(cutOfWork(saved, { ...edit, from: 1 }, 1), null, "that isn't in the file");
  assert.equal(cutOfWork({ edit: changed, gain: 1 }, { ...changed, speed: 1 }, 1), null, "the file has the old speed in it");
});

test("filling can be kept to the empty pads, or to one bank", () => {
  const own = plainPad("own");
  const old = { ...plainPad("a"), part: [0, 1] as [number, number], piece: 1 };
  const pads = [own, old, null, { ...own, keep: true }, null, ...Array(11).fill(null)];
  const pieces = piecesOf(edit, [3, 4]);
  // Its own old pieces go, so filling twice doesn't use twice as many.
  const { pads: now, first, used } = fillPads(pads, "a", pieces, { on: "empty" });
  assert.deepEqual([first, used], [1, 3]);
  assert.deepEqual([now[0], now[3]], [pads[0], pads[3]]);
  assert.deepEqual(now.map((p) => p?.piece ?? 0).slice(0, 6), [0, 1, 2, 0, 3, 0]);
  assert.deepEqual(unfillPads(now, pads, "a"), pads);
  assert.equal(freePads(pads, "empty", 0, "a"), 14);
  assert.equal(freePads(pads, "empty", 0, "b"), 13);
  const second = fillPads(pads, "a", pieces, { on: "bank", bank: 1 });
  assert.equal(second.first, 8);
  assert.deepEqual(second.pads.slice(0, 8), pads.slice(0, 8));
  assert.equal(freePads(pads, "bank", 0), 7);
  assert.ok(isFree(own, 0) && !isFree({ ...own, keep: true }, 0));
});

test("new pads start the way they're wanted", () => {
  const start = { hold: true, repeat: "round" as const, volume: 0.8 };
  assert.deepEqual(plainPad("a", start), { ...plainPad("a"), ...start });
  const { pads } = fillPads(empty(), "a", piecesOf(edit, [3]), { start });
  assert.deepEqual(pads[1], { ...plainPad("a", start), part: [1, 4], piece: 2 });
});

test("samples can be named after the song and the time", () => {
  const at = new Date(2026, 11, 30, 21, 5).getTime();
  assert.equal(songName("Blue Monday", at), "Blue Monday 21-05");
  assert.equal(songName("", at), "Grab 21-05");
  assert.equal(songName(undefined, undefined), "");
  assert.equal(withBpm("Loop", 123.6), "Loop 124 BPM");
  assert.equal(withBpm("Loop 124 BPM", 124), "Loop 124 BPM");
  assert.equal(withBpm("Loop", null), "Loop");
  assert.ok(withBpm("x".repeat(60), 124).length <= 60 && songName("y".repeat(90), at).length <= 60);
  assert.equal(notTaken("Loop", ["loop", "Loop 2"]), "Loop 3");
  assert.equal(notTaken("Loop", ["Other"]), "Loop");
});
