// Switches, sliders and knobs, and the choices that more than one page has.

import { createContext, useContext, useRef, type CSSProperties } from "react";
import { Icon, type IconName } from "./icons";
import type { Controls } from "./look";
import type { Grid } from "./snippet";
import { tip } from "./Tip";
import { dragged, howToDrag, notch, useTurn } from "./turning";
import { settingsNow, useSettings } from "./using";

/** How much a grab can take, in seconds. */
const LENGTHS = [30, 45, 60, 90, 120];
export const GRAB = 60;

/** Chooses how much a grab takes. */
export function GrabLength({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  const name = (s: number) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${s / 60} minutes`);
  return (
    <select className="box" aria-label="How much the Groovebox Grabber takes" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {LENGTHS.map((s) => (
        <option key={s} value={s}>
          {name(s)}
        </option>
      ))}
    </select>
  );
}

export const GRID: Grid = "beats";
const GRIDS: [Grid, string][] = [["off", "Off"], ["bars", "Bars"], ["beats", "Beats"], ["halves", "Half beats"], ["quarters", "Quarter beats"]];

/** Chooses which lines show over a sample. */
export function GridChoice({ value, name: label = "Lines on samples", onChange }: { value: Grid; name?: string; onChange: (grid: Grid) => void }) {
  return (
    <select className="box" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Grid)}>
      {GRIDS.map(([grid, name]) => (
        <option key={grid} value={grid}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** With Shift or Ctrl held, things follow the mouse slowly or very slowly. */
export const paceOf = (e: { ctrlKey: boolean; shiftKey: boolean }) => (e.ctrlKey ? settingsNow().ctrlPace : e.shiftKey ? settingsNow().shiftPace : 1);

export const percent = (x: number) => `${Math.round(x * 100)}%`;
export const time = (x: number) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`);

export function Switch({ name, hint, on, onFlip }: { name: string; hint?: string; on: boolean; onFlip: () => void }) {
  return (
    <label className="flip" title={hint}>
      {name}
      <button className="switch" role="switch" aria-label={name} aria-checked={on} onClick={onFlip} />
    </label>
  );
}

/** One of a few things, side by side. */
export function Choice<T extends string>({ name, value, all, onChange }: { name: string; value: T; all: readonly (readonly [T, string])[]; onChange: (to: T) => void }) {
  return (
    <div className="which" role="radiogroup" aria-label={name}>
      {all.map(([one, text]) => (
        <button key={one} role="radio" aria-checked={one === value} onClick={() => onChange(one)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Which of the two the `Dial`s are. */
export const ControlsContext = createContext<Controls>("sliders");

type DialProps = {
  name: string;
  /** Shown in place of the name, which then only pops up. */
  icon?: IconName;
  /** What a screen reader says, if the name isn't enough by itself. */
  label?: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  /** What a double-click puts it back to. */
  plain: number;
  /** Over 1, there's more room for the small numbers. */
  bend?: number;
  show: (x: number) => string;
  hint?: string;
  off?: boolean;
  onChange: (x: number) => void;
};

/** A slider or a knob that says what it's set to. */
export function Dial({ name, icon, label = name, value, min = 0, max, step, plain, bend = 1, show, hint, off, onChange }: DialProps) {
  const knob = useContext(ControlsContext) === "knobs";
  const placeOf = (x: number) => Math.max(0, Math.min(1, (x - min) / (max - min))) ** (1 / bend);
  const valueAt = (place: number) => Number((min + Math.round((Math.max(0, Math.min(1, place)) ** bend * (max - min)) / step) * step).toFixed(6));
  const set = (x: number) => {
    const to = Math.max(min, Math.min(max, x));
    if (to !== value) onChange(to);
  };
  const place = placeOf(value);
  const drag = useRef<{ x: number; y: number; place: number } | null>(null);
  const settings = useSettings();
  const about = [hint, settings.doubleBack && "Double-click to put it back."].filter(Boolean).join(". ");
  /** Moves it along by a part of its length, and always by one step at least. */
  const nudge = (way: number, by: number) => {
    const moved = valueAt(place + way * by);
    set((moved - value) * way > 0 ? moved : value + way * step);
  };
  const box = useTurn<HTMLDivElement & HTMLLabelElement>(off ? null : (way, slow) => nudge(way, notch((max - min) / step, slow) * settings.wheelSize));
  if (!knob) {
    return (
      <label ref={box} className={off ? "slide off" : "slide"} {...tip(label, about)}>
        <span>{icon ? <Icon name={icon} /> : name}</span>
        <input
          type="range"
          aria-label={label}
          aria-valuetext={show(value)}
          disabled={off}
          min={0}
          max={1}
          step={bend === 1 ? step / (max - min) : 0.002}
          value={place}
          style={{ "--level": `${place * 100}%` } as CSSProperties}
          onChange={(e) => set(valueAt(Number(e.target.value)))}
          onDoubleClick={() => set(plain)}
        />
        <output>{show(value)}</output>
      </label>
    );
  }
  const [middle, end] = [placeOf(plain) * 270 - 135, place * 270 - 135];
  const point = (degrees: number, r: number) => `${(r * Math.sin((degrees * Math.PI) / 180)).toFixed(2)} ${(-r * Math.cos((degrees * Math.PI) / 180)).toFixed(2)}`;
  const arc = (from: number, to: number) => `M${point(from, 17)}A17 17 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 17)}`;
  return (
    <div ref={box} className={off ? "dial off" : "dial"} {...tip(label, `${howToDrag(settings)}${settings.wheelTurns ? ", or use the mouse wheel" : ""}. ${about}`)}>
      <span>{icon ? <Icon name={icon} /> : name}</span>
      <div
        className="knob"
        role="slider"
        tabIndex={off ? -1 : 0}
        aria-label={label}
        aria-disabled={off}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={show(value)}
        style={{ "--turn": `${end}deg` } as CSSProperties}
        onPointerDown={(e) => {
          if (e.button !== 0 || off) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, place };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.place = Math.max(0, Math.min(1, d.place + dragged({ x: e.clientX, y: e.clientY }, d, e.currentTarget.getBoundingClientRect(), settings) * paceOf(e)));
          [d.x, d.y] = [e.clientX, e.clientY];
          set(valueAt(d.place));
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={() => off || set(plain)}
        onKeyDown={(e) => {
          const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
          if (off || (!way && e.key !== "Home")) return;
          e.preventDefault();
          if (!way) return set(plain);
          nudge(way, 0.02);
        }}
      >
        <svg viewBox="-20 -20 40 40" aria-hidden="true">
          <path d={arc(-135, 135)} stroke="var(--edge)" />
          {Math.abs(end - middle) > 1 && <path d={arc(Math.min(middle, end), Math.max(middle, end))} stroke="var(--mine,var(--blue))" />}
          <circle r="12.5" fill="var(--button)" stroke="var(--rim)" />
          <path className="djPoint" d="M0 -5V-11.5" />
        </svg>
      </div>
      <output>{show(value)}</output>
    </div>
  );
}
