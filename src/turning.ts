// The mouse wheel turns whatever knob or slider it's over. A plain slider needs nothing for it to work,
// and useTurn is for anything that's made another way.

import { useEffect, useRef } from "react";
import type { Settings } from "./settings.ts";
import { settingsNow } from "./using.ts";

/** `way` is 1 for up, and `slow` is while Shift is held. */
export type Turn = (way: 1 | -1, slow: boolean) => void;

const turns = new WeakMap<Element, { current: Turn | null }>();

/** Gives what the wheel turns. Put what comes back on it as its `ref`. With `null` the wheel does nothing. */
export function useTurn<T extends Element>(turn: Turn | null) {
  const box = useRef<T>(null);
  const latest = useRef(turn);
  latest.current = turn;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    turns.set(el, latest);
    return () => void turns.delete(el);
  });
  return box;
}

/** How far along a slider one notch goes, from 0 to 1. It's 5 in 100, or one step if they're big. */
export const notch = (steps: number, slow: boolean) => (slow ? 0.005 : steps <= 60 ? 1 / steps : 0.05);

type Slider = { value: number; min: number; max: number; step: number };
/** Where a notch takes a slider, which is always at least one step and never past its ends. */
export function turnedTo({ value, min, max, step }: Slider, way: 1 | -1, slow: boolean, by = notch((max - min) / step, slow) * settingsNow().wheelSize * (max - min)) {
  const far = Math.max(step, Math.round(by / step) * step);
  return Number(Math.max(min, Math.min(max, value + way * far)).toFixed(6));
}

const number = (text: string, other: number) => (text === "" || Number.isNaN(Number(text)) ? other : Number(text));
/** Moves one of the browser's own sliders, just as the user would. `data-notch` says how far, if the usual is too much. */
function slide(el: HTMLInputElement, way: 1 | -1, slow: boolean) {
  const step = number(el.step, 1);
  const own = el.dataset.notch ? (slow ? step : Number(el.dataset.notch)) : undefined;
  const to = turnedTo({ value: Number(el.value), min: number(el.min, 0), max: number(el.max, 100), step }, way, slow, own);
  if (to === Number(el.value)) return;
  // React only hears about it if the value is set the browser's way.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(to));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function turnFor(on: Element | null): Turn | null {
  for (let el = on; el; el = el.parentElement) {
    const own = turns.get(el);
    if (own) return own.current;
    if (el instanceof HTMLInputElement && el.type === "range") {
      const slider = el;
      return el.disabled ? null : (way, slow) => slide(slider, way, slow);
    }
  }
  return null;
}

/** How far a drag has turned a knob, where 1 is from one end to the other. `short` is for one that goes further for the same drag. */
export function dragged(to: Point, from: Point, knob: Box, { knobDrag, knobTravel }: Pick<Settings, "knobDrag" | "knobTravel">, short = 1) {
  if (knobDrag === "up") return (from.y - to.y) / (knobTravel * short);
  if (knobDrag === "side") return (to.x - from.x) / (knobTravel * short);
  const [x, y] = [knob.left + knob.width / 2, knob.top + knob.height / 2];
  // Right in the middle there's no telling which way it's going.
  if ([to, from].some((p) => Math.hypot(p.x - x, p.y - y) < 4)) return 0;
  const by = ((Math.atan2(to.y - y, to.x - x) - Math.atan2(from.y - y, from.x - x)) * 180) / Math.PI;
  return (by > 180 ? by - 360 : by < -180 ? by + 360 : by) / 270;
}
type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };
export const howToDrag = ({ knobDrag }: Pick<Settings, "knobDrag">) => ({ up: "Drag it up or down", side: "Drag it left or right", round: "Drag round it" })[knobDrag];

/** Starts listening, once for each window. */
export function startTurning() {
  let turned = 0;
  let scrolled = -Infinity;
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.defaultPrevented || !settingsNow().wheelTurns) return; // Ctrl zooms
    const turn = turnFor(e.target as Element);
    // While a page is being scrolled, a slider that comes under the mouse isn't meant.
    if (!turn || e.timeStamp - scrolled < 300) return void (scrolled = e.timeStamp);
    e.preventDefault();
    if (e.buttons !== 0) return; // it's being dragged
    const by = e.deltaY || e.deltaX; // which is what it is with Shift
    if (turned * by < 0) turned = 0;
    turned += by;
    if (Math.abs(turned) < 30) return; // a touchpad sends lots of little ones
    turn(turned < 0 ? 1 : -1, e.shiftKey);
    turned = 0;
  };
  window.addEventListener("wheel", wheel, { passive: false });
  // Each knob and slider puts itself back, so this only has to stop them hearing.
  const twice = (e: Event) => !settingsNow().doubleBack && (e.target as Element).closest("input[type=range], [role=slider]") && e.stopPropagation();
  window.addEventListener("dblclick", twice, true);
}
