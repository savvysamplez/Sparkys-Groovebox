// What every area of the window has in common: being lit when it's in use, and filling the window.

import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { Sizes } from "./engine";
import { Icon } from "./icons";
import { AREAS, type Area, type Panel } from "./layouts";

type Areas = {
  /** The one that's in use, which the keys work. */
  active: Area;
  big: Area | null;
  onBig: (area: Area | null) => void;
  onFold: (panel: Panel) => void;
  sizes: Sizes;
  onSizes: (sizes: Sizes) => void;
  /** What the space bar plays and stops. */
  space: "tune" | "sample" | "groove" | "deck";
};

export const AreasContext = createContext<Areas | null>(null);
export const useAreas = () => useContext(AreasContext)!;

/** What goes on an area's outside element. */
export function useArea(area: Area, className: string) {
  const { active, big, onBig } = useAreas();
  const flip = (e: MouseEvent) => {
    const on = e.target as Element;
    if (on.closest(".heading, .cutName, .turntable") && !on.closest("button, input, select, label, dialog, .arm")) onBig(big === area ? null : area);
  };
  return {
    "data-area": area,
    className: [className, active === area && "lit", big === area && "alone"].filter(Boolean).join(" "),
    onDoubleClick: AREAS[area].grows ? flip : undefined,
  };
}

/** The button that gives an area the window to itself. */
export function Grow({ area }: { area: Area }) {
  const { big, onBig } = useAreas();
  const on = big === area;
  return (
    <button className="size" aria-label={on ? "Make it small again" : "Make it bigger"} title={on ? "Make it small again (Esc)" : "Make it bigger. A double-click along the top does this too"} onClick={() => onBig(on ? null : area)}>
      <Icon name={on ? "shrink" : "grow"} />
    </button>
  );
}

/** Folds a side panel away. */
export function Fold({ panel, name }: { panel: Panel; name: string }) {
  const { onFold, big } = useAreas();
  if (big) return null;
  return (
    <button className={`size fold on-${panel}`} aria-label={`Fold away the ${name}`} title={`Fold away the ${name}`} onClick={() => onFold(panel)}>
      <Icon name="more" />
    </button>
  );
}

/** What's left of a side panel that's folded away. */
export function Folded({ panel, name }: { panel: Panel; name: string }) {
  const { onFold } = useAreas();
  return (
    <button className={`folded on-${panel}`} title={`Show the ${name}`} aria-label={`Show the ${name}`} onClick={() => onFold(panel)}>
      <Icon name="more" />
      <span>{name}</span>
    </button>
  );
}

/** Shows that the space bar works this button. */
export function SpaceKey({ plays, children }: { plays: Areas["space"]; children?: ReactNode }) {
  return useAreas().space === plays ? <kbd className="space">{children ?? "Space"}</kbd> : null;
}
