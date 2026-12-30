import assert from "node:assert/strict";
import { test } from "node:test";
import { fromMiddle, kindOf, MINE, pagesOf, rowsOf, snapped, stagesOf, tidyName, tidyText, toneFor, usable, type Knob } from "../src/knobs.ts";

const make = (...names: string[]): Knob[] => names.map((name, id) => ({ id, name, steps: 0, plain: 0.5 }));
const shape = (names: string[], mine?: number[], most = 16, pages: { name: string; knobs: number[] }[] = []) =>
  pagesOf({ knobs: make(...names), pages }, mine, most).map((p) => `${p.name}: ${p.parts.map((part) => `${part.name && `${part.name} = `}${part.knobs.map((k) => k.name).join(", ")}`).join("; ")}`);
const some = (n: number, name: (i: number) => string) => Array.from({ length: n }, (_, i) => name(i + 1));

test("names are tidied, and good ones are left alone", () => {
  const all = { wetDry: "Wet dry", DelaySync: "Delay sync", Delay_Ms: "Delay ms", LowCut: "Low cut", "TRACK1 VDF CUTOFF": "Track 1 VDF cutoff", "TRACK8 DRY/WET BALANCE": "Track 8 dry/wet balance", "MASTER VOLUME": "Master volume", "Low Split": "Low Split", "Filter 1 Key Track": "Filter 1 Key Track", mode: "Mode", EQ: "EQ", "LFO 1 Sync": "LFO 1 Sync", "": "" };
  for (const [from, to] of Object.entries(all)) assert.equal(tidyName(from), to);
});

test("what they're at is short", () => {
  assert.deepEqual([tidyText("0.000499534 secs", 0), tidyText("+0.00\u202fdB", 0.5), tidyText("5.00001%", 0), tidyText("  ", 0.256), tidyText("Gemini", 0), tidyText("2.20\u202fkHz", 0), tidyText("-10.0046", 0)], ["0.0005 secs", "+0.00 dB", "5%", "26%", "Gemini", "2.20 kHz", "-10"]);
});

test("the ones for MIDI are left out", () => {
  assert.deepEqual(usable(make("Mix", "Reserved1", "MIDI", "Ch1 CC#001", "Ch16 ProgramChange", "Channel 2 Pitch Bend", "Midrange", "Clear")).map((k) => k.name), ["Mix", "Midrange", "Clear"]);
});

test("a small effect has everything on one page", () => {
  assert.deepEqual(shape(["Low", "Mid", "High", "Low Split", "High Split"]), ["All: Low, Mid, High, Low Split, High Split"]);
  assert.deepEqual(shape([]), []);
  assert.deepEqual(shape(["Threshold", "Ratio", "Attack", "Release", "Mix"]), ["All: Threshold, Ratio, Attack, Release, Mix"], "a compressor isn't a synth");
  assert.deepEqual(shape(some(20, (i) => `Thing${"abcdefghijklmnopqrstu"[i]}`)).map((p) => p.split(":")[0]), ["All", "All (2)"]);
});

const TRACK = ["LEVEL", "PAN", "OSC BALANCE", "VDF CUTOFF", "RESONANCE", "ATTACK TIME", "DECAY TIME", "RELEASE TIME", "DRY/WET BALANCE"];
test("a synth with eight of everything has a page for each", () => {
  const pages = shape(["MASTER VOLUME", ...some(8, String).flatMap((n) => TRACK.map((t) => `TRACK${n} ${t}`))]);
  assert.deepEqual(pages.map((p) => p.split(":")[0]), [...some(8, (n) => `Track ${n}`), "General"]);
  assert.equal(pages[0], "Track 1: Sound = VDF cutoff, Resonance, OSC balance; Shape = Attack time, Decay time, Release time; Out = Level, Pan, Dry/wet balance");
});

const big = () => {
  const env = (n: number) => ["Attack", "Attack Power", "Decay", "Decay Power", "Delay", "Hold", "Release", "Release Power", "Sustain"].map((s) => `Envelope ${n} ${s}`);
  return ["Beats Per Minute", ...env(1), ...env(2), "Filter 1 Blend", "Filter 1 Cutoff", "Filter 1 Drive", "Filter 1 Resonance", ...some(4, (n) => `Macro ${n}`), ...some(64, String).flatMap((n) => ["Amount", "Power", "Bypass"].map((s) => `Modulation ${n} ${s}`)), ...some(23, (n) => `Oscillator 1 Thing${"abcdefghijklmnopqrstuvwxyz"[n]}`), "Volume"];
};
test("a big synth starts with what matters most, and the long rows of the same come last", () => {
  const pages = shape(big());
  assert.equal(pages[0], "Main: Sound = Macro 1, Macro 2, Macro 3, Macro 4, Cutoff, Resonance; Shape = Attack, Decay, Sustain, Release; Out = Volume");
  assert.deepEqual(pages.slice(1, 9).map((p) => p.split(":")[0]), ["Oscillator 1", "Oscillator 1 (2)", "Filter 1", "Envelope 1", "Envelope 2", "Macro", "General", "Modulation 1"]);
  assert.equal(pages.length, 8 + 64);
  assert.equal(pages[4], "Envelope 1: Attack, Attack Power, Decay, Decay Power, Delay, Hold, Release, Release Power, Sustain");
  const names = big();
  const all = pagesOf({ knobs: make(...names), pages: [] }, undefined, 8).filter((p) => p.name !== "Main");
  assert.deepEqual(all.flatMap((p) => p.parts.flatMap((part) => part.knobs.map((k) => k.knob.id))).sort((a, b) => a - b), names.map((_, i) => i), "nothing is lost, and nothing is there twice");
  assert.ok(all.every((p) => p.parts.reduce((n, part) => n + part.knobs.length, 0) <= 8));
});

test("the user's own come first, and then the plugin's own pages", () => {
  const names = big();
  const pages = shape(names, [names.indexOf("Volume"), 999, names.indexOf("Envelope 2 Attack")], 16, [{ name: "Filter 1", knobs: [names.indexOf("Filter 1 Cutoff")] }, { name: "Empty", knobs: [999] }]);
  assert.deepEqual([pages[0], pages[1], pages.some((p) => p.startsWith("Main")), pages.filter((p) => p.startsWith("Filter 1")).length], [`${MINE}: Volume, Envelope 2 Attack`, "Filter 1: Filter 1 Cutoff", false, 2]);
  assert.equal(new Set(pages.map((p) => p.split(":")[0])).size, pages.length);
  assert.deepEqual(shape(["Low", "High"], [1]), [`${MINE}: High`, "All: Low, High"]);
});

test("the shape of a note, and how the knobs are laid out", () => {
  const knobs = (...names: string[]) => make(...names).map((knob) => ({ knob, name: knob.name }));
  assert.equal(stagesOf(knobs("Attack", "Release")), null);
  assert.deepEqual(stagesOf(knobs("Attack time", "Attack Power", "Release time", "Decay time"))!.map((k) => k?.name), ["Attack time", "Decay time", undefined, "Release time"]);
  assert.deepEqual([2, 3, 5, 6, 7, 16].map((n) => Object.values(rowsOf(n))), [[2, 2], [3, 3], [3, 3], [3, 3], [4, 0], [8, 0]]);
  assert.equal(toneFor("Vital"), toneFor("Vital"));
  assert.ok(new Set(["M1", "Vital", "kHs Gain", "kHs Delay", "Kontakt 8", "ValhallaSupermassive"].map((n) => toneFor(n))).size > 3);
});

test("a knob, a list or a switch", () => {
  const [knob] = make("x");
  const kind = (steps: number, ...words: string[]) => kindOf({ ...knob, steps }, words.length > 0 ? words : undefined);
  assert.deepEqual([kind(0), kind(1), kind(1, "Off", "On"), kind(1, "dB", "%"), kind(3, "Seconds", "Tempo", "Dotted", "Triplets"), kind(3, "0", "1", "2", "3"), kind(2, "-12 dB", "0 dB", "+12 dB"), kind(2, "1/4", "1/8", "1/16"), kind(60, ...some(61, (i) => `Word ${i}`))], ["knob", "knob", "switch", "list", "list", "knob", "knob", "list", "knob"]);
  assert.deepEqual([snapped({ steps: 0 }, 0.123), snapped({ steps: 4 }, 0.3), snapped({ steps: 0 }, 7), snapped({ steps: 3 }, -1)], [0.123, 0.25, 1, 0]);
  assert.deepEqual([fromMiddle({ plain: 0.5, steps: 0 }), fromMiddle({ plain: 0.2, steps: 0 }), fromMiddle({ plain: null, steps: 0 }), fromMiddle({ plain: 0.5, steps: 2 })], [true, false, false, false]);
});
