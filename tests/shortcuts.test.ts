import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { actionFor, ACTIONS, bind, checkedKeys, GROUPS, inGroup, isFixed, keyMap, keyName, meet, partsOf, PLAIN_KEYS, putBack, SETS, usersOf, zoomsMusic, type ActionId, type Keys, type Press } from "../src/actions.ts";
import { nextGrid } from "../src/snippet.ts";

const press = (key: string, code: string, hold = ""): Press => ({ key, code, ctrlKey: hold.includes("c"), altKey: hold.includes("a"), shiftKey: hold.includes("s"), metaKey: hold.includes("w") });
const using = (set: Keys["set"], mine: Keys["mine"] = {}): Keys => ({ set, mine });

test("key presses get the names that the sets use", () => {
  const all: [Press, string | null][] = [
    [press("z", "KeyZ", "c"), "Ctrl+Z"], [press("Z", "KeyZ", "cs"), "Ctrl+Shift+Z"], [press("é", "KeyE", "ca"), "Ctrl+Alt+E"],
    [press("=", "Equal", "c"), "Ctrl++"], [press("+", "Equal", "cs"), "Ctrl++"], [press("+", "NumpadAdd", "c"), "Ctrl+Numpad +"], [press("_", "Minus", "cs"), "Ctrl+-"],
    [press("$", "Digit4", "s"), "Shift+4"], [press("€", "Digit4", "ca"), "Ctrl+Alt+4"], [press("4", "Numpad4"), "Numpad 4"], [press("ArrowLeft", "Numpad4"), "Left"],
    [press("?", "Slash", "s"), "?"], [press(" ", "Space"), "Space"], [press("PageDown", "PageDown", "c"), "Ctrl+Page Down"], [press("F11", "F11"), "F11"], [press(",", "Comma", "c"), "Ctrl+,"],
    [press("Shift", "ShiftLeft", "s"), null], [press("Control", "ControlLeft", "c"), null], [press("r", "KeyR", "w"), null], [press("Dead", "Quote"), null],
  ];
  for (const [from, to] of all) assert.equal(keyName(from), to);
  assert.equal(keyName({ ...press("€", "Digit4"), getModifierState: (name) => name === "AltGraph" }), "Ctrl+Alt+4");
});

test("a key's parts can have a + among them", () => {
  assert.deepEqual(partsOf("Ctrl++"), ["Ctrl", "+"]);
  assert.deepEqual(partsOf("Ctrl+Alt+Shift+Page Up"), ["Ctrl", "Alt", "Shift", "Page Up"]);
  assert.deepEqual(partsOf("+"), ["+"]);
});

test("no set has the same key for two things that can be reached at once", () => {
  for (const set of SETS) {
    const own = ACTIONS.flatMap((a) => (set.keys[a.id] ?? []).map((key) => ({ id: a.id, key })));
    for (const [i, a] of own.entries()) for (const b of own.slice(i + 1)) assert.ok(a.key !== b.key || !meet(a.id, b.id), `${set.name}: ${a.key} is for ${a.id} and ${b.id}`);
    const map = keyMap(using(set.id));
    for (const a of ACTIONS) for (const key of map.of[a.id]) {
      assert.deepEqual(usersOf(map, a.id, key), [], `${set.name}: ${key}`);
      assert.ok(!isFixed(key), key);
    }
    for (const id of ["play", "undo", "search", "bigger", "usual", "left", "right", "remove", "again"] as const) assert.ok(map.of[id].length > 0, `${set.name} has no way to ${id}`);
  }
});

test("every key in a set was found on one of the maker's own pages", () => {
  const from: Partial<Record<ActionId, string>> = {
    play: "play_stop", grab: "record", search: "find_or_search", options: "preferences", shortcuts: "show_all_commands", library: "show_browser", mixer: "show_mixer", soloTrack: "solo_track", effects: "show_device_or_effects",
    bigger: "whole_interface_zoom_in", smaller: "whole_interface_zoom_out", undo: "undo", save: "save", fresh: "new_project", open: "open_project", finish: "export_or_render", again: "duplicate", remove: "delete",
    loop: "loop_on_off", snap: "snap_on_off", finer: "grid_narrower", wider: "grid_wider", left: "nudge_left", right: "nudge_right", leftSlow: "nudge_fine_left", rightSlow: "nudge_fine_right", begin: "go_to_start",
    redo: "redo", cutOut: "cut", copy: "copy", paste: "paste", split: "split_at_cursor", cut: "split_at_cursor", reverse: "reverse", muteTrack: "mute_track", addTrack: "new_audio_track", zoomIn: "zoom_in_horizontal", zoomOut: "zoom_out_horizontal", zoomAll: "zoom_to_fit_all",
    letters: "computer_keyboard_as_piano_on_off", synthKeys: "computer_keyboard_as_piano_on_off", full: "full_screen",
  };
  const plain = (key: string) => key.replace(" Arrow", "").replace(/Plus$/, "+").replace(/Minus$/, "-");
  for (const set of SETS.slice(1)) {
    const { actions } = JSON.parse(readFileSync(new URL(`../docs/daw-keys/${set.id}.json`, import.meta.url), "utf8"));
    for (const [id, keys] of Object.entries(set.keys)) {
      if (set.id === "reaper" && (id === "up" || id === "down")) continue; // from its own list: move items one track
      const found = actions[from[id as ActionId]!];
      assert.ok(found?.official, `${set.name}: ${id}`);
      for (const key of keys) assert.ok(found.keys.map(plain).includes(key), `${set.name}: ${key} for ${id}, not ${found.keys}`);
    }
  }
});

test("the Groovebox's own keys fill in where a set doesn't use them", () => {
  const reaper = keyMap(using("reaper"));
  assert.deepEqual(reaper.of.left, ["Numpad 4", "Left"]);
  assert.deepEqual(reaper.of.up, ["Numpad 8"]); // as Up zooms there
  assert.deepEqual(reaper.of.search, ["Ctrl+F"]);
  assert.deepEqual(keyMap(using("cubase")).of.leftSlower, []);
  assert.deepEqual(keyMap(PLAIN_KEYS).of.again, ["Ctrl+D"]);
});

test("the user's own keys come first, whichever set is chosen", () => {
  const mine = bind(PLAIN_KEYS, "grab", ["G"]);
  assert.deepEqual(mine.mine, { grab: ["G"] });
  const map = keyMap({ ...mine, set: "cubase" }); // where G zooms out
  assert.deepEqual([map.of.grab, map.of.zoomOut, map.lost.zoomOut], [["G"], [], "grab"]);
  const back = keyMap(putBack({ ...mine, set: "cubase" }, "grab"));
  assert.deepEqual([back.of.grab, back.of.zoomOut], [["Numpad *"], ["G"]]);
});

test("a key that's taken moves, and what's put back as it was isn't a change", () => {
  let keys = bind(using("ableton"), "loop", ["Ctrl+D"]);
  assert.deepEqual([keyMap(keys).of.loop, keyMap(keys).of.again], [["Ctrl+D"], []]);
  keys = bind(keys, "again", ["Ctrl+D"]);
  assert.deepEqual([keyMap(keys).of.again, keyMap(keys).of.loop], [["Ctrl+D"], []]);
  assert.deepEqual(bind(keys, "loop", ["Ctrl+L"]).mine.loop, undefined);
  assert.deepEqual(keyMap(bind(using("ableton"), "loop", [])).of.loop, []);
  // The studio and the sampler can each have their own use for one.
  const both = bind(bind(PLAIN_KEYS, "cut", ["C"]), "follow", ["C"]);
  assert.deepEqual([keyMap(both).of.cut, keyMap(both).of.follow], [["C"], ["C"]]);
  assert.deepEqual(keyMap(bind(both, "grab", ["C"])).of.cut, []);
});

test("letters play the pads, unless Shift is held", () => {
  const map = keyMap(using("bitwig"));
  assert.equal(actionFor(map, "S", ["all", "sampler"]), "snap");
  assert.equal(actionFor(map, "S", ["all", "sampler"], true), null);
  assert.equal(actionFor(map, "Shift+S", ["all", "sampler"], true), "snap");
  assert.equal(actionFor(map, "Shift+S", ["all", "sampler"]), null);
  assert.equal(actionFor(map, "Space", ["all", "sampler"], true), "play");
  // The studio and the sampler each have their own use for this one.
  assert.deepEqual([actionFor(map, "Ctrl+E", ["all", "studio"]), actionFor(map, "Ctrl+E", ["all", "sampler"])], ["split", "cut"]);
});

test("the number pad does what the usual keys do, unless it has a use of its own", () => {
  const ableton = keyMap(using("ableton"));
  assert.equal(actionFor(ableton, "Numpad +", ["studio"]), "zoomIn");
  assert.equal(actionFor(ableton, "Ctrl+Numpad 0", ["all"]), "usual");
  assert.equal(actionFor(keyMap(using("reaper")), "Numpad 4", ["studio"]), "left");
  assert.equal(actionFor(keyMap(using("cubase")), "Numpad .", ["studio"]), "begin");
});

test("settings that are damaged or from another version still work", () => {
  assert.deepEqual(checkedKeys(undefined), PLAIN_KEYS);
  assert.deepEqual(checkedKeys({ set: "cakewalk", mine: { grab: ["G"], fly: ["F"], loop: "L", cut: [3] }, music: "yes", saved: [{ name: "One", set: "reaper" }, 4] }), {
    set: "groovebox", mine: { grab: ["G"] }, saved: [{ set: "reaper", mine: {}, name: "One" }],
  });
  assert.deepEqual([zoomsMusic(using("ableton")), zoomsMusic(using("reaper")), zoomsMusic({ ...using("ableton"), music: false })], [true, false, false]);
});

test("everything with a key is in the list once", () => {
  assert.deepEqual(GROUPS.flatMap((g) => inGroup(g.in)).map((a) => a.id).sort(), ACTIONS.map((a) => a.id).sort());
});

test("the grid goes finer and wider, and stops at the ends", () => {
  assert.deepEqual([nextGrid("beats", 1), nextGrid("quarters", 1), nextGrid("bars", -1), nextGrid("off", 1)], ["halves", "quarters", "bars", "beats"]);
});

test("the record of keys matches the list", () => {
  const doc = readFileSync(new URL("../docs/keyboard-shortcuts.md", import.meta.url), "utf8");
  const maps = SETS.map((set) => keyMap(using(set.id)));
  for (const a of ACTIONS) {
    const row = `| ${a.name} | ${maps.map((m) => m.of[a.id].map((key) => `\`${key}\``).join(", ") || "·").join(" | ")} |`;
    assert.ok(doc.includes(row), `docs/keyboard-shortcuts.md should have: ${row}`);
  }
});
