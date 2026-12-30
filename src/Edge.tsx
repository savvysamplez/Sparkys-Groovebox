// An edge between two areas that can be dragged.

import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { useAreas } from "./Area";
import type { Sizes } from "./engine";

type Size = keyof Sizes;
type Props = {
  name: string;
  /** Which size this changes. The styles keep it within reason. */
  which: Size;
  /** What holds the size in its style, and what's as big as it says. */
  holder: string;
  area: string;
  /** Which way it grows. The panel on the right gets wider as its edge goes left. */
  way?: 1 | -1;
};

const sideways = (which: Size) => which === "left" || which === "right" || which === "mixerWide" || which === "insertsWide";
const styleFor = (which: Size) => (which === "mixerWide" ? "--wide" : which === "insertsWide" ? "--effects-wide" : sideways(which) ? `--${which}` : "--height");

/** What to put in the holder's style. */
export const sizeOf = (sizes: Sizes, ...which: Size[]) =>
  Object.fromEntries(which.flatMap((w) => (sizes[w] === undefined ? [] : [[styleFor(w), `${sizes[w]}px`]]))) as CSSProperties;

export function Edge({ name, which, holder, area, way = which === "right" ? -1 : 1 }: Props) {
  const { sizes, onSizes } = useAreas();
  const across = sideways(which);
  const placeOf = (e: PointerEvent) => (across ? e.clientX : e.clientY);
  const measure = (el: HTMLElement) => el.getBoundingClientRect()[across ? "width" : "height"];
  const drag = useRef<{ began: number; size: number; moved: boolean; box: HTMLElement; sized: HTMLElement } | null>(null);
  const find = (edge: HTMLElement) => {
    const box = edge.closest<HTMLElement>(holder)!;
    return { box, sized: box.querySelector<HTMLElement>(area)! };
  };
  const set = (box: HTMLElement, size: number | undefined) =>
    size === undefined ? box.style.removeProperty(styleFor(which)) : box.style.setProperty(styleFor(which), `${Math.round(size)}px`);
  // What it came to is what's kept, so that an edge taken too far doesn't have to be brought all the way back.
  const keep = (box: HTMLElement, sized: HTMLElement) => {
    const size = Math.round(measure(sized));
    set(box, size);
    onSizes({ ...sizes, [which]: size });
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { box, sized } = find(e.currentTarget);
    drag.current = { began: placeOf(e), size: measure(sized), moved: false, box, sized };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(placeOf(e) - d.began) < 3)) return;
    d.moved = true;
    set(d.box, Math.max(0, d.size + (placeOf(e) - d.began) * way));
  };
  const up = () => {
    if (drag.current?.moved) keep(drag.current.box, drag.current.sized);
    drag.current = null;
  };
  const cancel = () => {
    if (drag.current) set(drag.current.box, sizes[which]);
    drag.current = null;
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = (across ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key as "ArrowLeft"];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const { box, sized } = find(e.currentTarget);
    set(box, measure(sized) + step * way * 16);
    keep(box, sized);
  };
  return (
    <div
      className={across ? `divider across on-${which}` : "divider"}
      role="separator"
      aria-orientation={across ? "vertical" : "horizontal"}
      aria-label={name}
      title="Drag to change the size. Double-click to put it back"
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onDoubleClick={() => onSizes({ ...sizes, [which]: undefined })}
      onKeyDown={key}
    />
  );
}
