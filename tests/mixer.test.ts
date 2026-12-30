import assert from "node:assert/strict";
import test from "node:test";
import { correct, firstFrom, freshMixer, gainText, leftText, loopSize, loopText, meter, percent, placeAt, toneText, turned, withStrip, zoomed, ZOOM, type Clock } from "../src/mixer.ts";

test("the wave runs smoothly between answers from the engine", () => {
  let clock: Clock | null = null;
  let last = -1;
  // Answers come every 30 ms or so, each a few milliseconds out.
  for (let i = 0; i < 200; i++) {
    const now = i * 0.03;
    clock = correct(clock, 10 + now * 1.05 + Math.sin(i * 7) * 0.006, 1.05, now);
    for (const later of [0, 0.01, 0.02]) {
      const at = placeAt(clock, now + later);
      assert.ok(at > last - 0.001, "it never goes backwards");
      last = at;
    }
    if (i > 50) assert.ok(Math.abs(clock.at - (10 + now * 1.05)) < 0.004);
  }
  // A jump is taken at once, and so is stopping.
  assert.equal(correct(clock, 60, 1.05, 6).at, 60);
  assert.equal(correct(clock, 16.2, 0, 6).at, 16.2);
});

test("it finds the beats in view", () => {
  const beats = [0.5, 1, 1.5, 2];
  assert.deepEqual([0, 0.5, 0.6, 2, 3].map((t) => firstFrom(beats, t)), [0, 0, 1, 3, 4]);
  assert.equal(firstFrom([], 1), 0);
});

test("the knobs say what they do", () => {
  assert.deepEqual([1, 1.0004, 1.052, 0.92].map(percent), ["0.0%", "0.0%", "+5.2%", "−8.0%"]);
  assert.deepEqual([134.65, 59.99, 0, -1].map((s) => leftText(s)), ["2:14.6", "0:59.9", "0:00.0", "0:00.0"]);
  assert.deepEqual([0, 1, -0.5, -1].map((knob) => toneText(knob)), ["0 dB", "+6.0 dB", "−12.0 dB", "Off"]);
  assert.deepEqual([0, 0.5, -1].map(gainText), ["0 dB", "+6.0 dB", "−12.0 dB"]);
  assert.equal(meter(1), 1);
  assert.equal(meter(0), 0);
  assert.ok(meter(0.5) > 0.8 && meter(0.5) < 0.85);
});

test("the mixer starts with the song that's playing heard, and one side changes alone", () => {
  assert.equal(freshMixer(true).cross, 0);
  assert.equal(freshMixer(false).cross, 0.5);
  const old = freshMixer(false);
  const mixer = withStrip(old, 1, { fader: 0.2 });
  assert.deepEqual([mixer.strips[0].fader, mixer.strips[1].fader, old.strips[1].fader], [1, 0.2, 1]);
});

test("a loop doubles and halves, and stops at either end", () => {
  assert.deepEqual([loopSize(4, 1), loopSize(1, -1), loopSize(32, 1), loopSize(0.25, -1)], [8, 0.5, 32, 0.25]);
  assert.deepEqual([0.25, 0.5, 4].map(loopText), ["¼", "½", "4"]);
});

test("a record turns the short way, and zooming has its limits", () => {
  assert.equal(turned(170, -170), 20);
  assert.equal(turned(-170, 170), -20);
  assert.equal(zoomed(ZOOM.most, 2), ZOOM.most);
  assert.equal(zoomed(ZOOM.least, 0.5), ZOOM.least);
});
