import assert from "node:assert/strict";
import test from "node:test";
import { ACTIONS, PLAIN_KEYS } from "../src/actions.ts";
import type { Pads, Switches, View } from "../src/engine.ts";
import { caught, freshMixer, heard, sent, toneText } from "../src/mixer.ts";
import { leftOut, optionList, PLAIN_SWITCHES, sieve, TABS, type Now, type Row, type Tab } from "../src/optionList.ts";
import { IDS, keep, padStart, PLAIN_SETTINGS, rulesOf, samplerRules, SETTINGS, settingsFrom } from "../src/settings.ts";

const pads: Pads = { pads: [], volume: 1, onBeat: true, alone: false, matchTempo: false };
const all: View = { list: null, source: null, sort: null };
function page(view: Partial<View> = {}, switches: Partial<Switches> = {}, changes: object[] = []) {
  const does = new Proxy({}, { get: (_, name) => () => changes.push({ [String(name)]: true }) }) as Now["does"];
  return optionList({
    view: { ...all, ...view }, change: (part) => void changes.push(part), switches: { ...PLAIN_SWITCHES, ...switches }, onSwitches: (to) => void changes.push(to), keys: view.keys ?? PLAIN_KEYS,
    lists: [{ id: 4, name: "Summer", songs: [] }] as Now["lists"], grooves: [{ path: "g", name: "Clacks", category: "Beats" }], marked: 0, progress: { paused: true, keys: 0, total: 0 } as Now["progress"], cable: { on: false, apps: [] }, watch: "all", watches: [{ value: "all", name: "All visuals" }], speakers: [{ id: "tv", name: "TV" }], many: false, pads, does,
  });
}
const rows = (tabs: Tab[]) => tabs.flatMap((t) => t.sections.flatMap((s) => s.groups.flatMap((g) => g.rows)));
const named = (tabs: Tab[], name: string) => rows(tabs).find((r) => r.name === name)!;

test("every tab is there, and every setting and shortcut is on the page once", () => {
  const tabs = page();
  assert.deepEqual(tabs.map((t) => t.name), [...TABS]);
  assert.deepEqual(leftOut(tabs), []);
  const keys = rows(tabs).flatMap((r) => (r.kind === "key" ? [r.action] : []));
  // The sampler and the studio share some, and each shows them.
  assert.deepEqual([...new Set(keys)].sort(), ACTIONS.map((a) => a.id).sort());
  for (const tab of tabs) for (const section of tab.sections) for (const group of section.groups) assert.equal(new Set(group.rows.map((r) => r.name)).size, group.rows.length, `${tab.name}, ${section.name}, ${group.name}`);
});

test("nothing counts as changed until it is", () => {
  assert.deepEqual(rows(page()).filter((r) => r.back).map((r) => r.name), []);
  const tabs = page({ set: { loadOver: "ask", brake: 1 }, stay: 60, keys: { set: "groovebox", mine: { grab: ["G"] } } }, { shuffle: true });
  assert.deepEqual(rows(tabs).filter((r) => r.back).map((r) => r.name).sort(), ["Change every", "Grab", "Load a song on a playing deck", "Shuffle", "Stopping a song"]);
  assert.deepEqual(sieve(tabs, { changed: true }).map((t) => t.name), ["Groovebox", "DJ", "Visuals"]);
});

test("changing one keeps only what's different, and putting it back leaves nothing", () => {
  const changes: { set?: object }[] = [];
  const row = named(page({ set: { brake: 1 } }, {}, changes), "Load a song on a playing deck") as Extract<Row, { kind: "pick" }>;
  row.set(row.all.indexOf("Ask first"));
  assert.deepEqual(changes.pop(), { set: { brake: 1, loadOver: "ask" } });
  named(page({ set: { brake: 1 } }, {}, changes), "Stopping a song").back!();
  assert.deepEqual(changes.pop(), { set: {} });
  assert.deepEqual(keep({ range: 16 }, "range", 8), {});
});

test("settings from another version are left out", () => {
  assert.deepEqual(settingsFrom(undefined), PLAIN_SETTINGS);
  assert.deepEqual(settingsFrom({ range: 7, brake: 2, tenths: "yes", fly: true }), { ...PLAIN_SETTINGS, brake: 2 });
  for (const id of IDS) {
    const one = SETTINGS[id];
    if (one.kind === "pick") assert.ok((one.all as readonly (readonly [unknown, string])[]).some(([v]) => v === one.plain), id);
  }
  assert.ok(rulesOf(PLAIN_SETTINGS).cueHolds && !rulesOf({ ...PLAIN_SETTINGS, atEnd: "stop" }).goesBack);
});

test("the search looks in every tab, at names, hints and what else they're called", () => {
  const where = (text: string) => sieve(page(), { text }).flatMap((t) => t.sections.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => `${t.name}: ${r.name}`))));
  assert.ok(where("crossfader").includes("DJ: Crossfader the other way"));
  assert.ok(where("vinyl").includes("DJ: Stopping a song"));
  assert.ok(where("don't replay").includes("DJ: Don’t replay played songs"));
  assert.ok(where("reaper").includes("Groovebox: Start from"));
  assert.deepEqual(where("giraffe"), []);
  assert.deepEqual(rows(sieve(page(), { key: "Ctrl+Z" }, (id) => (id === "undo" ? ["Ctrl+Z"] : []))).map((r) => r.name), ["Undo", "Undo"]);
});

test("an option that can't be used says why", () => {
  assert.match(named(page(), "Matching keys").off!, /Shuffle/);
  assert.equal(named(page({}, { shuffle: true }), "Matching keys").off, undefined);
  assert.match(named(page({}, { style: "backToBack" }), "No clashing singers").off!, /overlap/);
  assert.ok(named(page({ set: { syncTo: "tempo" } }), "Keep bars in step").off);
});

test("a list that has gone leaves Auto mix carrying on", () => {
  const after = (list: number) => named(page({}, { after: "list", afterList: list }), "When the queue runs out") as Extract<Row, { kind: "pick" }>;
  assert.equal(after(4).all[after(4).at], "Go to Summer");
  assert.equal(after(9).all[after(9).at], "Carry on");
});

test("the mixer that's sent follows the options", () => {
  const plain = { ...freshMixer(false), cross: 0.2 };
  assert.deepEqual(sent(plain, PLAIN_SETTINGS), plain);
  assert.equal(sent(plain, { ...PLAIN_SETTINGS, crossFlip: true }).cross, 0.8);
  assert.deepEqual(heard(sent(plain, { ...PLAIN_SETTINGS, crossOn: false })), [1, 1]);
  const half = { ...plain, strips: [{ ...plain.strips[0], fader: 0.5, eq: [-1, 0, 0.5] as [number, number, number] }, plain.strips[1]] as typeof plain.strips };
  assert.equal(sent(half, { ...PLAIN_SETTINGS, faders: "even" }).strips[0].fader ** 2, 0.5000000000000001);
  assert.deepEqual(sent(half, { ...PLAIN_SETTINGS, cuts: "down" }).strips[0].eq, [-0.78, 0, 0.5]);
  assert.deepEqual([toneText(-1), toneText(-1, 6, "down"), toneText(1, 12)], ["Off", "−26.3 dB", "+12.0 dB"]);
});

test("the tempo slider catches at zero on the way in only", () => {
  assert.deepEqual([caught(0.1, 0.5, 8, true), caught(0.05, 0, 8, true), caught(0.1, 0.5, 8, false), caught(-0.3, -2, 50, true), caught(1, 2, 8, true)], [0, 0.05, 0.1, 0, 1]);
});

test("the equaliser is the DJ's, with its key", () => {
  const tabs = page();
  const dj = tabs.find((t) => t.name === "DJ")!;
  const names = (tab: Tab) => tab.sections.map((s) => s.name);
  assert.ok(names(dj).includes("Equaliser") && !names(tabs[0]).some((n) => n.includes("Equaliser")));
  const keys = (tab: Tab) => rows([tab]).flatMap((r) => (r.kind === "key" ? [r.action] : []));
  assert.ok(keys(dj).includes("bands") && !keys(tabs[0]).includes("bands"));
});

test("the sampler's options start new pads and samples off", () => {
  // As the engine has them until it's told, in sampler.rs.
  assert.deepEqual(samplerRules(PLAIN_SETTINGS), { least: 1, apart: 0.06, lead: 0.002, ease: 0.003, hold: false, repeat: "off", fadeIn: 0, fadeOut: 0, volume: 1 });
  const mine = settingsFrom({ padHold: true, padRepeat: "round", padVolume: 0.8, saveEase: 0 });
  assert.deepEqual(padStart(mine), { hold: true, repeat: "round", fadeIn: 0, fadeOut: 0, volume: 0.8 });
  assert.equal(samplerRules(mine).ease, 0);
  // The switches for all the pads are kept with the pads.
  const changes: object[] = [];
  const beat = named(page({}, {}, changes), "On the beat") as Extract<Row, { kind: "flip" }>;
  beat.set(false);
  assert.deepEqual(changes, [{ pads: true }]);
  assert.equal(beat.back, undefined);
});

test("a new groove can start from one of the user's, and finished songs go in a list", () => {
  type Pick = Extract<Row, { kind: "pick" }>;
  const changes: Partial<View>[] = [];
  const from = named(page({}, {}, changes), "Tempo") && (rows(page({}, {}, changes)).filter((r) => r.name === "Start from").at(-1) as Pick);
  assert.deepEqual(from.all, ["Empty", "Clacks"]);
  from.set(1);
  assert.deepEqual(changes.pop(), { base: { path: "g", name: "Clacks", category: "Beats" } });
  const lost = rows(page({ base: { path: "old", name: "Old", category: "" } }, {}, changes)).filter((r) => r.name === "Start from").at(-1) as Pick;
  assert.deepEqual([lost.all, lost.at], [["Empty", "Clacks", "Old"], 2]);
  lost.back!();
  assert.deepEqual(changes.pop(), { base: null });
  const list = (songList: number | null) => named(page({ songList }), "Add it to") as Pick;
  assert.deepEqual([list(null).at, list(4).at, list(9).at], [0, 1, 0]);
});

test("the speakers that were chosen still show when they're unplugged", () => {
  type Pick = Extract<Row, { kind: "pick" }>;
  const changes: Partial<View>[] = [];
  const plain = named(page({}, {}, changes), "Play through") as Pick;
  assert.deepEqual([plain.all, plain.at], [["The ones Windows uses", "TV"], 0]);
  plain.set(1);
  assert.deepEqual(changes.pop(), { speakers: { id: "tv", name: "TV" } });
  const gone = named(page({ speakers: { id: "usb", name: "Headphones" } }, {}, changes), "Play through") as Pick;
  assert.deepEqual([gone.all[gone.at], /plugged in/.test(gone.hint)], ["Headphones", true]);
  gone.back!();
  assert.deepEqual(changes.pop(), { speakers: null });
});
