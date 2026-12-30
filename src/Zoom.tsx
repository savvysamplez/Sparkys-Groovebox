// Zooming in and out of a waveform, for the live mix and the sampler.

import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Icon } from "./icons";
import { closer, fit, slide, type Span } from "./span";

/** `shortest` is the fewest seconds it can show. While it's `frozen`, the view stays put.
 * With `scrolls`, the wheel moves the page, and only zooms with Ctrl or goes along with Shift. */
export function useZoom(box: RefObject<HTMLElement | null>, total: number, shortest: number, frozen = false, scrolls = false) {
  const [span, setSpan] = useState<Span | null>(null);
  const fitted = span && fit(span, total);
  const view = fitted ?? { from: 0, to: total };
  const latest = useRef({ total, shortest, frozen, scrolls, zoomed: false });
  latest.current = { total, shortest, frozen, scrolls, zoomed: fitted !== null };

  const change = useCallback((work: (view: Span, total: number) => Span | null) => {
    const { total, frozen } = latest.current;
    if (total <= 0 || frozen) return;
    setSpan((old) => {
      const next = work((old && fit(old, total)) ?? { from: 0, to: total }, total);
      return next && fit(next, total); // all of it is still all of it when the total changes
    });
  }, []);
  /** Zooms around a time, or the middle of what's showing. */
  const zoom = useCallback((by: number, at?: number) => change((view, total) => closer(view, total, by, at ?? (view.from + view.to) / 2, latest.current.shortest)), [change]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.dataset.zooms = ""; // so that Ctrl and the wheel can come here, in writing.ts
    const wheel = (e: WheelEvent) => {
      const across = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (latest.current.scrolls && !across && !e.ctrlKey) return;
      // With all of it showing there's nowhere to go, so the page can scroll instead.
      if (!latest.current.zoomed && (across || e.deltaY > 0)) return;
      e.preventDefault();
      const { left, width } = el.getBoundingClientRect();
      change((view, total) => {
        const long = view.to - view.from;
        if (across) return slide(view, total, ((e.deltaX || e.deltaY) / width) * long);
        return closer(view, total, 2 ** (-e.deltaY / 250), view.from + ((e.clientX - left) / width) * long, latest.current.shortest);
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [box, change]);

  return { view, zoomed: fitted !== null, change, zoom, all: useCallback(() => setSpan(null), []) };
}

export type Zooming = ReturnType<typeof useZoom>;

/** `at` is the time the buttons zoom in on. */
export function ZoomButtons({ zooming, at, off }: { zooming: Zooming; at?: number; off?: boolean }) {
  return (
    <div className="zoomButtons" role="group" aria-label="Zoom">
      <button aria-label="Zoom in" title="Zoom in. Turning the mouse wheel on the wave does this too" disabled={off} onClick={() => zooming.zoom(2, at)}>
        <Icon name="plus" />
      </button>
      <button aria-label="Zoom out" title="Zoom out" disabled={off || !zooming.zoomed} onClick={() => zooming.zoom(0.5, at)}>
        <Icon name="minus" />
      </button>
      <button aria-label="Show all of it" title="Show all of it" disabled={off || !zooming.zoomed} onClick={zooming.all}>
        <Icon name="fit" />
      </button>
    </div>
  );
}

/** Shows which part is in view, and slides along it. */
export function ZoomBar({ zooming, total }: { zooming: Zooming; total: number }) {
  const last = useRef<number | null>(null);
  if (!zooming.zoomed) return null;
  const { from, to } = zooming.view;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - left) / width) * total;
    if (at < from || at > to) zooming.change((view, total) => slide(view, total, at - (view.from + view.to) / 2));
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = e.clientX;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (last.current === null) return;
    const by = ((e.clientX - last.current) / e.currentTarget.clientWidth) * total;
    last.current = e.clientX;
    zooming.change((view, total) => slide(view, total, by));
  };
  return (
    <div className="zoomBar" title="Drag to move along" onPointerDown={down} onPointerMove={move} onPointerUp={() => (last.current = null)} onPointerCancel={() => (last.current = null)}>
      <i style={{ left: `${(from / total) * 100}%`, width: `${((to - from) / total) * 100}%` }} />
    </div>
  );
}
