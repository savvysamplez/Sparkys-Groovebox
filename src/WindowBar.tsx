// The buttons for a window that has no bar from Windows along the top, which none of the player's do.
// Its top row moves it instead. Only music sites keep the bar, as their pages aren't ours to add to.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { tip } from "./Tip";

/** Windows' own symbols, so they look like every other window's. */
const [MINIMISE, MAXIMISE, RESTORE, CLOSE] = ["\uE921", "\uE922", "\uE923", "\uE8BB"];
const here = getCurrentWindow();
const quietly = (work: Promise<unknown>) => void work.catch(() => {});

/** What moves the window. The first that's showing is used, as the creator goes over everything else. */
const ROWS = [".creator>header", ".ownWindow .heading", ".top"];
const rowEnds = () => {
  for (const row of ROWS) {
    const found = document.querySelector(row);
    if (found) return found.getBoundingClientRect().bottom;
  }
  return 44; // it's still opening, or something went wrong
};

/** `moves` is off if the window has its own way of being moved. */
export function WindowBar({ moves = true }: { moves?: boolean }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let over = false;
    const look = () => quietly(here.isMaximized().then((is) => over || setFull(is)));
    const stop = here.onResized(look);
    look();
    return () => {
      over = true;
      void stop.then((off) => off());
    };
  }, []);
  useEffect(() => {
    if (!moves) return;
    // Going by the place and not what was clicked, as an area that's switched off doesn't hear the mouse.
    const down = (e: MouseEvent) => {
      const on = e.target as Element;
      if (e.button !== 0 || e.clientY >= rowEnds()) return;
      if (on.closest(".windowBar")) return e.preventDefault(); // or the space bar would work them afterwards
      if (on.closest("button, input, select, textarea, label, a, dialog, .menu")) return;
      e.preventDefault();
      quietly(e.detail === 2 ? here.toggleMaximize() : here.startDragging());
    };
    window.addEventListener("mousedown", down);
    return () => window.removeEventListener("mousedown", down);
  }, [moves]);
  return (
    <div className="windowBar">
      <button aria-label="Minimise" {...tip("Minimise")} onClick={() => quietly(here.minimize())}>
        {MINIMISE}
      </button>
      <button aria-label={full ? "Restore" : "Maximise"} {...tip(full ? "Restore" : "Maximise")} onClick={() => quietly(here.toggleMaximize())}>
        {full ? RESTORE : MAXIMISE}
      </button>
      <button className="closes" aria-label="Close" {...tip("Close")} onClick={() => quietly(here.close())}>
        {CLOSE}
      </button>
    </div>
  );
}
