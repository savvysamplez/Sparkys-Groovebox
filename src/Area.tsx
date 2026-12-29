// What every area of the window has in common: being lit when it's in use, and filling the window.

import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { Sizes } from "./engine";
import { Icon } from "./icons";
import { AREAS, type Area, type Panel } from "./layouts";
import { useKeyOf } from "./shortcuts";
import { tip } from "./Tip";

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
  /** The one area this window is for, if it isn't the main window. */
  only: Area | null;
  /** Gives an area a window of its own, or from there, puts it back. */
  onPop: (area: Area) => void;
  /** Grab now and Other apps, for the sampler, and for a window that doesn't have the top. */
  catching: ReactNode;
};

export const AreasContext = createContext<Areas | null>(null);
export const useAreas = () => useContext(AreasContext)!;

/** What goes on an area's outside element. */
export function useArea(area: Area, className: string) {
  const { active, big, onBig, only } = useAreas();
  const flip = (e: MouseEvent) => {
    const on = e.target as Element;
    if (on.closest(".heading, .cutName, .turntable") && !on.closest("button, input, select, label, dialog, .arm")) onBig(big === area ? null : area);
  };
  return {
    "data-area": area,
    className: [className, active === area && "lit", big === area && "alone"].filter(Boolean).join(" "),
    onDoubleClick: AREAS[area].grows && !only ? flip : undefined,
  };
}

/** The buttons that give an area the window to itself, or a window of its own. */
export function Grow({ area }: { area: Area }) {
  const { big, onBig, only, onPop } = useAreas();
  const on = big === area;
  const name = only ? "Put it back" : "Own window";
  const pop = AREAS[area].pops && (
    <button className="size" aria-label={name} {...tip(name, only ? "Show it in the main window again" : "Move it to a window of its own, which can go on another screen")} onClick={() => onPop(area)}>
      <Icon name={only ? "putBack" : "popOut"} />
    </button>
  );
  if (only) return pop;
  return (
    <>
      {pop}
      <button className="size" aria-label={on ? "Make it small again" : "Make it bigger"} title={on ? "Make it small again (Esc)" : "Make it bigger. A double-click along the top does this too"} onClick={() => onBig(on ? null : area)}>
        <Icon name={on ? "shrink" : "grow"} />
      </button>
    </>
  );
}

/** Where Grab now and Other apps go in an area that has a window of its own. `always` is for the main window too. */
export function Catching({ always = false }: { always?: boolean }) {
  const { catching, only } = useAreas();
  return (always || only) && <span className="catching">{catching}</span>;
}

/** Goes back to the songs, which a window of its own doesn't have. */
export function Done({ title, onClick }: { title?: string; onClick: () => void }) {
  if (useAreas().only) return null;
  return (
    <button className="box" title={title} onClick={onClick}>
      Done
    </button>
  );
}

/** Folds a side panel away. */
export function Fold({ panel, name }: { panel: Panel; name: string }) {
  const { onFold, big } = useAreas();
  if (big) return null; // which it always is in a window of its own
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

/** Shows that the key for playing works this button. It's the space bar unless the user has changed it. */
export function SpaceKey({ plays }: { plays: Areas["space"] }) {
  const key = useKeyOf("play");
  return useAreas().space === plays && key ? <kbd className="space">{key}</kbd> : null;
}
