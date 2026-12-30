// What the decks and the mixer are doing while the songs mix themselves, as if someone was working them.
// The engine has mixed the join already (mix.rs), so this only says how it did that, for the screen.

import type { Now } from "./engine";
import { freshMixer, withStrip, type Mixer, type Side } from "./mixer.ts";

type Playing = Pick<Now, "current" | "next" | "mix" | "playing">;
/** `at` is in the song's own seconds. `level` is how much of it is heard, from 0 to 1. */
export type Working = { at: number; speed: number; playing: boolean; level: number; /** The bass knob, from -1 to 0. */ low: number };

const within = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const BLANK: Working = { at: 0, speed: 1, playing: false, level: 0, low: 0 };
/** Seconds that the bass takes to change hands, which is near enough half a beat. */
const SWAP = 0.25;

/** How far across from the first song to the second it is, from 0 to 1. */
export function across({ next, mix }: Pick<Playing, "next" | "mix">, position: number) {
  if (!mix || !next) return 0;
  // An echo leaves the first song behind at once, and the second drops in when that has settled.
  const end = mix.kind === "echoOut" || mix.kind === "cut" ? mix.settled : mix.mixEnd;
  return within((position - mix.mixStart) / Math.max(0.01, end - mix.mixStart));
}

/** The song that's playing, and the one that's coming. */
export function workings(now: Playing, position: number): [Working, Working] {
  const { current, next, mix, playing } = now;
  const over = across(now, position);
  const turn = (over * Math.PI) / 2;
  const first = current ? { ...BLANK, at: within(position, 0, current.seconds), level: Math.cos(turn), playing: playing && over < 1 } : BLANK;
  if (!next) return [first, BLANK];
  if (!mix) return [first, BLANK];
  const { kind, mixStart, mixEnd, settled, total, bStart } = mix;
  const second = { ...BLANK, at: bStart, level: Math.sin(turn) };
  const own = total - next.seconds; // when it would have started, at its own speed
  if (kind === "echoOut" || kind === "cut") {
    if (position >= mixStart) first.playing = false;
    if (position >= settled) (second.at = position - own), (second.playing = playing);
  } else if (position >= mixStart) {
    second.playing = playing;
    // While its speed is changed, this is as near as the eye can tell.
    second.at = position >= settled ? position - own : bStart + (settled - own - bStart) * within((position - mixStart) / Math.max(0.1, settled - mixStart));
  }
  if (kind === "beatMatch") {
    // It eases back to its own speed after the mix.
    const eased = within((position - mixEnd) / Math.max(0.1, settled - mixEnd));
    second.speed = 1 + ((mix.change ?? 0) / 100) * (1 - eased * eased * (3 - 2 * eased));
    // Only one of them has its bass at a time, and it changes hands half way.
    const swapped = within((position - (mixStart + mixEnd) / 2) / SWAP + 1);
    first.low = -swapped || 0;
    second.low = swapped - 1;
  }
  second.at = within(second.at, 0, next.seconds);
  return [first, second];
}

/** Where the mixer's knobs would be. `on` is the deck with the song that's playing. */
export function mixerFor(now: Playing, position: number, on: Side): Mixer {
  const [first, second] = workings(now, position);
  const over = across(now, position);
  let mixer = { ...freshMixer(true), cross: !now.current ? 0.5 : on === 0 ? over : 1 - over };
  for (const [side, { low }] of [[on, first], [on === 0 ? 1 : 0, second]] as [Side, Working][]) mixer = withStrip(mixer, side, { eq: [low, 0, 0] });
  return mixer;
}
