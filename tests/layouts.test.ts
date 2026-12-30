import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AREAS, areaFor, fold, isShowing, isTaken, keepNamed, pageOf, SAMPLERS, saveAs, settle, SUGGESTIONS, windowsOf, type Area, type Showing } from "../src/layouts.ts";
import { bigness, nextZoom, WINDOWS, WRITING, ZOOMS } from "../src/bigness.ts";
import { LOOK } from "../src/look.ts";

const normal: Showing = { page: null, turntables: true, folded: [], big: null };

test("the keys go back to the decks when the area in use goes away", () => {
  assert.equal(settle("songs", normal).active, "songs");
  assert.equal(settle("songs", { ...normal, page: "sampler" }).active, "decks"); // after a grab
  assert.equal(settle("queue", { ...normal, folded: ["right"] }).active, "decks");
  assert.equal(settle("turntables", { ...normal, turntables: false }).active, "decks");
});

test("only the area with the window to itself can be in use, and the buttons at the top", () => {
  const big: Showing = { ...normal, page: "bands", big: "bands" };
  assert.deepEqual(settle("bands", big), { big: "bands", active: "bands" });
  assert.deepEqual(settle("queue", big), { big: "bands", active: "decks" });
  assert.deepEqual(settle("decks", big), { big: "bands", active: "decks" });
});

test("an area that isn't there can't fill the window", () => {
  assert.equal(settle("eq", { ...normal, folded: ["left"], big: "eq" }).big, null);
  assert.equal(settle("songs", { ...normal, page: "options", big: "songs" }).big, null);
  assert.equal(settle("turntables", { ...normal, page: "online", big: "turntables" }).big, null);
});

test("the sampler, the studio with its panels and the effects are never in the main window", () => {
  const apart = (Object.keys(AREAS) as Area[]).filter((area) => AREAS[area].apart);
  assert.deepEqual(apart.sort(), ["effects", "inserts", "master", "mixer", "sampler", "studio", "transport"]);
  assert.deepEqual(apart.filter((area) => AREAS[area].within === "studio"), ["inserts", "master", "mixer", "transport"]);
  for (const area of apart) {
    assert.ok(AREAS[area].pops && !AREAS[area].grows && !AREAS[area].panel, area);
    // One from before, when they could be in the main window.
    const old = windowsOf({ name: "Old", page: pageOf(area), big: area, sizes: {} });
    assert.deepEqual(old, { page: null, big: null, opens: area });
    assert.deepEqual(windowsOf({ name: "Old", page: pageOf(area), sizes: {}, out: ["queue"] }).out, ["queue", area]);
  }
  assert.deepEqual(windowsOf({ name: "Sound", page: "bands", big: "bands", sizes: {}, out: [] }), { page: "bands", big: "bands", out: [], opens: null });
  assert.deepEqual(windowsOf({ name: "Gone", page: "shortcuts" as never, sizes: {} }), { page: null, big: null, opens: null });
});

test("panels fold and unfold one at a time", () => {
  assert.deepEqual(fold(["left"], "right"), ["left", "right"]);
  assert.deepEqual(fold(["left", "right"], "left"), ["right"]);
});

test("a saved layout is what was showing, and the same name takes its place", () => {
  const mine = saveAs("Party", { page: "bands", turntables: true, folded: ["left"], big: "bands" }, { wave: 200 });
  assert.deepEqual(mine, { name: "Party", page: "bands", turntables: true, big: "bands", folded: ["left"], sizes: { wave: 200 } });
  const other = saveAs("Quiet", normal, {}, LOOK);
  assert.ok(!("big" in other) && !("look" in other), "how the sampler looks is only kept if it's open");
  const all = keepNamed(keepNamed([], mine), other);
  assert.ok(isTaken("PARTY", all) && !isTaken("Part", all));
  assert.deepEqual(keepNamed(all, { ...other, name: "party" }).map((l) => [l.name, l.page]), [["party", null], ["Quiet", null]]);
});

test("every suggested layout shows what it's for", () => {
  for (const s of [...SUGGESTIONS, ...SAMPLERS]) {
    const { page, big, opens } = windowsOf(s);
    const showing: Showing = { page, turntables: s.turntables ?? false, folded: s.folded ?? [], big };
    if (s.big) assert.ok(AREAS[s.big].grows && settle(s.big, showing).big === s.big, s.name);
    assert.ok(isShowing((page ?? "songs") as Area, showing), s.name);
    assert.equal(opens ?? null, s.page === "sampler" || s.page === "studio" ? s.page : null, s.name);
  }
});

test("each area that can have a window of its own is known to the engine, and allowed to do things", () => {
  const pops = (Object.keys(AREAS) as Area[]).filter((area) => AREAS[area].pops).sort();
  const engine = readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
  const names = [...engine.match(/const AREAS[^=]*= \[([^;]*)\];/)![1].matchAll(/^\s*\("(\w+)"/gm)].map((m) => m[1]);
  assert.deepEqual(names.sort(), pops);
  const allowed = JSON.parse(readFileSync(new URL("../src-tauri/capabilities/areas.json", import.meta.url), "utf8"));
  assert.deepEqual(allowed.windows.sort(), pops);
});

test("a window is only for an area if that can have one", () => {
  assert.equal(areaFor("sampler"), "sampler");
  for (const label of ["main", "visuals", "maths", "songs", "toString"]) assert.equal(areaFor(label), null, label);
  assert.equal(pageOf("studio"), "studio");
  assert.equal(pageOf("queue"), null);
});

test("three screens has the DJ here, and the sampler and studio on the others", () => {
  const three = windowsOf(SUGGESTIONS.find((s) => s.name === "Three screens")!);
  assert.deepEqual([three.page, three.out], [null, ["sampler", "studio"]]);
  for (const { out = [], page } of SUGGESTIONS) assert.ok(out.every((area) => AREAS[area].pops && pageOf(area) !== page));
});

test("a saved layout remembers the windows, and how a sampler in its own one looks", () => {
  const saved = saveAs("Desk", normal, {}, LOOK, { out: ["sampler"], visuals: true });
  assert.deepEqual([saved.out, saved.visuals, saved.look], [["sampler"], true, LOOK]);
});

test("the writing goes by the sizes that the windows really have", () => {
  const engine = readFileSync(new URL("../src-tauri/src/main.rs", import.meta.url), "utf8");
  const pair = String.raw`\(([\d.]+), ([\d.]+)\)`;
  const areas = [...engine.matchAll(new RegExp(String.raw`^\s*\("(\w+)", "[\w ]+", ${pair}, ${pair}\)`, "gm"))];
  const real = Object.fromEntries(areas.map(([, name, a, b, c, d]) => [name, { usual: [+a, +b], least: [+c, +d] }]));
  const [main] = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8")).app.windows;
  assert.deepEqual(WINDOWS, { main: { usual: [main.width, main.height], least: [main.minWidth, main.minHeight] }, ...real });
});

test("the writing grows with the window, and always leaves enough room", () => {
  const [laptop, tv] = [{ width: 1320, height: 700 }, { width: 3300, height: 1950 }];
  assert.equal(bigness("sampler", laptop, WRITING), 1);
  assert.equal(bigness("sampler", tv, WRITING), 1.75);
  assert.equal(bigness("sampler", tv, { ...WRITING, grow: 0 }), 1);
  assert.equal(bigness("sampler", tv, { ...WRITING, grow: 1 }), 2.25);
  const own = { own: true, grow: 1, size: 2 };
  assert.equal(bigness("sampler", tv, own), 2);
  assert.equal(bigness("sampler", { width: 1180, height: 860 }, { ...own, size: 0.8 }), 0.8);
  for (const [label, { least }] of Object.entries(WINDOWS)) {
    for (const [width, height] of [least, [1400, 760], [3840, 2080]]) {
      if (width < least[0] || height < least[1]) continue;
      for (const writing of [WRITING, own, { ...own, own: false }]) {
        const size = bigness(label, { width, height }, writing);
        assert.ok(width / size >= least[0] - 1 && height / size >= least[1] - 1, `${label} ${width}x${height} at ${size}`);
      }
    }
  }
});

test("every window of ours may use its own buttons, as none has a bar from Windows", () => {
  for (const file of ["default", "areas", "maths", "visuals"]) {
    const { permissions } = JSON.parse(readFileSync(new URL(`../src-tauri/capabilities/${file}.json`, import.meta.url), "utf8"));
    for (const may of ["close", "minimize", "toggle-maximize", "start-dragging"]) assert.ok(permissions.includes(`core:window:allow-${may}`), `${file} ${may}`);
  }
  assert.equal(JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8")).app.windows[0].decorations, false);
});

test("zooming goes a step at a time, stops at what fits, and always comes straight back", () => {
  const laptop = { width: 1536, height: 816 };
  assert.equal(nextZoom("main", laptop, WRITING, 1, 1), 1.1);
  assert.equal(nextZoom("main", laptop, WRITING, 1, -1), 0.9);
  for (const label of Object.keys(WINDOWS)) {
    for (const room of [laptop, { width: 3840, height: 2080 }]) {
      for (const way of [1, -1] as const) {
        let zoom = 1;
        for (let i = 0; i < 20; i++) zoom = nextZoom(label, room, WRITING, zoom, way);
        const end = bigness(label, room, WRITING, zoom);
        assert.equal(nextZoom(label, room, WRITING, zoom, way), zoom); // no more to go
        const back = nextZoom(label, room, WRITING, zoom, way === 1 ? -1 : 1);
        if (zoom !== 1) assert.ok((end - bigness(label, room, WRITING, back)) * way > 0, `${label} ${zoom} ${back}`);
        const [w, h] = WINDOWS[label].least;
        assert.ok(way < 0 || (room.width / end >= w - 1 && room.height / end >= h - 1), `${label} at ${end}`);
      }
    }
  }
  assert.ok(ZOOMS.includes(1));
});
