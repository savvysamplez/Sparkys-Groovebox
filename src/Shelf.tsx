// The user's samples, which can be clicked, or dragged on to pads and tracks.

import { useRef, useState, type MouseEvent } from "react";
import type { Sample } from "./engine";
import type { Point } from "./Drag";

type Props = {
  made: Sample[];
  /** The path of the one that's open. */
  chosen?: string;
  hint: string;
  onPick: (sample: Sample) => void;
  /** Where one is while it's being dragged, and `null` once it isn't. */
  onCarry: (sample: Sample | null, at: Point) => void;
  onDrop: (sample: Sample, at: Point) => void;
  onMenu: (e: MouseEvent, sample: Sample) => void;
};

export function Shelf({ made, chosen, hint, onPick, onCarry, onDrop, onMenu }: Props) {
  const picked = useRef<(Point & { moving: boolean }) | null>(null);
  const [carried, setCarried] = useState<(Point & { sample: Sample }) | null>(null);
  const letGo = () => {
    picked.current = null;
    setCarried(null);
    onCarry(null, { x: 0, y: 0 });
  };
  return (
    <>
      {[...new Set(made.map((m) => m.category))].map((category) => (
        <div className="shelf" key={category}>
          <small>{category || "No category"}</small>
          {made
            .filter((m) => m.category === category)
            .map((sample) => (
              <button
                key={sample.path}
                className={chosen === sample.path ? "box chosen" : "box"}
                title={hint}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  picked.current = { x: e.clientX, y: e.clientY, moving: false };
                }}
                onPointerMove={(e) => {
                  const p = picked.current;
                  if (!p) return;
                  if (e.buttons === 0) return letGo(); // it was let go of somewhere else
                  const at = { x: e.clientX, y: e.clientY };
                  p.moving ||= Math.hypot(at.x - p.x, at.y - p.y) > 6;
                  if (!p.moving) return;
                  setCarried({ sample, ...at });
                  onCarry(sample, at);
                }}
                onPointerUp={(e) => {
                  const p = picked.current;
                  letGo();
                  if (p?.moving) onDrop(sample, { x: e.clientX, y: e.clientY });
                  else if (p) onPick(sample);
                }}
                onPointerCancel={letGo}
                onLostPointerCapture={() => picked.current && letGo()}
                onClick={(e) => e.detail === 0 && onPick(sample)}
                onContextMenu={(e) => (e.preventDefault(), onMenu(e, sample))}
              >
                <span className="name">{sample.name}</span>
              </button>
            ))}
        </div>
      ))}
      {carried && (
        <div className="carried" style={{ left: carried.x + 12, top: carried.y + 10 }}>
          {carried.sample.name}
        </div>
      )}
    </>
  );
}

/** Every sample under its category, for a menu. */
export const byCategory = (made: Sample[], pick: (sample: Sample) => void) =>
  made.flatMap((sample, i) => [
    ...(sample.category !== made[i - 1]?.category || i === 0 ? [{ name: sample.category || "No category", heading: true }] : []),
    { name: sample.name, act: () => pick(sample) },
  ]);
