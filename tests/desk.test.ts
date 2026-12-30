import assert from "node:assert/strict";
import { test } from "node:test";
import { ahead, anySolo, barText, faderLevel, faderPlace, freshDesk, levelFrom, loud, mixOf, nameOfOp, noSolo, panned, PLAIN_DESK, sidesOf, silentOf, spotUnder, stripsOf, timeText, turn, upMeter, waitingFor, type Board, type Op, type Sent, type Strips } from "../src/desk.ts";
import { keepLevels, planOf, read, write, type Clip, type Groove, type Track } from "../src/groove.ts";
import { deepOf, takeApart } from "../src/nest.ts";

const make = (text: string, part: Record<string, Partial<Track>> = {}): Groove => {
  const names = text.split(" ");
  const plain = (n: string) => n.replaceAll(">", "");
  return {
    bpm: 120, looped: true,
    tracks: names.map((n, i): Track => ({ volume: 1, muted: false, id: i + 1, name: plain(n), ...(n.includes(">") && { deep: n.split(">").length - 1 }), ...part[plain(n)] })),
    clips: names.map((n, i): Clip => ({ id: i + 1, track: i, path: plain(n), at: 0, long: 4, fit: true })),
  };
};
const near = (a: number[], b: number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} is not ${b}`));
const does = (g: Groove, ...ops: Op[]) => ops.reduce(turn, g);

test("each strip goes into its group, and a new groove sounds as it always did", () => {
  const { strips, buses, direct, master, mono, dim } = mixOf(make("a b> c>> d"));
  assert.deepEqual(strips, [{ id: 1, gains: [1, 1] }, { id: 2, gains: [1, 1], into: 0 }, { id: 3, gains: [1, 1], into: 1 }, { id: 4, gains: [1, 1] }]);
  assert.deepEqual([buses.map((b) => b.effect.kind), direct, master, mono, dim], [["reverb", "delay"], 1, 1, false, 1]);
});

test("panning turns the other side down, or keeps it all as loud", () => {
  assert.deepEqual([sidesOf(0), sidesOf(-1), sidesOf(0.25)], [[1, 1], [1, 0], [0.75, 1]]);
  for (const pan of [-1, -0.4, 0, 0.7, 1]) {
    const [l, r] = sidesOf(pan, true);
    assert.ok(Math.abs(l * l + r * r - 2) < 1e-9);
  }
});

test("what goes to A and B follows the track and its groups, unless it's to go before them", () => {
  const g = make("a b>", { a: { volume: 0.5 }, b: { volume: 0.5, pan: 1, sends: [0.5, 0] } });
  near(mixOf(g).strips[1].sends!.flat(), [0, 0.125, 0, 0]);
  near(mixOf(g, { early: true }).strips[1].sends!.flat(), [0.5, 0.5, 0, 0]);
  const muted = does(g, { do: "strip", id: 1, set: { muted: true } });
  assert.equal(mixOf(muted, { early: true }).strips[1].sends, undefined, "a muted one is silent whichever way it goes");
});

test("a solo lets its group through, but not what else is there", () => {
  const g = make("a b> c>> d> e", { c: { solo: true } });
  assert.deepEqual(silentOf(g.tracks), [false, false, false, true, true]);
  const heard = Object.fromEntries("abcde".split("").map((p) => [p, { seconds: 2, bpm: 120, picture: [] }]));
  assert.deepEqual(planOf(g, heard).parts.map((p) => p.path).sort(), ["c", "d", "e"], "the samples on the groups themselves aren't sent");
  assert.deepEqual(silentOf(make("a b> c>> d> e", { b: { solo: true } }).tracks), [false, false, false, true, true], "all that's in a soloed group is heard");
  assert.deepEqual(silentOf(make("a b", { a: { solo: true, muted: true } }).tracks), [true, true], "muting wins");
  assert.equal(anySolo(noSolo(g)), false);
});

test("A or B by itself is only what comes out of it", () => {
  const g = does(make("a b"), { do: "bus", n: 1, set: { solo: true } });
  const alone = mixOf(g);
  assert.deepEqual([alone.direct, alone.buses.map((b) => b.gains)], [0, [[0, 0], [1, 1]]]);
  assert.equal(mixOf(does(g, { do: "strip", id: 1, set: { solo: true } })).direct, 1, "with a track soloed too, it's heard as well");
  assert.deepEqual(mixOf(make("a b", { a: { solo: true } })).buses.map((b) => b.gains), [[1, 1], [1, 1]], "a soloed track keeps its reverb");
  const one = does(g, { do: "strip", id: 2, set: { solo: true }, only: true });
  assert.ok(!one.desk!.buses[1].solo && one.tracks[1].solo, "one at a time takes the others off");
});

test("a delay keeps to the tempo", () => {
  const seconds = (bpm: number, beats: number) => {
    const g = { ...make("a"), bpm, desk: freshDesk("none", "delay") };
    const next = does(g, { do: "bus", n: 1, set: { effect: { kind: "delay", beats, again: 0.4, tone: 0.5, cross: false } } });
    return (mixOf(next).buses[1].effect as { seconds: number }).seconds;
  };
  near([seconds(120, 0.75), seconds(60, 2), seconds(60, 4)], [0.375, 2, 3]);
});

test("nothing extra is kept for a track that's as it always is", () => {
  const g = make("a b");
  const there = does(g, { do: "strip", id: 1, set: { pan: 0.5, sends: [0.2, 0], solo: true } });
  assert.deepEqual(does(there, { do: "strip", id: 1, set: { pan: 0, sends: [0, 0], solo: false } }).tracks, g.tracks);
  assert.equal(does(g, { do: "strip", id: 99, set: { muted: true } }), g, "one that's gone meanwhile");
  assert.equal(nameOfOp({ do: "strip", id: 1, set: { pan: 0 } }), "pan 1");
});

test("the mixer is kept in the file, and a damaged one still opens", () => {
  const g = does(make("a b"), { do: "strip", id: 1, set: { pan: -0.5, sends: [0, 0.4], solo: true } }, { do: "bus", n: 0, set: { volume: 0.5, effect: { kind: "none" } } }, { do: "master", set: { volume: 0.7 } });
  assert.deepEqual(read(JSON.parse(write(g))), g);
  assert.ok(!("desk" in read(JSON.parse(write(make("a"))))!), "an old one has none");
  const odd = read({ ...g, tracks: [{ pan: 9, sends: ["x", 7], solo: 1 }], desk: { buses: [{ effect: { kind: "fly" }, volume: -4 }, { effect: { kind: "delay", beats: "x", again: 99 } }], volume: null } })!;
  assert.deepEqual([odd.tracks[0].pan, odd.tracks[0].sends, odd.tracks[0].solo], [1, [0, 1], undefined]);
  assert.deepEqual([odd.desk!.buses[0].volume, odd.desk!.buses[0].effect, odd.desk!.volume], [0, PLAIN_DESK.buses[0].effect, 1]);
  assert.deepEqual(odd.desk!.buses[1].effect, { kind: "delay", beats: 0.75, again: 0.95, tone: 0.6, cross: true });
  assert.equal(read({ ...g, desk: { buses: 4 } })!.desk!.buses.length, 2);
});

test("undo can leave the whole mixer as it is", () => {
  const was = make("a b", { a: { pan: 0.5 } });
  const now = does(make("a b"), { do: "strip", id: 2, set: { sends: [1, 0] } }, { do: "master", set: { volume: 0.5 } });
  const kept = keepLevels(was, now);
  assert.deepEqual([kept.tracks[0].pan, kept.tracks[1].sends, kept.desk!.volume], [undefined, [1, 0], 0.5]);
});

test("taking a group apart leaves its pan and reverb with what was in it", () => {
  const g = make("a b> c>", { a: { volume: 0.5, sends: [0.5, 0], group: true }, b: { volume: 0.5, sends: [0.25, 0] } });
  const apart = takeApart({ ...g, clips: g.clips.slice(1) }, 0);
  const sent = (g: Groove) => mixOf(g).strips.reduce((sum, s) => sum + (s.sends?.[0][0] ?? 0), 0);
  // The group sent on everything in it, at the group's own volume.
  near([sent(apart)], [0.25 * 0.75 + 0.5 * 0.5]);
  assert.equal(takeApart(make("a b>", { a: { pan: 0.75 }, b: { pan: 0.5 } }), 0).tracks[1].pan, 1);
});

test("loudness is written as a mixer does, and read back", () => {
  assert.deepEqual([loud(1), loud(0.5), loud(1.4125375), loud(0), loud(0.9999)], ["0.0", "−6.0", "+3.0", "−∞", "0.0"]);
  near([levelFrom("-6 dB")!, levelFrom("−20")!, levelFrom("0")!, levelFrom("-inf")!, levelFrom("1,5")!], [10 ** -0.3, 0.1, 1, 0, 10 ** 0.075]);
  assert.deepEqual([levelFrom(""), levelFrom("loud")], [null, null]);
  assert.deepEqual([upMeter(0), upMeter(9), upMeter(1) > 0.85], [0, 1, true]);
  assert.deepEqual([panned(0), panned(-1), panned(0.25)], ["Middle", "100% left", "25% right"]);
});

test("the strips are put together like the groups", () => {
  const words = (all: Strips[]): string => all.map((s) => `${s.at}${s.inside ? `(${words(s.inside)})` : ""}`).join(" ");
  assert.equal(words(stripsOf(make("a b> c>> d> e f>").tracks)), "0(1(2) 3) 4(5)");
  assert.deepEqual(make("a b>").tracks.map(deepOf), [0, 1]);
});

test("another window shows what was done there before the studio has said so", () => {
  const g = make("a b");
  const board = { ...g, mono: false, dim: false, seen: { mixer: 4 } } as unknown as Board;
  const sent: Sent[] = [
    { from: "mixer", n: 4, op: { do: "strip", id: 1, set: { volume: 0.1 } } },
    { from: "mixer", n: 5, op: { do: "strip", id: 1, set: { volume: 0.5 } } },
    { from: "mixer", n: 6, op: { do: "mono" } },
  ];
  const left = waitingFor(board, sent);
  assert.deepEqual(left.map((s) => s.n), [5, 6]);
  const now = ahead(board, left);
  assert.deepEqual([now.tracks[0].volume, now.mono, now.names], [0.5, true, board.names]);
});

test("a fader goes back to where a level was, and has fine steps when it's quiet", () => {
  for (const level of [0, 0.01, 0.25, 1, 2]) assert.ok(Math.abs(faderLevel(faderPlace(level, 2), 2) - level) < 1e-3, String(level));
  assert.equal(faderLevel(1.4, 2), 2);
  assert.equal(faderLevel(-1, 2), 0);
  assert.ok(faderPlace(0.1, 2) > 0.2);
});

test("the place is written in bars and beats, and in minutes", () => {
  assert.equal(barText(0, 4), "1 . 1 . 1");
  assert.equal(barText(17, 4), "5 . 2 . 1");
  assert.equal(barText(3.5, 3), "2 . 1 . 3");
  assert.equal(timeText(8.5), "0:08.5");
  assert.equal(timeText(61.3), "1:01.3");
});

test("a panel goes to the nearest side, or out of the window", () => {
  const [box, all] = [{ left: 0, top: 50, width: 1000, height: 750 }, { width: 1000, height: 800 }];
  assert.equal(spotUnder({ x: 500, y: 60 }, box, all), "top");
  assert.equal(spotUnder({ x: 500, y: 790 }, box, all), "bottom");
  assert.equal(spotUnder({ x: 10, y: 400 }, box, all), "left");
  assert.equal(spotUnder({ x: 990, y: 400 }, box, all), "right");
  assert.equal(spotUnder({ x: 1040, y: 400 }, box, all), "out");
  const mixer = { left: 0, top: 500, width: 900, height: 300 };
  assert.equal(spotUnder({ x: 500, y: 520 }, box, all, mixer), "mixer", "the transport can go on the mixer");
  assert.equal(spotUnder({ x: 500, y: 480 }, box, all, mixer), "bottom");
  assert.equal(spotUnder({ x: 950, y: 600 }, box, all, mixer), "right");
  assert.equal(spotUnder({ x: 500, y: 820 }, box, all, mixer), "out");
});
