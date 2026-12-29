import assert from "node:assert/strict";
import test from "node:test";
import { AREAS, fold, isShowing, isTaken, keepNamed, SAMPLERS, saveAs, settle, SUGGESTIONS, type Area, type Showing } from "../src/layouts.ts";
import { LOOK } from "../src/look.ts";

const normal: Showing = { page: null, turntables: true, folded: [], big: null };

test("the keys go back to the decks when the area in use goes away", () => {
  assert.equal(settle("songs", normal).active, "songs");
  assert.equal(settle("songs", { ...normal, page: "sampler" }).active, "decks"); // after a grab
  assert.equal(settle("queue", { ...normal, folded: ["right"] }).active, "decks");
  assert.equal(settle("turntables", { ...normal, turntables: false }).active, "decks");
});

test("only the area with the window to itself can be in use, and the buttons at the top", () => {
  const big: Showing = { ...normal, page: "sampler", big: "sampler" };
  assert.deepEqual(settle("sampler", big), { big: "sampler", active: "sampler" });
  assert.deepEqual(settle("queue", big), { big: "sampler", active: "decks" });
  assert.deepEqual(settle("decks", big), { big: "sampler", active: "decks" });
});

test("an area that isn't there can't fill the window", () => {
  assert.equal(settle("eq", { ...normal, folded: ["left"], big: "eq" }).big, null);
  assert.equal(settle("songs", { ...normal, page: "options", big: "songs" }).big, null);
  assert.equal(settle("turntables", { ...normal, page: "online", big: "turntables" }).big, null);
});

test("panels fold and unfold one at a time", () => {
  assert.deepEqual(fold(["left"], "right"), ["left", "right"]);
  assert.deepEqual(fold(["left", "right"], "left"), ["right"]);
});

test("a saved layout is what was showing, and the same name takes its place", () => {
  const mine = saveAs("Party", { page: "sampler", turntables: true, folded: ["left"], big: "sampler" }, { wave: 200 });
  assert.deepEqual(mine, { name: "Party", page: "sampler", turntables: true, big: "sampler", folded: ["left"], sizes: { wave: 200 } });
  const other = saveAs("Quiet", normal, {}, LOOK);
  assert.ok(!("big" in other) && !("look" in other), "how the sampler looks is only kept if it's showing");
  assert.equal(saveAs("Pads", { ...normal, page: "sampler" }, {}, LOOK).look, LOOK);
  const all = keepNamed(keepNamed([], mine), other);
  assert.ok(isTaken("PARTY", all) && !isTaken("Part", all));
  assert.deepEqual(keepNamed(all, { ...other, name: "party" }).map((l) => [l.name, l.page]), [["party", null], ["Quiet", null]]);
});

test("every suggested layout shows what it's for", () => {
  for (const s of [...SUGGESTIONS, ...SAMPLERS]) {
    const showing: Showing = { page: s.page, turntables: s.turntables ?? false, folded: s.folded ?? [], big: s.big ?? null };
    if (s.big) assert.ok(AREAS[s.big].grows && settle(s.big, showing).big === s.big, s.name);
    assert.ok(isShowing((s.page ?? "songs") as Area, showing), s.name);
  }
});
