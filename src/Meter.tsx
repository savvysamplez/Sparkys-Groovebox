// A little green display, like the graphic equalisers on a 1990s hi-fi, that moves while
// another app's sound is coming through the Groovebox, so it's plain to see that it is.

import { useEffect, useRef } from "react";
import { engine } from "./engine";
import { drawings, useDrawings } from "./themed";

/** The first of each bar's frequencies, about 43 Hz apart, and where the last one ends. */
const EDGES = [1, 3, 6, 12, 24, 48, 96, 192, 372];
const BARS = EDGES.length - 1;
/** Each bar is a stack of this many blocks. */
const BLOCKS = 8;
/** How long a peak hangs before it drops, in twentieths of a second. */
const HANG = 12;

/** `from` names the apps that are coming through, and is empty when none are. */
export function Meter({ from }: { from: string[] }) {
  const screen = useRef<HTMLCanvasElement>(null);
  const moving = from.length > 0;
  const look = useDrawings();
  useEffect(() => {
    const none = () => Array<number>(BARS).fill(0);
    let [levels, peaks, hangs, asking, over] = [none(), none(), none(), false, false];
    draw(screen.current!, levels, peaks);
    if (!moving) return;
    const timer = setInterval(() => {
      if (asking || document.hidden) return;
      asking = true;
      engine
        .heard()
        .then((sound) => {
          if (over) return;
          const now = loudness(new Uint8Array(sound));
          levels = levels.map((old, i) => Math.max(now[i], old - 0.1)); // up at once, and down gently
          peaks = peaks.map((peak, i) => {
            const top = Math.max(1, Math.round(levels[i] * BLOCKS));
            if (top >= peak) return ((hangs[i] = HANG), top);
            return hangs[i]-- > 0 ? peak : peak - 0.5;
          });
          draw(screen.current!, levels, peaks);
        }, () => {})
        .finally(() => (asking = false));
    }, 50);
    return () => {
      over = true;
      clearInterval(timer);
      draw(screen.current!, none(), none());
    };
  }, [moving, look]);
  const title = moving ? `Coming through the Groovebox: ${from.join(", ")}` : "Lights up while another app is playing through the Groovebox";
  return (
    <span className="meter" title={title}>
      <canvas ref={screen} role="img" aria-label={title} />
    </span>
  );
}

/** Lights each bar's blocks up to its level, and the one where it last peaked. */
function draw(canvas: HTMLCanvasElement, levels: number[], peaks: number[]) {
  // Whole dots of the screen, so that the blocks stay sharp.
  const dot = window.devicePixelRatio || 1;
  const [across, down, gap] = [Math.round(5 * dot), Math.round(4 * dot), Math.max(1, Math.round(dot))];
  const [width, height] = [BARS * across - gap, BLOCKS * down - gap];
  canvas.width = width; // which also wipes it
  canvas.height = height;
  canvas.style.width = `${width / dot}px`;
  canvas.style.height = `${height / dot}px`;
  const c = canvas.getContext("2d")!;
  const colours = drawings();
  levels.forEach((level, bar) => {
    const lit = level > 0 ? Math.max(1, Math.round(level * BLOCKS)) : 0;
    const peak = Math.ceil(peaks[bar]);
    for (let block = 1; block <= BLOCKS; block++) {
      c.fillStyle = block === peak && peak > lit ? colours.peak : block <= lit ? colours.lit : colours.unlit;
      c.fillRect(bar * across, height - block * down + gap, across - gap, down - gap);
    }
  });
}

/** How tall each bar should be, from all of the left side then all of the right. */
function loudness(sound: Uint8Array) {
  const size = sound.length / 2;
  const real = Float64Array.from({ length: size }, (_, i) => ((sound[i] + sound[i + size]) / 256 - 1) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)));
  const other = new Float64Array(size);
  split(real, other);
  return EDGES.slice(1).map((end, band) => {
    let most = 0;
    for (let i = EDGES[band]; i < end; i++) most = Math.max(most, Math.hypot(real[i], other[i]));
    // High notes carry less than low ones, so they're lifted a little to move as much.
    const decibels = 20 * Math.log10(most / (size / 4) + 1e-9) + band * 3;
    return Math.min(1, Math.max(0, 1 + decibels / 48));
  });
}

/** Splits sound into its frequencies, where it is (a fast Fourier transform). */
function split(real: Float64Array, other: Float64Array) {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let width = 2; width <= size; width *= 2) {
    for (let k = 0; k < width / 2; k++) {
      const [c, s] = [Math.cos((-2 * Math.PI * k) / width), Math.sin((-2 * Math.PI * k) / width)];
      for (let a = k; a < size; a += width) {
        const b = a + width / 2;
        const [x, y] = [real[b] * c - other[b] * s, real[b] * s + other[b] * c];
        [real[b], other[b]] = [real[a] - x, other[a] - y];
        [real[a], other[a]] = [real[a] + x, other[a] + y];
      }
    }
  }
}
