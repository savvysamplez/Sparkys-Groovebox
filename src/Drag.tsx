// Dragging songs on to the player or the queue, from the song list or from File Explorer.

import { useEffect, useRef, useState } from "react";

export type Zone = "now" | "next" | "queue";
export type Point = { x: number; y: number };
/** Songs picked up in the list, and where. They're only dragged once the mouse has moved a little. */
export type Grabbed = Point & { songs: number[]; name: string };

const NAMES: Record<Zone, string> = { now: "Play now", next: "Play next", queue: "Add to queue" };
const DECKS: Record<Zone, string> = { ...NAMES, now: "Load on deck 1", next: "Load on deck 2" };

function boxes(withQueue: boolean) {
  const player = document.querySelector(".decks")!.getBoundingClientRect();
  const queue = document.querySelector(".queue"); // it may be folded away
  const half = player.width / 2;
  const all: { zone: Zone; left: number; top: number; width: number; height: number }[] = [
    { zone: "now", left: player.left, top: player.top, width: half, height: player.height },
    { zone: "next", left: player.left + half, top: player.top, width: half, height: player.height },
  ];
  for (const table of document.querySelectorAll<HTMLElement>(".turntable")) {
    const { left, top, width, height } = table.getBoundingClientRect();
    all.push({ zone: table.dataset.zone as Zone, left, top, width, height });
  }
  if (withQueue && queue) {
    const { left, top, width, height } = queue.getBoundingClientRect();
    all.push({ zone: "queue", left, top, width, height });
  }
  return all.filter((b) => b.width > 0); // another area may have the window to itself
}

export function zoneAt({ x, y }: Point, withQueue: boolean): Zone | null {
  return boxes(withQueue).find((b) => x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height)?.zone ?? null;
}

/** The places songs can be dropped, with the one under the mouse lit up. */
export function Zones({ at, withQueue }: { at: Point; withQueue: boolean }) {
  const over = zoneAt(at, withQueue);
  const names = document.querySelector(".booth") ? DECKS : NAMES;
  return boxes(withQueue).map(({ zone, ...box }, i) => (
    <div key={i} className={`zone to-${zone}${zone === over ? " over" : ""}`} style={box}>
      {names[zone]}
    </div>
  ));
}

type Props = { grabbed: Grabbed; onDrop: (zone: Zone, songs: number[]) => void; onEnd: () => void };

export function SongDrag({ grabbed, onDrop, onEnd }: Props) {
  const [at, setAt] = useState<Point | null>(null);
  const latest = useRef({ onDrop, onEnd });
  latest.current = { onDrop, onEnd };
  useEffect(() => {
    let moving = false;
    const move = (e: PointerEvent) => {
      moving ||= Math.hypot(e.clientX - grabbed.x, e.clientY - grabbed.y) > 6;
      if (moving) setAt({ x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      const zone = moving ? zoneAt({ x: e.clientX, y: e.clientY }, true) : null;
      if (zone) latest.current.onDrop(zone, grabbed.songs);
      latest.current.onEnd();
    };
    const end = () => latest.current.onEnd();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      end();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", key, true);
    };
  }, [grabbed]);

  if (!at) return null;
  return (
    <div className="carrying">
      <Zones at={at} withQueue />
      <div className="carried" style={{ left: at.x + 14, top: at.y + 10 }}>
        {grabbed.name}
      </div>
    </div>
  );
}
