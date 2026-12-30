// The little description that pops up when something is pointed at, or reached with the Tab key.

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent as Pointer, type ReactNode } from "react";
import type { ActionId } from "./actions";
import { Icon, type IconName } from "./icons";
import { keyOf } from "./shortcuts";
import { settingsNow } from "./using";

/** For this long after one has gone, the next comes at once, as when moving along a row. */
const SOON = 400;

/** Gives anything a pop-up. `does` is what it does in the list of shortcuts, so its key shows too. Don't give it a `title` as well, or both show. */
export const tip = (name: string, hint?: string, does?: ActionId) => ({ "data-tip": name, "data-hint": hint, "data-does": does });

type ToolProps = { icon: IconName; name: string; hint?: string; does?: ActionId; /** For one that switches on and off. */ on?: boolean; off?: boolean; className?: string; onClick: (e: MouseEvent<HTMLButtonElement>) => void; /** For one that can be dragged. */ onPointerDown?: (e: Pointer<HTMLButtonElement>) => void; children?: ReactNode };

/** A button that's only an icon. When it's `off` it still says what it is, which a disabled one can't. */
export function Tool({ icon, name, hint, does, on, off, className, onClick, onPointerDown, children }: ToolProps) {
  return (
    <button {...tip(name, hint, does)} className={["box tool", className].filter(Boolean).join(" ")} aria-label={name} aria-description={hint} aria-pressed={on} aria-disabled={off || undefined} onPointerDown={onPointerDown} onClick={(e) => off || onClick(e)}>
      <Icon name={icon} />
      {children}
    </button>
  );
}

type Shown = { on: HTMLElement; name: string; hint?: string; keys?: string };

/** Shows them all. There's one of these in the window. */
export function Tips() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let on: HTMLElement | null = null;
    let timer = 0;
    let showing = false;
    let went = -Infinity;
    const hide = () => {
      clearTimeout(timer);
      if (showing) went = performance.now();
      showing = false;
      setShown(null);
    };
    const show = () => {
      if (!on?.isConnected || !settingsNow().tips) return;
      showing = true;
      setShown({ on, name: on.dataset.tip!, hint: on.dataset.hint, keys: on.dataset.does && settingsNow().tipKeys ? keyOf(on.dataset.does as ActionId) : undefined });
    };
    const find = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null);
    /** Nothing happens if it's the same one, so one that was pressed stays quiet until the mouse has left it. */
    const point = (next: HTMLElement | null, quiet = false) => {
      if (next === on) return;
      hide();
      on = next;
      if (next && !quiet) timer = window.setTimeout(show, performance.now() - went < SOON ? 0 : settingsNow().tipWait * 1000);
    };
    const over = (e: PointerEvent) => e.pointerType !== "touch" && point(find(e), e.buttons !== 0);
    const focus = (e: FocusEvent) => (e.target as Element).matches(":focus-visible") && point(find(e));
    const leave = () => point(null);
    const blur = (e: FocusEvent) => on?.contains(e.target as Node) && point(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("pointerover", over);
    document.documentElement.addEventListener("pointerleave", leave);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", blur);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("blur", leave);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.documentElement.removeEventListener("pointerleave", leave);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", blur);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", leave);
    };
  }, []);
  useLayoutEffect(() => {
    if (!shown) return;
    const [at, { width, height }] = [shown.on.getBoundingClientRect(), box.current!.getBoundingClientRect()];
    const below = at.bottom + 6;
    setPlace({
      left: Math.max(6, Math.min(at.left + (at.width - width) / 2, window.innerWidth - width - 6)),
      top: below + height > window.innerHeight - 6 ? Math.max(6, at.top - height - 6) : below,
    });
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="tipBox" role="tooltip" ref={box} style={place}>
      <b>{shown.name}</b>
      {shown.keys && <kbd>{shown.keys}</kbd>}
      {shown.hint && <span>{shown.hint}</span>}
    </div>
  );
}
