// How loud everything in the studio is, and where the waves that move knobs have got to. One question to the engine
// does for everything in the window that shows any of it.

import { useEffect, useRef } from "react";
import { engine, type Meters } from "./engine";

const ears = new Set<(heard: Meters) => void>();
let timer = 0;
let asking = false;
export function hear(ear: (heard: Meters) => void) {
  ears.add(ear);
  timer ||= window.setInterval(() => {
    if (asking || document.hidden) return;
    asking = true;
    engine.studioMeters().then((heard) => ears.forEach((one) => one(heard)), () => {}).finally(() => (asking = false));
  }, 40);
  return () => {
    ears.delete(ear);
    if (ears.size > 0) return;
    clearInterval(timer);
    timer = 0;
  };
}

// ---- The beat, drawn as smoothly as the screen can ----

type Draw = (beats: number, seconds: number) => void;
const draws = new Set<Draw>();
/** What the engine said last, and when. */
let said = { beats: 0, seconds: 0, at: 0 };
let moving = false;
/** Beats in a second. */
let pace = 2;
const now = { beats: 0, seconds: 0 };
let frame = 0;
let before = 0;
let stop = () => {};

function told({ runs }: Meters) {
  if (!runs) return;
  const [beats, seconds] = runs;
  const [on, by] = [beats - said.beats, seconds - said.seconds];
  moving = by > 0;
  if (by > 0 && by < 1 && on > 0) pace = on / by; // it goes back when the song goes round
  said = { beats, seconds, at: performance.now() };
}
function step(at: number) {
  frame = requestAnimationFrame(step);
  const by = Math.min(0.1, Math.max(0, at - before) / 1000);
  before = at;
  // It goes on by itself between answers, and leans towards what they say, as those don't come evenly.
  const since = moving ? Math.min(0.2, Math.max(0, at - said.at) / 1000) : 0;
  const lean = (from: number, to: number, on: number) => (!moving || Math.abs(to - from) > 0.2 * Math.max(1, pace) ? to : from + on + (to - from - on) * 0.12);
  now.beats = lean(now.beats, said.beats + since * pace, by * pace);
  now.seconds = lean(now.seconds, said.seconds + since, by);
  draws.forEach((draw) => draw(now.beats, now.seconds));
}

/** Calls `draw` with the beat and the second for every picture on the screen while it's `on`, and once each time it's drawn anew. */
export function useClock(draw: Draw, on: boolean) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => latest.current(now.beats, now.seconds));
  useEffect(() => {
    if (!on) return;
    const mine: Draw = (beats, seconds) => latest.current(beats, seconds);
    if (draws.size === 0) {
      stop = hear(told);
      frame = requestAnimationFrame(step);
    }
    draws.add(mine);
    return () => {
      draws.delete(mine);
      if (draws.size > 0) return;
      cancelAnimationFrame(frame);
      stop();
    };
  }, [on]);
}
