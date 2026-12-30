// Draws something that moves, as many times a second as the options say.

import { settingsNow } from "./using.ts";

/** Whether it's time for another picture, when the last was at `last`. A screen isn't quite even, so it's a little early. */
export const isDue = (time: number, last: number, most: number) => most === 0 || time - last >= 1000 / most - 4;

/** Calls `draw` for each picture until what it gives back is called. */
export function eachPicture(draw: (time: number) => void) {
  let last = -Infinity;
  const next = (time: number) => {
    frame = requestAnimationFrame(next);
    if (!isDue(time, last, settingsNow().frames)) return;
    last = time;
    draw(time);
  };
  let frame = requestAnimationFrame(next);
  return () => cancelAnimationFrame(frame);
}
