// How big the writing and buttons are. They can grow with a window, so they're still easy to read on a TV.
// Each window can be zoomed as well, with Ctrl and the mouse wheel, or the keys in actions.ts.

import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { keyName } from "./actions";
import { bigness, nextZoom, WRITING, ZOOMS, type Writing } from "./bigness";
import { find, wheelIsMusic } from "./shortcuts";

const { label } = getCurrentWindow();
const NOTE = `zoom:${label}`;

/** Keeps this window's writing at the right size as the window changes. Gives back what to say about a zoom, for a moment after it. */
export function useWriting(writing: Writing = WRITING) {
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    let over = false;
    const here = getCurrentWindow();
    // Asked of Windows, as the page's own idea of its size changes with the writing.
    const measure = async () => {
      const [{ width, height }, scale] = await Promise.all([here.innerSize(), here.scaleFactor()]);
      if (!over && width > 0 && height > 0) setRoom({ width: width / scale, height: height / scale });
    };
    const again = () => void measure().catch(() => {});
    const stops = [here.onResized(again), here.onScaleChanged(again)];
    again();
    return () => {
      over = true;
      for (const stop of stops) void stop.then((off) => off());
    };
  }, []);
  const [zoom, setZoom] = useState(() => {
    const kept = Number(localStorage.getItem(NOTE));
    return ZOOMS.includes(kept) ? kept : 1;
  });
  const [said, setSaid] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSaid(""), 1500);
    return () => clearTimeout(timer);
  }, [said, zoom]);
  const go = useRef((_: 1 | -1 | 0) => {});
  go.current = (way) => {
    if (!room) return;
    const next = way === 0 ? 1 : nextZoom(label, room, writing, zoom, way);
    const stuck = way !== 0 && next === zoom;
    setSaid(`${Math.round(next * 100)}%${stuck ? (way > 0 ? ", as big as fits in this window" : ", as small as it goes") : ""}`);
    setZoom(next);
    localStorage.setItem(NOTE, String(next));
  };
  useEffect(() => {
    // These come before everything else in the window, as waveforms and knobs use the wheel, + and - too.
    let turned = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // A waveform can have it, if that's how the user likes it. With Alt too it always does.
      if (e.buttons === 0 && (e.altKey || wheelIsMusic()) && (e.target as Element).closest?.("[data-zooms]")) return;
      e.stopPropagation();
      if (e.buttons !== 0) return; // something's being dragged, slowly
      if (turned * e.deltaY < 0) turned = 0;
      turned += e.deltaY;
      if (Math.abs(turned) < 30) return; // a touchpad sends lots of little ones
      go.current(turned < 0 ? 1 : -1);
      turned = 0;
    };
    const keys = (e: KeyboardEvent) => {
      const key = keyName(e);
      const id = key && find(key, ["visuals"]); // which these are in, as well as everywhere else
      const way = id === "bigger" ? 1 : id === "smaller" ? -1 : id === "usual" ? 0 : null;
      if (way === null) return;
      e.preventDefault();
      e.stopPropagation();
      go.current(way);
    };
    window.addEventListener("wheel", wheel, { capture: true, passive: false });
    window.addEventListener("keydown", keys, true);
    return () => {
      window.removeEventListener("wheel", wheel, true);
      window.removeEventListener("keydown", keys, true);
    };
  }, []);
  const size = room && bigness(label, room, writing, zoom);
  useEffect(() => {
    if (size) void getCurrentWebview().setZoom(size).catch(() => {});
  }, [size]);
  return said;
}
