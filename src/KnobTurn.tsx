// The round part of a knob in the rack, which is turned the way the options say, and the rings round one that
// something moves.

import { useRef, type CSSProperties, type ReactNode } from "react";
import { paceOf } from "./Controls";
import { useClock } from "./meters";
import { levelAt, rangeOf, type Mark } from "./movers";
import { tip } from "./Tip";
import { dragged, howToDrag } from "./turning";
import { useSettings } from "./using";

const degrees = (value: number) => value * 270 - 135;
const spot = (value: number, r: number): [number, number] => [r * Math.sin((degrees(value) * Math.PI) / 180), -r * Math.cos((degrees(value) * Math.PI) / 180)];
/** Part of the way round, from one place to another, which are both from 0 to 1. */
export function arc(from: number, to: number, r = 17) {
  const point = (value: number) => spot(value, r).map((n) => n.toFixed(2)).join(" ");
  return `M${point(from)}A${r} ${r} 0 ${(to - from) * 270 > 180 ? 1 : 0} 1 ${point(to)}`;
}

type Props = {
  label: string;
  /** What it's at, in words. */
  text: string;
  /** What a drag does, after how to do it. */
  hint: string;
  /** Where it points, from 0 to 1. */
  at: number;
  /** What a drag changes, if that isn't where it points, and how far down it goes. */
  value?: number;
  low?: number;
  onSet: (to: number) => void;
  onNudge: (way: number, by: number) => void;
  onBack?: () => void;
  onHold?: (held: boolean) => void;
  children?: ReactNode;
  over?: ReactNode;
};
export function KnobTurn({ label, text, hint, at, value = at, low = 0, onSet, onNudge, onBack, onHold, children, over }: Props) {
  const settings = useSettings();
  const drag = useRef<{ x: number; y: number; place: number } | null>(null);
  return (
    <div
      className="pkTurn" role="slider" tabIndex={0}
      aria-label={label} aria-valuemin={low} aria-valuemax={1} aria-valuenow={Number(value.toFixed(4))} aria-valuetext={text}
      {...tip(label, `${howToDrag(settings)}${settings.wheelTurns ? ", or use the mouse wheel" : ""}${hint}`)}
      style={{ "--turn": `${degrees(at)}deg` } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, place: value };
        onHold?.(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const place = Math.max(low, Math.min(1, d.place + dragged({ x: e.clientX, y: e.clientY }, d, e.currentTarget.getBoundingClientRect(), settings) * paceOf(e)));
        [d.x, d.y] = [e.clientX, e.clientY];
        if (place === d.place) return;
        d.place = place;
        onSet(place);
      }}
      onLostPointerCapture={() => {
        if (!drag.current) return;
        drag.current = null;
        onHold?.(false);
      }}
      onDoubleClick={onBack}
      onKeyDown={(e) => {
        const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (!way && e.key !== "Home") return;
        e.preventDefault();
        e.stopPropagation();
        if (way) onNudge(way, 0.02);
        else onBack?.();
      }}
    >
      <svg viewBox="-20 -20 40 40" aria-hidden="true">{children}</svg>
      <i />
      {over}
    </div>
  );
}

/** How far each thing that moves a knob takes it from where the user has it, and a dot where that puts it now. */
export function Rings({ marks, value, tones }: { marks: Mark[]; value: number; tones: Map<number, string> }) {
  const { stMoveShow } = useSettings();
  const dot = useRef<SVGCircleElement>(null);
  const on = marks.filter((m) => m.on);
  useClock((beats, seconds) => {
    const to = Math.max(0, Math.min(1, on.reduce((sum, { mover, move }) => sum + move.amount * levelAt(mover, beats, seconds), value)));
    const [x, y] = spot(to, 21.5);
    dot.current?.setAttribute("cx", x.toFixed(2));
    dot.current?.setAttribute("cy", y.toFixed(2));
  }, stMoveShow && on.some((m) => m.mover.wave));
  return (
    <>
      {marks.map(({ mover, move, on }, i) => {
        const [from, to] = rangeOf(mover, move.amount, value);
        return to - from > 0.004 && <path key={mover.key} className={on ? "ring" : "ring rests"} d={arc(from, to, 21.5 + Math.min(i, 2) * 2.6)} stroke={tones.get(mover.key)} />;
      })}
      {stMoveShow && on.length > 0 && <circle ref={dot} className="now" r="2.5" stroke={tones.get(on[0].mover.key)} />}
    </>
  );
}
