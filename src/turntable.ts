// How the turntables move: which record is on which, where the arm is, and how fast it spins.
//
// Sizes are in the drawing's own units, with the middle of the record at 0, 0 and its edge at 100.

import type { Now } from "./engine";

export const PIVOT = { x: 125, y: -75 };
/** From the arm's pivot to its needle. */
export const LENGTH = 140;
/** The first and last grooves, from the middle of the record. */
export const OUTER = 94;
export const INNER = 42;

const REACH = Math.hypot(PIVOT.x, PIVOT.y);
/** Which way the middle of the record is from the pivot, in degrees. */
const INWARD = (Math.atan2(-PIVOT.y, -PIVOT.x) * 180) / Math.PI;
/** 33⅓ turns a minute, in degrees a second. */
const SPEED = 200;
/** How far ahead of a mix the next record gets going, in seconds. */
export const CUE = 5;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** The arm's direction with its needle this far from the middle of the record. */
function towards(radius: number) {
  const cos = (REACH ** 2 + LENGTH ** 2 - radius ** 2) / (2 * REACH * LENGTH);
  return INWARD - (Math.acos(cos) * 180) / Math.PI;
}
/** The arm's direction at a place in the song, from 0 at the outside edge to 1 by the label. */
export const armAt = (progress: number) => towards(OUTER - clamp(progress, 0, 1) * (OUTER - INNER));
/** Off the record, on its clip. */
export const REST = towards(126);
/** The place in the song for an arm pointing this way. */
export function progressAt(arm: number) {
  const radius = Math.sqrt(REACH ** 2 + LENGTH ** 2 - 2 * REACH * LENGTH * Math.cos(((INWARD - arm) * Math.PI) / 180));
  return clamp((OUTER - radius) / (OUTER - INNER), 0, 1);
}

export type Turntable = {
  /** The record that's on it. */
  song: number | null;
  /** How far that record is from being in place, from 0 to 1. */
  away: number;
  arm: number;
  /** 0 is down, 1 is up. */
  lift: number;
  /** 1 is full speed. */
  speed: number;
  /** How far round the record is, in degrees. */
  turn: number;
};

/** What a turntable should be doing. With no `progress`, its arm is at rest. */
export type Wish = { song: number | null; progress: number | null; down: boolean; spinning: boolean };

export const EMPTY: Turntable = { song: null, away: 1, arm: REST, lift: 0, speed: 0, turn: 0 };

/** Moves a turntable on by `seconds`. Gives back the same one if there was nothing to do. */
export function step(old: Turntable, wish: Wish, seconds: number): Turntable {
  let { song, away, arm, lift, speed, turn } = old;
  const changing = song !== wish.song;
  if (changing) {
    // The arm goes back to its clip first, and then the records change over.
    if (song === null || (Math.abs(arm - REST) < 0.01 && lift === 0)) away = Math.min(1, away + seconds / 0.25);
    if (song === null || away === 1) (song = wish.song), (away = 1);
  } else if (song !== null) away = Math.max(0, away - seconds / 0.3);

  const ready = !changing && song !== null && away === 0;
  const target = ready && wish.progress !== null ? armAt(wish.progress) : REST;
  const far = Math.abs(target - arm);
  if (far > 0.5 && lift < 1) lift = Math.min(1, lift + seconds / 0.2);
  else {
    const most = clamp(far * 7, 12, 90) * seconds;
    arm = far <= most ? target : arm + Math.sign(target - arm) * most;
    if (Math.abs(target - arm) <= 0.5) {
      const height = target === REST || wish.down ? 0 : 1;
      lift = height > lift ? Math.min(height, lift + seconds / 0.2) : Math.max(height, lift - seconds / 0.35);
    }
  }

  const full = ready && wish.spinning ? 1 : 0;
  speed += (full - speed) * (1 - Math.exp(-seconds / (full ? 0.25 : 0.4)));
  if (Math.abs(full - speed) < 0.004) speed = full;
  turn = (turn + SPEED * speed * seconds) % 360;

  const same = song === old.song && away === old.away && arm === old.arm && lift === old.lift && speed === old.speed && turn === old.turn;
  return same ? old : { song, away, arm, lift, speed, turn };
}

/** Which turntable, 0 or 1, has the song that's playing. */
export type Seats = { on: 0 | 1; current: number | null; next: number | null };

/** A song stays on the turntable it started on, so the two take turns. */
export function seat(old: Seats, current: number | null, next: number | null): Seats {
  const took = current !== null && current !== old.current && current === old.next;
  return { on: took ? (old.on === 0 ? 1 : 0) : old.on, current, next };
}

/** What the record that's playing and the one that's next should be doing. */
export function wishes(now: Pick<Now, "current" | "next" | "mix" | "playing">, position: number): [Wish, Wish] {
  const { current, next, mix, playing } = now;
  // Once it's faded out its arm goes back, though the next song may still be getting back to its own speed.
  const over = !!mix && !!next && position >= mix.mixEnd;
  const first: Wish = {
    song: current?.id ?? null,
    progress: current && current.seconds > 0 && !over ? position / current.seconds : null,
    down: true,
    spinning: playing && !over,
  };
  const second: Wish = { song: next?.id ?? null, progress: null, down: false, spinning: false };
  if (next && mix && next.seconds > 0 && position >= mix.mixStart - CUE) {
    // Its speed may be changed at first, so until it settles this is as near as the eye can tell.
    const settled = mix.settled - (mix.total - next.seconds);
    const through = clamp((position - mix.mixStart) / Math.max(0.1, mix.settled - mix.mixStart), 0, 1);
    const at = position >= mix.settled ? position - (mix.total - next.seconds) : mix.bStart + (settled - mix.bStart) * through;
    second.progress = at / next.seconds;
    second.down = position >= mix.mixStart;
    second.spinning = playing;
  }
  return [first, second];
}
