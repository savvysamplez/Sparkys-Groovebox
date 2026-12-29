// The maths can have a window of its own, so it can be on one screen and the picture on another.
// The creator still looks after the visual. This sends it what's written, and it sends back
// how the visual is now.

import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import type { Look } from "./create";
import { MathsPanel, type Page } from "./MathsPanel";
import { WindowBar } from "./WindowBar";

/** Sent by the creator, when this window opens and each time any of it changes. */
export type MathsShowing = {
  look: Look;
  page: Page;
  canUndo: boolean;
  /** The last change from here that it had when it sent this. */
  had: number;
};

/** Sent to the creator. */
export type FromMaths =
  | { do: "ready" | "undo" | "save" | "back" }
  | { do: "page"; page: Partial<Page> }
  | { do: "change"; part: Partial<Look>; what?: string; count: number }
  | { do: "try"; look: Look; title: string; count: number };

const ask = (what: FromMaths) => void emitTo("main", "maths-ask", what);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const [SMALLEST, USUAL, BIGGEST] = [80, 120, 300];

export function MathsWindow() {
  const [look, setLook] = useState<Look | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [size, setSize] = useState(() => Number(localStorage.getItem("mathsSize")) || USUAL);
  const count = useRef(0);

  useEffect(() => localStorage.setItem("mathsSize", String(size)), [size]);
  const resize = (by: number) => setSize((now) => (by === 0 ? USUAL : Math.min(BIGGEST, Math.max(SMALLEST, now + by * 20))));

  useEffect(() => {
    const stops = [
      listen<MathsShowing>("maths-showing", ({ payload }) => {
        setPage((now) => now ?? payload.page);
        setCanUndo(payload.canUndo);
        if (payload.had < count.current) return; // more has been written since
        setLook((now) => (now && same(now.own, payload.look.own) ? { ...payload.look, own: now.own } : payload.look));
      }),
      listen("maths-over", () => void getCurrentWindow().close()),
    ];
    void Promise.all(stops).then(() => ask({ do: "ready" }));
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("textarea");
      if (e.key === "Escape" && typing) typing.blur();
      else if (!e.ctrlKey) return;
      else if (e.key === "z" && !typing) ask({ do: "undo" });
      else if (e.key === "s") ask({ do: "save" });
      else if (e.key === "+" || e.key === "=") resize(1);
      else if (e.key === "-") resize(-1);
      else if (e.key === "0") resize(0);
      else return;
      e.preventDefault();
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      resize(e.deltaY < 0 ? 1 : -1);
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stops.forEach((stop) => stop.then((off) => off()));
      window.removeEventListener("keydown", keys);
      window.removeEventListener("wheel", wheel);
    };
  }, []);

  if (!look || !page) return <WindowBar />;
  return (
    <div className="mathsWindow ownWindow">
      <WindowBar />
      <div className="heading">
        <h2>Maths</h2>
      </div>
      <MathsPanel
        look={look}
        page={page}
        onPage={(part) => {
          setPage((now) => now && { ...now, ...part });
          ask({ do: "page", page: part });
        }}
        onChange={(part, what) => {
          setLook({ ...look, ...part });
          ask({ do: "change", part, what, count: ++count.current });
        }}
        onTry={(next, title) => {
          setLook(next);
          ask({ do: "try", look: next, title, count: ++count.current });
        }}
        onMove={() => ask({ do: "back" })}
        own={{ size, onSize: resize, canUndo, onUndo: () => ask({ do: "undo" }) }}
      />
    </div>
  );
}
