// Where the studio's panels are: docked along one of its sides, or in windows of their own (see desk.ts for what they do).

import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { useArea, useAreas } from "./Area";
import { Panel, PANEL_NAMES, Transport, type Act } from "./MixerPanels";
import { ahead, spotUnder, SPOTS, waitingFor, type BarSpot, type Board, type Op, type PanelArea, type PanelSpot, type Sent } from "./desk";
import { Edge, sizeOf } from "./Edge";
import { Icon } from "./icons";
import type { MenuAt } from "./Popups";
import type { SettingId, Settings } from "./settings";
import { useSynthKeys } from "./SynthKeys";
import { tip } from "./Tip";
import { useSettings } from "./using";

/** The settings that say whether each one shows in the studio, and where. */
export const PANEL_SETS = {
  mixer: { show: "stMixer", at: "stMixerAt" },
  transport: { show: "stTransport", at: "stTransportAt" },
  master: { show: "stMaster", at: "stMasterAt" },
  inserts: { show: "stInserts", at: "stInsertsAt" },
} as const satisfies Record<PanelArea, { show: SettingId; at: SettingId }>;
export const PANELS = Object.keys(PANEL_SETS) as PanelArea[];

type OnSet = <K extends SettingId>(id: K, value: Settings[K]) => void;
type DocksProps = { board: Board; act: Act; /** Those that are in windows of their own. */ out: PanelArea[]; onSet: OnSet; onMenu: (menu: MenuAt) => void; children: ReactNode };

export function Docks({ board, act, out, onSet, onMenu, children }: DocksProps) {
  const settings = useSettings();
  const { sizes, onPop } = useAreas();
  const box = useRef<HTMLDivElement>(null);
  /** One that's being dragged by its grip, and where it would go. */
  const [moving, setMoving] = useState<{ area: PanelArea; to: BarSpot | "out"; /** The top of the mixer, if it would go there. */ over?: CSSProperties } | null>(null);
  const from = useRef<{ x: number; y: number; id: number } | null>(null);
  const spotOf = (area: PanelArea) => settings[PANEL_SETS[area].at] as BarSpot;
  const mixerHere = settings.stMixer && !out.includes("mixer");
  const put = (area: PanelArea, to: BarSpot | "out") => (to === "out" ? onPop(area) : to !== spotOf(area) && onSet(PANEL_SETS[area].at, to));
  const letGo = (undone = false) => {
    if (!undone && moving) put(moving.area, moving.to);
    from.current = null;
    setMoving(null);
  };
  useEffect(() => {
    if (!moving) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (from.current = null, setMoving(null));
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [moving]);
  const grip = (area: PanelArea) => (
    <button
      className="grip"
      aria-label={`Move the ${PANEL_NAMES[area].toLowerCase()}`}
      aria-haspopup="menu"
      {...tip(`Move the ${PANEL_NAMES[area].toLowerCase()}`, "Drag it to the top, the bottom or a side, or right out of the window. Or click to choose")}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }}
      onPointerMove={(e) => {
        const f = from.current;
        if (f?.id !== e.pointerId || (!moving && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 6)) return;
        const all = box.current!.getBoundingClientRect();
        const mixer = area === "transport" ? box.current!.querySelector(".mixerPanel")?.getBoundingClientRect() : undefined;
        const to = spotUnder({ x: e.clientX, y: e.clientY }, all, { width: window.innerWidth, height: window.innerHeight }, mixer);
        if (to !== moving?.to) setMoving({ area, to, ...(to === "mixer" && { over: { left: mixer!.left - all.left, top: mixer!.top - all.top, width: mixer!.width, height: 42 } }) });
      }}
      onPointerUp={() => moving && letGo()}
      onPointerCancel={() => letGo(true)}
      onClick={(e) => {
        // The end of a drag is a click too, but that one had already moved it.
        const moved = !from.current;
        from.current = null;
        if (moved && e.detail > 0) return;
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        onMenu({
          x: left, y: bottom + 4,
          items: [
            ...SPOTS.map(([spot, name]) => ({ name, on: spot === spotOf(area), act: () => put(area, spot) })),
            ...(area === "transport" && mixerHere ? [{ name: "On the mixer", on: spotOf(area) === "mixer", act: () => put(area, "mixer") }] : []),
            "line",
            { name: "In a window of its own", act: () => onPop(area) },
            { name: "Put it away", act: () => onSet(PANEL_SETS[area].show, false) },
          ],
        });
      }}
    >
      <Icon name="grip" />
    </button>
  );
  /** While the mixer isn't here, what's on it goes where that would be. */
  const placeOf = (area: PanelArea) => (spotOf(area) === "mixer" && !mixerHere ? spotOf("mixer") : spotOf(area));
  const shows = (area: PanelArea, spot: BarSpot) => settings[PANEL_SETS[area].show] && !out.includes(area) && placeOf(area) === spot;
  const panel = (area: PanelArea) => (
    <div key={area} className={`deskPanel ${area}Panel${moving?.area === area ? " lifted" : ""}`}>
      <Panel
        area={area} board={board} act={act} onMenu={onMenu}
        before={grip(area)}
        riding={area === "mixer" && shows("transport", "mixer") && (
          <div className={moving?.area === "transport" ? "playBar riding lifted" : "playBar riding"} role="group" aria-label="Transport">
            {grip("transport")}
            <Transport board={board} act={act} onMenu={onMenu} />
          </div>
        )}
        after={
          <>
            <button aria-label={`${PANEL_NAMES[area]} in its own window`} {...tip("Own window", "Move it to a window of its own, which can go on another screen")} onClick={() => onPop(area)}>
              <Icon name="popOut" />
            </button>
            <button aria-label={`Put the ${PANEL_NAMES[area].toLowerCase()} away`} {...tip("Put it away", "The buttons over the tracks bring it back")} onClick={() => onSet(PANEL_SETS[area].show, false)}>
              <Icon name="close" />
            </button>
          </>
        }
      />
    </div>
  );
  const docked = (spot: PanelSpot) => {
    const across = spot === "left" || spot === "right";
    const [mixer, inserts, master] = [shows("mixer", spot), shows("inserts", spot), shows("master", spot)];
    const size = !across ? "mixer" : mixer ? "mixerWide" : "insertsWide";
    const tall = (mixer || inserts || master) && (
      <div key="tall" className={`dock on-${spot}`} style={sizeOf(sizes, across ? "mixerWide" : "mixer", "insertsWide")}>
        {(mixer || inserts || !across) && <Edge name={`Size of the ${mixer || !inserts ? "mixer" : "rack"}`} which={size} holder=".dock" area={!across ? ".dockIn" : mixer ? ".mixerPanel" : ".insertsPanel"} way={spot === "bottom" || spot === "right" ? -1 : 1} />}
        <div className="dockIn">
          {mixer && panel("mixer")}
          {inserts && panel("inserts")}
          {master && panel("master")}
        </div>
      </div>
    );
    const bar = shows("transport", spot) && (
      <div key="bar" className={`dock bar on-${spot}`}>
        {panel("transport")}
      </div>
    );
    return spot === "top" || spot === "left" ? [bar, tall] : [tall, bar];
  };
  return (
    <div className="desk" ref={box}>
      {docked("top")}
      <div className="deskMiddle">
        {docked("left")}
        {children}
        {docked("right")}
      </div>
      {docked("bottom")}
      {moving && (
        <div className={`dockTo on-${moving.to}`} style={moving.over}>
          <span>{moving.to === "out" ? "In a window of its own" : moving.to === "mixer" ? "On the mixer" : SPOTS.find(([spot]) => spot === moving.to)![1]}</span>
        </div>
      )}
    </div>
  );
}

// ---- Between the windows ----

/** What the studio does for its panels in other windows: it does what they ask, and tells them how everything is. */
export function useFarPanels(board: Board, act: Act, any: boolean, did: (from: string, n: number) => void) {
  const latest = useRef({ board, act, did });
  latest.current = { board, act, did };
  useEffect(() => {
    const stop = [
      listen<Sent>("studio-op", ({ payload: { from, n, op } }) => {
        latest.current.act(op);
        latest.current.did(from, n);
      }),
      listen<PanelArea>("studio-ask", ({ payload }) => void emitTo(payload, "studio-board", latest.current.board)),
    ];
    return () => stop.forEach((s) => void s.then((off) => off()));
  }, []);
  const text = any ? JSON.stringify(board) : "";
  useEffect(() => {
    if (any) for (const area of PANELS) void emitTo(area, "studio-board", latest.current.board);
  }, [text, any]);
}

/** How everything in the studio is, and what to do to it, from another window. What's done here shows at once,
 * without waiting for the studio to say so. */
export function useFarBoard(area: PanelArea | null): { board: Board | null; act: Act } {
  const [board, setBoard] = useState<Board | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  /** It starts from the time, so a window that's opened again doesn't use the numbers it had before. */
  const count = useRef(Date.now());
  useEffect(() => {
    if (!area) return;
    const stop = listen<Board>("studio-board", ({ payload }) => {
      setBoard(payload);
      setSent((sent) => waitingFor(payload, sent));
    });
    const ask = () => void emitTo("studio", "studio-ask", area);
    void stop.then(ask);
    // The studio may only just be opening as well.
    const again = setInterval(() => setBoard((board) => (board || ask(), board)), 500);
    return () => {
      clearInterval(again);
      void stop.then((off) => off());
    };
  }, [area]);
  const act = useCallback(
    (op: Op) => {
      if (!area) return;
      const one: Sent = { from: area, n: ++count.current, op };
      if (op.do !== "key" && op.do !== "pick" && op.do !== "bar") setSent((sent) => [...sent, one]);
      void emitTo("studio", "studio-op", one);
    },
    [area],
  );
  return { board: useMemo(() => board && ahead(board, sent), [board, sent]), act };
}

/** A panel in a window of its own. */
export function FarPanel({ area, far: { board, act }, onMenu }: { area: PanelArea; far: ReturnType<typeof useFarBoard>; onMenu: (menu: MenuAt) => void }) {
  const { onPop } = useAreas();
  useSynthKeys(board, act);
  const back = (
    <button aria-label="Put it back" {...tip("Put it back", "Show it in the studio again")} onClick={() => onPop(area)}>
      <Icon name="putBack" />
    </button>
  );
  return (
    <section {...useArea(area, `farPanel deskPanel ${area}Panel`)}>
      {board ? <Panel area={area} board={board} act={act} onMenu={onMenu} after={back} /> : <div className="heading deskTop"><h3>{PANEL_NAMES[area]}</h3></div>}
    </section>
  );
}
/** Tells the studio to show a panel again, and closes the window it had. */
export const sendBack = (area: PanelArea) => emitTo("studio", "studio-op", { from: area, n: 0, op: { do: "show", area } } satisfies Sent).then(() => getCurrentWindow().close());
