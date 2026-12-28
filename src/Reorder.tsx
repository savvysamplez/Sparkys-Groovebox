// Dragging the rows of a list into a different order, or moving them with the arrow keys.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Icon } from "./icons";

/** `keys` name the rows in order. The list gets `list` as its ref, and each row `data-row`. */
export function useReorder(keys: number[], onMove: (key: number, to: number) => void) {
  const list = useRef<HTMLOListElement>(null);
  /** The row being dragged, and the gap it would drop into. */
  const [drag, setDrag] = useState<{ key: number; gap: number } | null>(null);

  const move = (e: PointerEvent) => {
    if (!drag) return;
    const box = list.current!.getBoundingClientRect();
    if (e.clientY < box.top + 24) list.current!.scrollTop -= 8;
    if (e.clientY > box.bottom - 24) list.current!.scrollTop += 8;
    const rows = [...list.current!.querySelectorAll<HTMLElement>("li[data-row]")];
    const gap = rows.filter((row) => {
      const { top, height } = row.getBoundingClientRect();
      return top + height / 2 < e.clientY;
    }).length;
    setDrag({ ...drag, gap });
  };
  const drop = () => {
    if (!drag) return;
    const from = keys.indexOf(drag.key);
    const to = drag.gap > from ? drag.gap - 1 : drag.gap;
    if (from >= 0 && to !== from) onMove(drag.key, to);
    setDrag(null);
  };
  const arrows = (e: KeyboardEvent, key: number, index: number) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (e.key === "Escape") setDrag(null);
    if (!step) return;
    e.preventDefault();
    onMove(key, Math.min(keys.length - 1, Math.max(0, index + step)));
  };

  /** Shows which row is being dragged, and where it would go. */
  const look = (key: number, index: number) =>
    [drag?.key === key && "drag", drag && (drag.gap === index ? "above" : drag.gap === keys.length && index === keys.length - 1 && "below")].filter(Boolean).join(" ");
  const handle = (key: number, index: number, name = "") => (
    <button
      className="handle"
      aria-label={`Move ${name}. Use the up and down arrows.`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ key, gap: index });
      }}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => arrows(e, key, index)}
    >
      <Icon name="grip" />
    </button>
  );
  return { list, look, handle };
}
