// Checks that Milkdrop's own files are converted properly. Run with: pnpm test

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addBrackets, convertMilk } from "../src/milk.ts";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

test("brackets never change what a sum comes to", () => {
  const sums = [
    "a*b+c", "a+b*c", "a-b-c", "a/b*c", "a*b+c*d-a", "-a*b+c", "a-(-b)*c+d", "a*-b+c-d", "a<b?a*b+c:c-d-a",
    "f(a*b+c,d-a-b)*c+d", "1e-3+a*b-c", "x[1]*b+c-d", "a*b>c||d>a&&b<c", "(a+b+c)*(d-a-b)-c", "a /* b+c */ *b - d",
  ];
  for (const sum of sums) {
    const run = (code: string, values: number[]) =>
      Number(new Function("a", "b", "c", "d", "x", "f", `return ${code}`)(...values, values, (p: number, q: number) => p * 2 - q));
    for (let i = 0; i < 50; i++) {
      const values = Array.from({ length: 4 }, () => Math.random() * 8 - 4);
      assert.ok(Math.abs(run(sum, values) - run(addBrackets(sum), values)) < 1e-9, `${sum} became ${addBrackets(sum)}`);
    }
  }
});

test("brackets leave the rest of the code alone", () => {
  assert.equal(addBrackets("float x(float a) { return a*2+1; }"), "float x(float a) { return((a*2) + 1); }".replace("a*2", "a * 2"));
  assert.equal(addBrackets("i++; j -= 1; k = -1;"), "i++; j -= 1; k = -1;");
});

for (const name of ["plain.milk", "shaders.milk", "textures.milk"]) {
  test(`${name} is converted`, async () => {
    const preset = await convertMilk(read(name));
    assert.doesNotMatch(preset.warp + preset.comp, /bvec\d ?\(.*&&/); // the fault that brackets avoid
    assert.equal(preset.shapes.length, 4);
    if (name === "plain.milk") assert.match(preset.pixel_eqs_eel, /zoom = zoom/);
    else assert.match(preset.warp, /shader_body/);
    if (name === "textures.milk") assert.match(preset.comp, /uniform sampler2D sampler_clouds2;/);
  });
}

test("files that aren't any good are turned down", async () => {
  await assert.rejects(convertMilk("not a visual"));
  await assert.rejects(convertMilk("PSVERSION=2\nPSVERSION_WARP=2\n[preset00]\nwarp_1=`shader_body\nwarp_2=`{ ret = nonsense(uv, ; }\n"));
});
