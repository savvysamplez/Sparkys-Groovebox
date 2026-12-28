// Checks the visuals that are made in the app. Run with: pnpm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { BOTH_WAYS, EFFECTS, FOLLOWS, FRACTALS, LINES, MIRRORS, PLACES, SHAPES, SLIDERS, STARTS, canTakeOut, madeBy, mixIn, randomName, readLook, surprise, takeOut, writeMilk, type Look } from "../src/create.ts";
import { convertMilk } from "../src/milk.ts";

const start = STARTS.Kaleidoscope;
const picture = "pic_my_logo_640x480_1a2b3c4d";

test("every starting look and every choice can be drawn", async () => {
  const looks: Look[] = [
    ...Object.values(STARTS),
    ...LINES.map((line) => ({ ...start, line })),
    ...SHAPES.map((shape) => ({ ...start, shape })),
    ...SHAPES.map((shape2) => ({ ...start, shape2 })),
    ...MIRRORS.map((mirror) => ({ ...start, mirror })),
    ...FRACTALS.map((fractalKind) => ({ ...start, fractal: 0.8, fractalKind })),
    ...FRACTALS.flatMap((fractalKind) => FRACTALS.map((fractalKind2) => ({ ...start, fractal: 0.8, fractalKind, fractalKind2 }))),
    ...EFFECTS.map((effect) => ({ ...start, [effect]: 0.6 })),
    ...FOLLOWS.map((all) => ({ ...start, bass: all, mids: all, treble: all })),
    ...PLACES.flatMap((picturePlace) => [0, 6].map((mirror) => ({ ...start, picture, picturePlace, mirror }) as Look)),
    ...[0, 1].map((end) => ({ ...start, ...Object.fromEntries(SLIDERS.map((s) => [s, end === 0 && BOTH_WAYS.has(s) ? -1 : end])) })),
  ];
  for (const look of looks) {
    const milk = writeMilk(look);
    assert.doesNotMatch(milk, /NaN|undefined|Infinity|\de[+-]/);
    const preset = await convertMilk(milk);
    assert.match(preset.comp, /shader_body/);
    const uses = `${preset.warp}${preset.comp}`.includes(`uniform sampler2D sampler_${picture};`);
    assert.equal(uses, look.picture !== "");
    assert.ok(Object.values(preset.baseVals).every(Number.isFinite), "the saved look got into the settings");
  }
});

test("lines of code are numbered with no gaps, as Milkdrop stops at the first", () => {
  for (const look of [...Object.values(STARTS), { ...start, picture }, { ...start, bass: "nothing", mids: "nothing", treble: "nothing" } as Look]) {
    const next = new Map<string, number>();
    for (const [, name, number] of writeMilk(look).matchAll(/^((?:per_frame|per_pixel|warp|comp)_|(?:shape|wave)_\d_per_(?:frame|point))(\d+)=/gm)) {
      assert.equal(Number(number), (next.get(name) ?? 0) + 1, name);
      next.set(name, Number(number));
    }
    assert.ok(next.size >= 2);
  }
});

test("starting looks can be added together, and each one shows", () => {
  const names = Object.keys(STARTS);
  for (const a of names) {
    for (const b of names) {
      if (a === b) continue;
      const both = mixIn(STARTS[a], b);
      assert.notDeepEqual(both, STARTS[a], `${b} did nothing to ${a}`);
      assert.deepEqual(both.colours, STARTS[a].colours);
      for (const c of names) assert.deepEqual(readLook(writeMilk(mixIn(both, c))), mixIn(both, c));
    }
  }
  const three = mixIn(mixIn(STARTS.Kaleidoscope, "Stars"), "Rings");
  assert.deepEqual([three.mirror, three.shape, three.shape2, three.stars], [6, "triangle", "circle", 0.6]);
});

test("any effects can be merged, and each one changes what's drawn", () => {
  const seen = new Set([writeMilk(start).replace(/^\/\/.*$/gm, "")]);
  for (const a of EFFECTS) for (const b of EFFECTS) if (a <= b) seen.add(writeMilk({ ...start, [a]: 0.6, [b]: 0.6 }).replace(/^\/\/.*$/gm, ""));
  assert.equal(seen.size, 1 + (EFFECTS.length * (EFFECTS.length + 1)) / 2);
  // Visuals from before there were effects have none.
  const old = JSON.stringify(Object.fromEntries(Object.entries(start).filter(([name]) => !name.startsWith("fractal") && !EFFECTS.includes(name as never))));
  assert.deepEqual(readLook(`// Sparkys Groovebox look: ${old}`), start);
});

test("a saved look comes back the same", () => {
  let look = start;
  for (let i = 0; i < 300; i++) {
    look = surprise(look);
    assert.deepEqual(readLook(writeMilk(look)), look);
    assert.ok(look.line !== "none" || look.shape !== "none" || look.stars > 0, "nothing would be drawn");
  }
});

test("files that have been changed by hand can't do any harm", () => {
  assert.equal(readLook("[preset00]\nzoom=1"), null);
  assert.equal(readLook("// Sparkys Groovebox look: {oops"), null);
  assert.equal(readLook("// Sparkys Groovebox look: null"), null);
  for (const bad of ["pic_x;} evil_1x1_1a2b3c4d", "../logo", "pic_logo_0x5_1a2b3c4d", "main", 5]) {
    assert.equal(readLook(`// Sparkys Groovebox look: ${JSON.stringify({ picture: bad })}`)!.picture, "");
  }
  const odd = readLook('// Sparkys Groovebox look: {"zoom":99,"spin":"fast","line":"toString","mirror":3,"colours":["red","#fff","x);evil("]}')!;
  assert.equal(odd.zoom, 1);
  assert.equal(odd.spin, 0);
  assert.equal(odd.line, "line");
  assert.equal(odd.mirror, 0);
  assert.ok(odd.colours.every((c) => /^#[0-9a-f]{6}$/.test(c)));
});

test("the user's picture stays through changes, and comes back when it's opened again", () => {
  const look: Look = { ...start, picture, picturePlace: "onTop", pictureSize: 0.3 };
  assert.deepEqual(readLook(writeMilk(look)), look);
  for (const next of [surprise(look), mixIn(look, "Stars")]) {
    assert.deepEqual([next.picture, next.picturePlace, next.pictureSize], [picture, "onTop", 0.3]);
  }
});

test("a visual says who made it", async () => {
  assert.equal(madeBy(writeMilk(start)), "");
  for (const [typed, kept] of [["Zoë & Sam", "Zoë & Sam"], ["  two\r\nzoom=9  ", "two zoom=9"], ["x".repeat(90), "x".repeat(60)], [" ", ""]]) {
    const milk = writeMilk(start, typed);
    assert.equal(madeBy(milk), kept);
    assert.deepEqual(readLook(milk), start);
    assert.deepEqual(await convertMilk(milk), await convertMilk(writeMilk(start)));
  }
});

test("random names are never already taken", () => {
  const names: string[] = [];
  for (let i = 0; i < 3000; i++) names.push(randomName(names));
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 3000);
  assert.ok(names.every((n) => /^[A-Za-z]+ [A-Za-z]+( \d+)?$/.test(n) && n.length < 40));
});

test("a look that was added can be taken out again", () => {
  const names = Object.keys(STARTS);
  for (const a of names) {
    assert.ok(!canTakeOut(STARTS[a], [a], a), "the only one has to stay");
    for (const b of names.filter((n) => n !== a)) {
      const two = mixIn(STARTS[a], b);
      assert.deepEqual(takeOut(two, STARTS[a], [a, b], b), { look: STARTS[a], start: STARTS[a], from: [a] });
      assert.deepEqual(takeOut(two, STARTS[a], [a, b], a), { look: STARTS[b], start: STARTS[b], from: [b] });
      for (const c of names.filter((n) => n !== a && n !== b)) {
        assert.deepEqual(takeOut(mixIn(two, c), STARTS[a], [a, b, c], b).look, mixIn(STARTS[a], c));
      }
    }
  }
  // The user's own changes stay, unless they're to something that only it brought.
  const changed: Look = { ...mixIn(STARTS.Tunnel, "Planet"), globe: 0.9, spin: -0.5, picture, bass: "effects", colours: ["#111111", "#222222", "#333333"] };
  const { look } = takeOut(changed, STARTS.Tunnel, ["Tunnel", "Planet"], "Planet");
  assert.deepEqual(look, { ...STARTS.Tunnel, spin: -0.5, picture, colours: changed.colours });
  // One added to a saved visual or a lesson leaves that as it was.
  const saved: Look = { ...STARTS.Lava, spin: 0.7 };
  assert.ok(canTakeOut(saved, ["Stars"], "Stars"));
  assert.deepEqual(takeOut(mixIn(saved, "Stars"), saved, ["Stars"], "Stars").look, saved);
  assert.deepEqual(takeOut(mixIn(saved, "Stars"), saved, ["Draw a line", "Stars"], "Stars"), { look: saved, start: saved, from: ["Draw a line"] });
});
