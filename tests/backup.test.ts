import assert from "node:assert/strict";
import test from "node:test";
import { PLAIN_KEYS } from "../src/actions.ts";
import { fromText, toText } from "../src/backup.ts";
import type { Pads, Sound, View } from "../src/engine.ts";
import { everythingBack, optionList, PLAIN_SWITCHES, type Now } from "../src/optionList.ts";

const sound: Sound = { volume: 0.4, muted: true, eq: [1, 0, 0, 0, -2], bands: Array(18).fill(0), many: true };
const view: View = { list: 4, source: 4, sort: null, songList: 4, speakers: { id: "x", name: "TV" }, base: { path: "g", name: "G", category: "" }, stay: 60, set: { brake: 1 }, layout: { sizes: { left: 300 }, folded: ["right"] }, keys: { set: "reaper", mine: { grab: ["G"] } }, sites: [{ name: "Mine", address: "https://example.com" }] };

test("a file of options has the options, and nothing that's about this PC or its songs", () => {
  const text = toText(view, { ...PLAIN_SWITCHES, shuffle: true, after: "stop" }, sound);
  const back = fromText(text, PLAIN_SWITCHES)!;
  assert.deepEqual(back.view, { stay: 60, set: { brake: 1 }, layout: view.layout, keys: view.keys, sites: view.sites });
  const { afterList: _, ...rest } = PLAIN_SWITCHES;
  assert.deepEqual(back.switches, { ...rest, shuffle: true, after: "stop" });
  assert.deepEqual(back.sound, { eq: sound.eq, bands: sound.bands, many: true });
});

test("a list to go on to stays behind, as it may not be there", () => {
  assert.equal(fromText(toText(view, { ...PLAIN_SWITCHES, after: "list", afterList: 4 }, sound), PLAIN_SWITCHES)!.switches.after, undefined);
});

test("other files, and wrong things in one, are left out", () => {
  for (const text of ["", "nope", "[]", "null", "{}", '{"groovebox":"theme"}']) assert.equal(fromText(text, PLAIN_SWITCHES), null, text);
  const odd = { groovebox: "settings", view: { stay: "long", list: 3, layout: {}, writing: { own: 1 }, sites: [{}], theme: { silly: true }, __proto__x: 1 }, switches: { shuffle: "yes", style: "loud", maxChange: 4 }, sound: { eq: [1], bands: Array(18).fill(900), volume: 1 } };
  assert.deepEqual(fromText(JSON.stringify(odd), PLAIN_SWITCHES), { view: {}, switches: { maxChange: 4 }, sound: {} });
});

test("putting every option back leaves none changed, and keeps what was saved", () => {
  const pads: Pads = { pads: [], volume: 0.5, onBeat: false, alone: true, matchTempo: true };
  const now = {
    view: { ...view, keys: { ...view.keys!, saved: [{ name: "Old", set: "groovebox" as const, mine: {} }] }, names: false, reach: "wide" as const, turntables: true, writing: { own: true, grow: 0.7, size: 1.2 }, set: { brake: 1, knobDrag: "round" as const, stBar: 3, colKey: true } },
    keys: { set: "reaper" as const, mine: { grab: ["G"] }, saved: [{ name: "Old", set: "groovebox" as const, mine: {} }] },
    switches: { ...PLAIN_SWITCHES, shuffle: true, bars: 8, after: "stop" as const }, lists: [], grooves: [], speakers: [], many: true, pads, marked: 0,
    progress: { paused: false, keys: 0, total: 0 } as unknown as Now["progress"], cable: { on: true, apps: [] }, watch: "all" as const, watches: [{ value: "all" as const, name: "All" }],
  };
  const back = everythingBack(now);
  assert.deepEqual([back.view.set, back.many, back.cable, back.paused, back.switches], [{}, false, false, true, PLAIN_SWITCHES]);
  // Through JSON, as that's how it's kept.
  assert.deepEqual(JSON.parse(JSON.stringify(back.view.keys)), { ...PLAIN_KEYS, saved: now.keys.saved });
  assert.deepEqual([back.view.sites, back.view.layout?.sizes], [undefined, { left: 300 }]);
  const after = optionList({ ...now, view: { ...now.view, ...back.view }, keys: back.view.keys!, switches: back.switches!, many: false, pads: { ...pads, ...back.pads }, cable: { on: false, apps: [] }, progress: { ...now.progress, paused: true }, change: () => {}, onSwitches: () => {}, does: {} as Now["does"] });
  assert.deepEqual(after.flatMap((t) => t.sections.flatMap((s) => s.groups.flatMap((g) => g.rows.filter((r) => r.back).map((r) => r.name)))), []);
  assert.deepEqual(everythingBack({ ...now, view: { list: null, source: null, sort: null }, keys: PLAIN_KEYS, switches: PLAIN_SWITCHES, many: false, pads: null, cable: { on: false, apps: [] }, progress: { ...now.progress, paused: true } }), { view: {} });
});
