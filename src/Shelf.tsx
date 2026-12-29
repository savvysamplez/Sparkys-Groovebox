// The user's samples, which can be clicked, or dragged on to pads and tracks.

import type { MouseEvent } from "react";
import { useColours } from "./coloured";
import { pickUp } from "./Drag";
import type { Sample } from "./engine";

type Props = {
  made: Sample[];
  /** The path of the one that's open. */
  chosen?: string;
  hint: string;
  onPick: (sample: Sample) => void;
  onMenu: (e: MouseEvent, sample: Sample) => void;
};

export function Shelf({ made, chosen, hint, onPick, onMenu }: Props) {
  const colour = useColours(made.map((m) => m.path));
  return [...new Set(made.map((m) => m.category))].map((category) => (
    <div className="shelf" key={category}>
      <small>{category || "No category"}</small>
      {made
        .filter((m) => m.category === category)
        .map((sample) => (
          <button
            key={sample.path}
            className={chosen === sample.path ? "box chosen" : "box"}
            title={hint}
            style={colour(sample.path)}
            onPointerDown={(e) => e.button === 0 && pickUp(e, { name: sample.name, sample })}
            onClick={() => onPick(sample)}
            onContextMenu={(e) => (e.preventDefault(), onMenu(e, sample))}
          >
            <i className="tone" />
            <span className="name">{sample.name}</span>
          </button>
        ))}
    </div>
  ));
}

/** Every sample under its category, for a menu. */
export const byCategory = (made: Sample[], pick: (sample: Sample) => void) =>
  made.flatMap((sample, i) => [
    ...(sample.category !== made[i - 1]?.category || i === 0 ? [{ name: sample.category || "No category", heading: true }] : []),
    { name: sample.name, act: () => pick(sample) },
  ]);
