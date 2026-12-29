// Dragging songs on to the player or the queue, from the song list or from File Explorer.

import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { engine, type Cut, type Sample } from "./engine";

export type Zone = "now" | "next" | "queue";
export type Point = { x: number; y: number };
/** Songs picked up in the list, and where. They're only dragged once the mouse has moved a little. */
export type Grabbed = Point & { songs: number[]; name: string };

// ---- From one window to another ----
// The window it came from goes on hearing the mouse when it's outside. It says so to the engine, which
// finds the window that's under the mouse and tells that one.

/** What can be dragged to another window. */
export type Carried = {
  name: string;
  sample?: Sample;
  /** The part of the sample's file that it is, and what's done to it. */
  cut?: Cut;
  /** It came from a pad, so it's only for the studio. */
  pad?: true;
  /** It has to be saved in the sampler before it can go anywhere. */
  unsaved?: true;
  /** Shift or Ctrl is held, so it goes just where it's let go of and not on the grid. */
  free?: true;
  /** Something the user should know once it's there. */
  note?: string;
  songs?: number[];
};
/** A place on the studio's tracks. */
export type Spot = { track: number; at: number };
/** Asks the sampler, whichever window it's in, to save what's open and then put it in the studio. */
export const saveFirst = (spot: Spot | null) => void emit("save-first", spot);

let out = false;
let sending = false;
let waiting: { what: Carried | null; drop: boolean } | null = null;
/** Only the latest is sent, once the one before has got there, so they can't pile up or pass each other. */
async function send(what: Carried | null, drop: boolean) {
  waiting = { what, drop };
  if (sending) return;
  sending = true;
  while (waiting) {
    const { what, drop }: { what: Carried | null; drop: boolean } = waiting;
    waiting = null;
    await engine.carry(what, drop).catch(() => {});
  }
  sending = false;
}
const outside = ({ x, y }: Point) => x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;

/** For whatever is being dragged in this window. There's only one mouse, so there's only one of these. */
export const carrying = {
  /** Says whether it's outside this window. */
  move(what: Carried, at: Point) {
    const was = out;
    out = outside(at);
    if (out) void send(what, false);
    else if (was) void send(null, false);
    return out;
  },
  /** It was let go of. Says whether that was outside this window. */
  drop(what: Carried, at: Point) {
    if (!outside(at)) return false;
    out = false;
    void send(what, true);
    return true;
  },
  /** It was called off, or it's over. */
  end() {
    if (out) void send(null, false);
    out = false;
  },
};

type Incoming = { to: string | null; x: number; y: number; what: Carried | null; drop: boolean };
type Taker = {
  takes: (what: Carried) => boolean;
  /** Where it is, and `null` once it isn't here. */
  onCarry?: (what: Carried | null, at: Point) => void;
  onDrop: (what: Carried, at: Point) => void;
};

/** Everything in this window that takes what's dragged. */
const takers = new Set<(what: Carried | null, at: Point, drop: boolean) => void>();
const tell = (what: Carried | null, at: Point, drop: boolean) => takers.forEach((hear) => hear(what, at, drop));

/** Takes what's dragged here, from this window or another. Gives back its name to show under the mouse if it's from another. */
export function useCarried(taker: Taker) {
  const [shown, setShown] = useState<(Point & { name: string }) | null>(null);
  const latest = useRef(taker);
  latest.current = taker;
  useEffect(() => {
    const me = getCurrentWindow().label;
    let here = false;
    const hear = (what: Carried | null, at: Point, drop: boolean, named = false) => {
      const { takes, onCarry, onDrop } = latest.current;
      const mine = what && takes(what) ? what : null;
      if (mine && !drop) {
        here = true;
        if (named) setShown({ ...at, name: mine.name });
        return onCarry?.(mine, at);
      }
      if (here) {
        here = false;
        setShown(null);
        onCarry?.(null, at);
      }
      if (mine) onDrop(mine, at);
    };
    const ours = (what: Carried | null, at: Point, drop: boolean) => hear(what, at, drop);
    takers.add(ours);
    const stop = listen<Incoming>("carried", ({ payload: { to, x, y, what, drop } }) => {
      const scale = window.devicePixelRatio || 1;
      hear(to === me ? what : null, { x: x / scale, y: y / scale }, drop, true);
    });
    return () => {
      takers.delete(ours);
      void stop.then((off) => off());
    };
  }, []);
  return shown && <Label at={shown} name={shown.name} />;
}

/** The name of what's being dragged. */
export const Label = ({ at, name }: { at: Point; name: string }) => (
  <div className="carried" style={{ left: at.x + 14, top: at.y + 10 }}>
    {name}
  </div>
);

// ---- Samples ----
// The window looks after the drag, not the button it began on, as that goes when the studio opens in
// place of the sampler.

type Held = Point & { what: Carried; moving: boolean };
let hold: (held: Held) => void = () => {};
/** Picks a sample up, to go wherever it's taken. It isn't dragged until the mouse has moved a little, unless it has already. */
export const pickUp = (e: { clientX: number; clientY: number }, what: Carried, moving = false) => hold({ x: e.clientX, y: e.clientY, what, moving });

/** How long to hold something over the studio's place before it opens. */
const OPENS = 700;
/** Whether something is over the place that stands for the studio while that isn't showing. */
export function overStudio({ x, y }: Point) {
  const box = document.querySelector(".to-studio")?.getBoundingClientRect();
  return !!box && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

type SampleDragProps = {
  /** This window has the studio, but something else is showing. */
  hidden: boolean;
  onOpen: () => void;
  /** It was let go of on the studio's place. */
  onStudio: (what: Carried) => void;
};

/** Looks after whichever sample is being dragged. There's one of these in the window. */
export function SampleDrag({ hidden, onOpen, onStudio }: SampleDragProps) {
  const [held, setHeld] = useState<Held | null>(null);
  const [at, setAt] = useState<Point | null>(null);
  /** What's here that could go to the studio, from this window or another. */
  const [near, setNear] = useState<{ what: Carried; at: Point } | null>(null);
  const carried = useCarried({
    takes: (what) => hidden && !!(what.sample || what.unsaved),
    onCarry: (what, at) => setNear(what && { what, at }),
    onDrop: (what, at) => overStudio(at) && onStudio(what),
  });
  useEffect(() => {
    hold = setHeld;
    return () => void (hold = () => {});
  }, []);
  useEffect(() => {
    if (!held) return;
    const { what } = held;
    let { moving } = held;
    const end = () => setHeld(null);
    const now = (e: PointerEvent): Carried => (e.shiftKey || e.ctrlKey ? { ...what, free: true } : what);
    const move = (e: PointerEvent) => {
      if (e.buttons === 0) return end(); // it was let go of somewhere else
      const at = { x: e.clientX, y: e.clientY };
      moving ||= Math.hypot(at.x - held.x, at.y - held.y) > 6;
      if (!moving) return;
      setAt(at);
      tell(carrying.move(now(e), at) ? null : now(e), at, false);
    };
    const up = (e: PointerEvent) => {
      const at = { x: e.clientX, y: e.clientY };
      if (moving && !carrying.drop(now(e), at)) tell(now(e), at, true);
      end();
    };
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
      carrying.end();
      tell(null, held, false);
      setAt(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", key, true);
    };
  }, [held]);

  const over = hidden && !!near && overStudio(near.at);
  const opens = over && !near.what.unsaved;
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (!opens) return;
    const timer = setTimeout(() => open.current(), OPENS);
    return () => clearTimeout(timer);
  }, [opens]);

  return (
    <>
      {hidden && near && <StudioPlace over={over} unsaved={!!near.what.unsaved} />}
      {held && at && (
        <div className="carrying">
          <Label at={at} name={held.what.name} />
        </div>
      )}
      {carried}
    </>
  );
}

/** Stands for the studio, along the top of whatever is showing. */
function StudioPlace({ over, unsaved }: { over: boolean; unsaved: boolean }) {
  const { left, top, width } = document.querySelector("main")!.getBoundingClientRect();
  const style: CSSProperties = { left, top, width, height: 88 };
  return (
    <div className={over ? "zone to-studio over" : "zone to-studio"} style={style}>
      Studio
      <small>{unsaved ? "Let go here to save it first, and then it goes on a track" : "Let go here to put it on a track, or wait here for the studio to open"}</small>
    </div>
  );
}

// ---- Songs ----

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
      if (!moving) return;
      const at = { x: e.clientX, y: e.clientY };
      carrying.move(grabbed, at);
      setAt(at);
    };
    const up = (e: PointerEvent) => {
      const at = { x: e.clientX, y: e.clientY };
      const zone = moving && !carrying.drop(grabbed, at) ? zoneAt(at, true) : null;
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
      carrying.end();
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
      <Label at={at} name={grabbed.name} />
    </div>
  );
}
