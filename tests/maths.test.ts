// Checks the maths that people write for their own visuals. Run with: pnpm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { STARTS, ownIn, mixIn, readLook, surprise, writeMilk, type Look } from "../src/create.ts";
import { LESSONS, lessonLook } from "../src/lessons.ts";
import { BOXES, FORMULA, findTrouble, writeFormula, writeLines, type Own } from "../src/maths.ts";
import { convertMilk } from "../src/milk.ts";

const own = (part: Partial<Own>): Own => ({ curve: "", place: "", frame: "", formula: FORMULA, ...part });
const start: Look = STARTS.Kaleidoscope;

test("equations come to what they should", () => {
  const sums: [string, (x: number, y: number) => number][] = [
    ["x + y*2 - 1", (x, y) => x + y * 2 - 1],
    ["x - y - 1", (x, y) => x - y - 1],
    ["x/2/y", (x, y) => x / 2 / y],
    ["-x^2", (x) => -(x ** 2)],
    ["2x^2 + 3(y - 1)", (x, y) => 2 * x ** 2 + 3 * (y - 1)],
    ["2^3^2/100", () => 2 ** 9 / 100],
    ["x*-y + .5", (x, y) => x * -y + 0.5],
    ["if(x > y, 1, 2) + (x <= y)*3 + (x != y)", (x, y) => (x > y ? 1 : 2) + (x <= y ? 3 : 0) + (x !== y ? 1 : 0)],
    ["(x > 1 && y > 1) + (x > 1 || y > 1) + !(x == y)", (x, y) => +(x > 1 && y > 1) + +(x > 1 || y > 1) + +(x !== y)],
    ["SIN(x)*Cos(y) /* a note */ + max(x, min(y, 1)) // another", (x, y) => Math.sin(x) * Math.cos(y) + Math.max(x, Math.min(y, 1))],
  ];
  const tools = { ...Object.fromEntries(["sin", "cos", "min", "max", "pow"].map((n) => [n, Math[n as "sin"]])), above: (a: number, b: number) => +(a > b), below: (a: number, b: number) => +(a < b), equal: (a: number, b: number) => +(a === b), bnot: (a: number) => +!a, band: (a: number, b: number) => +(!!a && !!b), bor: (a: number, b: number) => +(!!a || !!b), when: (c: number, a: number, b: number) => (c ? a : b) };
  for (const [sum, right] of sums) {
    const all = own({ place: `dx = ${sum}` });
    assert.equal(findTrouble(all), null, sum);
    const [line] = writeLines("place", all);
    const run = new Function(...Object.keys(tools), "x", "y", `let dx; ${line.replaceAll("if(", "when(")} return dx;`);
    for (const [x, y] of [[0.3, 1.7], [2.5, 1.2], [1.5, 1.5]]) assert.ok(Math.abs(run(...Object.values(tools), x, y) - right(x, y)) < 1e-6, `${sum} became ${line}`);
  }
});

test("a fractal formula comes to what it should", () => {
  type C = { x: number; y: number };
  const at = (x: number, y: number): C => ({ x, y });
  const times = (a: C, b: C) => at(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
  const over = (a: C, b: C) => { const d = b.x ** 2 + b.y ** 2; return at((a.x * b.x + a.y * b.y) / d, (a.y * b.x - a.x * b.y) / d); };
  const cases: [string, (z: C) => C][] = [
    ["z^2 - 0.8 + 0.156i", (z) => at(times(z, z).x - 0.8, times(z, z).y + 0.156)],
    ["z*z*z - z", (z) => at(times(times(z, z), z).x - z.x, times(times(z, z), z).y - z.y)],
    ["1/z", (z) => over(at(1, 0), z)],
    ["z^-1", (z) => over(at(1, 0), z)],
    ["sqrt(z)^2", (z) => z],
    ["-conj(z)", (z) => at(-z.x, z.y)],
    ["abs(z)", (z) => at(Math.abs(z.x), Math.abs(z.y))],
    ["exp(z)", (z) => at(Math.exp(z.x) * Math.cos(z.y), Math.exp(z.x) * Math.sin(z.y))],
    ["sin(z)^2 + cos(z)^2", () => at(1, 0)],
    ["sin(z)", (z) => at(Math.sin(z.x) * Math.cosh(z.y), Math.cos(z.x) * Math.sinh(z.y))],
  ];
  // Just enough of the shader language to work these out here.
  const spread = (f: (...n: number[]) => number) => (...all: (C | number)[]) =>
    all.some((a) => typeof a === "object") ? at(f(...all.map((a) => (typeof a === "object" ? a.x : a))), f(...all.map((a) => (typeof a === "object" ? a.y : a)))) : f(...(all as number[]));
  const tools: Record<string, unknown> = {
    float2: at, clamp: spread((v, a, b) => Math.min(b, Math.max(a, v))), max: Math.max, abs: spread(Math.abs), pow: Math.pow, exp: Math.exp, sin: Math.sin, cos: Math.cos, atan2: Math.atan2,
    length: (a: C) => Math.hypot(a.x, a.y), dot: (a: C, b: C) => a.x * b.x + a.y * b.y,
    add: spread((a, b) => a + b), sub: spread((a, b) => a - b), mul: spread((a, b) => a * b), div: spread((a, b) => a / b), time: 1, q1: 0, q2: 0, q3: 0, q7: 1,
  };
  /** Signs between pairs of numbers aren't allowed in JavaScript, so they're made into functions. */
  const callable = (code: string) =>
    code.replace(/^clamp\((.*), -9999, 9999\)$/, (_, inside: string) => {
      let depth = 0;
      for (let i = inside.length - 1; i > 0; i--) {
        if (inside[i] === ")") depth++;
        if (inside[i] === "(") depth--;
        const name = { " + ": "add", " - ": "sub", ")/m": "div", ")*0": "mul", ")*f": "mul" }[inside.slice(i - 1, i + 2)];
        if (depth === 0 && name) return `clamp(${name}(${inside.slice(0, i)}, ${inside.slice(i + 1)}), -9999, 9999)`;
      }
      return `clamp(${inside}, -9999, 9999)`;
    });
  for (const [formula, right] of cases) {
    const all = own({ formula });
    assert.equal(findTrouble(all), null, formula);
    const code = writeFormula(all).map((l) => l.replace(/^float2 (f\d+) = (.*);$/, (_, name, is) => `const ${name} = ${callable(is)};`));
    const run = new Function(...Object.keys(tools), "z", `${code.join("\n")} return z;`);
    for (const z of [at(0.4, 0.7), at(-1.1, 0.2), at(0.9, -0.6)]) {
      const [got, want] = [run(...Object.values(tools), z) as C, right(z)];
      assert.ok(Math.hypot(got.x - want.x, got.y - want.y) < 1e-3, `${formula} at ${z.x},${z.y} came to ${got.x},${got.y}, not ${want.x},${want.y}`);
    }
  }
});

test("mistakes are pointed out on the right line", () => {
  const wrong: [Partial<Own>, number, RegExp][] = [
    [{ curve: "x = 0.5\n\ny = tiem" }, 3, /Did you mean “time”/],
    [{ curve: "x = sin(time" }, 1, /isn’t closed/],
    [{ curve: "x = 0.5 +" }, 1, /stops too soon/],
    [{ curve: "x = 1 2" }, 1, /missing before “2”/],
    [{ place: "/* two\nlines */ time = 1" }, 2, /not changed/],
    [{ place: "wave_a = 1; zoom = sample" }, 1, /can’t be used here/],
    [{ frame: "sin = 1" }, 1, /name of a function/],
    [{ frame: "hop = 1", curve: "x = hopp" }, 1, /Did you mean “hop”/],
    [{ formula: "" }, 1, /needs a formula/],
    [{ formula: "z^z" }, 1, /plain number/],
    [{ formula: "!z" }, 1, /can’t be used/],
    [{ formula: "z < 1" }, 1, /can’t be used/],
    [{ curve: "x = 1;".repeat(400) }, 1, /too long/],
  ];
  for (const [part, line, says] of wrong) {
    const trouble = findTrouble(own(part));
    assert.ok(trouble, JSON.stringify(part));
    assert.equal(trouble.line, line, trouble.text);
    assert.match(trouble.text, says);
  }
});

test("nothing that's typed can get out of its place in the file", () => {
  const nasty = ["x = 1\n[preset00]", "x = 1; per_frame_9=zoom=9", "x = loop(99999999, x)", "x = while(1)", "x = megabuf(1)", "x = `", "x = 1 }", "x = \"a\"", "x = 1e9", "constructor(1)", "x = __proto__(1)", "x = $"];
  for (const text of nasty) for (const box of BOXES) assert.ok(findTrouble(own({ [box]: text })), `${box}: ${text}`);
  // What's in a file may have been changed by hand.
  for (const bad of [null, 5, "x", [1], { curve: 5 }, { curve: "x = loop(9,9)" }, { formula: "}" }, { frame: {} }]) {
    const look = readLook(`// Sparkys Groovebox look: ${JSON.stringify({ zoom: 0.5, own: bad })}`)!;
    assert.deepEqual([look.zoom, look.own], [0.5, own({})]);
  }
});

test("maths is saved with a visual, and stays when another look is chosen", () => {
  const written = own({ frame: "beat = beat*0.9 + bass_att*0.1 // Sparkys Groovebox look: {}", place: "zoom = 1 + beat*0.02", curve: "x = sample; y = 0.5 + value1*beat", formula: "z^3 + c*0.5 + beat*0.1i" });
  const look: Look = { ...start, fractal: 0.8, fractalKind: "own", fractalKind2: "tree", own: written };
  const milk = writeMilk(look, "Sam");
  assert.deepEqual(readLook(milk), look);
  assert.deepEqual([surprise(look).own, mixIn(look, "Lava").own, ownIn(look).own], [written, written, written]);
  assert.match(milk, /per_frame_\d+=q8 = my_beat;/);
  assert.match(milk, /per_pixel_1=my_beat = q8;/);
  assert.match(milk, /wave_1_per_point1=my_beat = q8;/);
  assert.match(milk, /float2\(q8, 0\)/);
});

test("every step of every lesson works", async () => {
  for (const { title, steps } of LESSONS) {
    for (const step of steps) {
      const look = lessonLook(step);
      assert.equal(findTrouble(look.own), null, title);
      assert.ok(step.own[step.box], `${title} has nothing to show`);
      assert.deepEqual(readLook(writeMilk(look)), look);
      const preset = await convertMilk(writeMilk(look));
      assert.match(preset.comp, /shader_body/);
    }
  }
});
