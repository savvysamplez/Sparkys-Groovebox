import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SIXTEEN } from "../src/look.ts";
import { changed, checked, coloursOf, contrast, fromText, GROOVEBOX, hardToRead, namesOf, nudged, PLAIN, READY, sixteenOf, surprise, toText, type Theme } from "../src/theme.ts";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

/** The same numbers each time, so a failure can be looked into. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function readsWell(theme: Theme, about = theme.name) {
  const c = coloursOf(theme);
  const enough = (a: string, on: string[], need: number, what: string) => on.forEach((b) => assert.ok(contrast(a, b) >= need, `${about}: ${what} is ${contrast(a, b).toFixed(2)}, ${a} on ${b}`));
  enough(c.ink, [c.ground, c.well, c.low, c.panel, c.raised, c.button, c.buttonOn, c.buttonOver, c.chosen, c.chosenOver, c.nowRow, c.nextRow, c.nextChosen, c.nextOver], 4.5, "writing");
  enough(c.quiet, [c.ground, c.panel, c.raised], 4.5, "quiet writing");
  enough(c.main, [c.ground, c.panel], 4.5, "the main colour");
  enough(c.second, [c.ground, c.panel], 4.5, "the second colour");
  enough(c.danger, [c.ground, c.panel], 4.5, "delete");
  enough(c.onMain, [c.main], 4.5, "writing on the main colour");
  enough(c.onSecond, [c.second], 4.5, "writing on the second colour");
  sixteenOf(theme).forEach((hex) => enough(hex, [c.ground, c.well], 3, "a sample's colour"));
}

test("the stylesheet starts with the Groovebox theme", () => {
  const written = Object.fromEntries([...css.match(/:root,\.visuals,\.stage\{([^}]*)\}/)![1].matchAll(/(--[\w]+):([^;]+)/g)].map((m) => [m[1], m[2]]));
  for (const [name, value] of Object.entries(namesOf(GROOVEBOX))) assert.equal(written[name], value, name);
  assert.deepEqual(nudged(GROOVEBOX), { ground: false, main: false, second: false });
  assert.deepEqual(sixteenOf(GROOVEBOX), SIXTEEN);
});

test("every ready-made theme can be read, with the sliders anywhere", () => {
  for (const theme of READY) for (const contrast of [0, 0.5, 1]) for (const colour of [0, 0.5, 1]) readsWell({ ...theme, contrast, colour }, `${theme.name} ${contrast} ${colour}`);
});

test("any background and colours can be read", () => {
  const chance = dice(7);
  const hex = () => "#" + [0, 0, 0].map(() => Math.floor(chance() * 256).toString(16).padStart(2, "0")).join("");
  for (let i = 0; i < 1500; i++) readsWell({ name: `made up ${i}`, ground: hex(), main: hex(), second: hex(), ...PLAIN, contrast: chance(), colour: chance() });
  for (let i = 0; i < 500; i++) readsWell(surprise(chance), `surprise ${i}`);
});

test("changing a ready-made theme starts a copy, and never changes the ready-made one", () => {
  const before = JSON.stringify(READY);
  const mine = changed(GROOVEBOX, { ground: "#203040" }, []);
  assert.equal(mine.name, "My Groovebox");
  assert.equal(mine.suited, undefined, "what suited the old background goes");
  assert.equal(changed(GROOVEBOX, { main: "#ff0000" }, [mine]).name, "My Groovebox 2");
  assert.ok(changed(GROOVEBOX, { main: "#ff0000" }, []).suited);
  assert.equal(changed(mine, { corners: 1 }, [mine]).name, "My Groovebox", "changing my own keeps its name");
  assert.equal(JSON.stringify(READY), before);
});

test("a theme comes back from its file as it was, and anything else is turned away", () => {
  const mine: Theme = { ...changed(READY[6], { corners: 0.9 }, []), every: { wave: "#123456" }, sixteen: [...SIXTEEN].reverse() };
  assert.deepEqual(fromText(toText(mine)), mine);
  assert.equal(fromText(toText(mine), "Night bus")!.name, "Night bus");
  for (const bad of ["", "no", "null", "[]", "{}", JSON.stringify({ ...mine, ground: "red;}" })]) assert.equal(fromText(bad), null, bad);
  const odd = checked({ ...mine, contrast: 9, corners: "x", every: { wave: "url(x)", ink: "#ffffff", other: "#000000" }, sixteen: ["#000000"], more: 1 })!;
  assert.deepEqual([odd.contrast, odd.corners, odd.every, odd.sixteen, "more" in odd], [1, PLAIN.corners, { ink: "#ffffff" }, undefined, false]);
});

test("a colour of their own that's hard to read is kept, with a warning", () => {
  const theme = { ...GROOVEBOX, every: { ink: "#30343c", wave: "#ffffff" } };
  assert.equal(coloursOf(theme).ink, "#30343c");
  assert.deepEqual(hardToRead(theme), ["ink"]);
  assert.deepEqual(hardToRead(GROOVEBOX), []);
});
