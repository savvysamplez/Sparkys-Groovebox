import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { Now, Watch } from "./engine";
import { Icon } from "./icons";
import { Menu, type MenuAt } from "./Popups";
import { useShow } from "./useShow";
import type { Showing } from "./VisualsWindow";

/** How long each visual stays, in seconds. */
const STAY = 25;

type Props = Showing & {
  now: Now;
  onWatch: (watch: Watch) => void;
  onNames: (on: boolean) => void;
  onMake: () => void;
  onAdd: () => void;
  onForget: () => void;
  onToggle: () => void;
  onClose: () => void;
  onTrouble: (text: string) => void;
  say: (text: string) => void;
};

export function Visuals({ now, mine, source, watch, choices, names, onWatch, onNames, onMake, onAdd, canForget, onForget, onToggle, onClose, onTrouble, say }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const show = useShow(canvas, say, onTrouble);
  const [hold, setHold] = useState(false);
  const [full, setFull] = useState(false);
  const [awake, setAwake] = useState(true);
  const latest = useRef({ onClose, onToggle });
  latest.current = { onClose, onToggle };
  useEffect(() => screen.current?.focus(), []);

  // Says what each one is and who made it, for a few seconds.
  const [credit, setCredit] = useState({ name: "", by: "", on: false });
  useEffect(() => {
    if (!show) return;
    let timer = 0;
    show.onShowing = (name, by) => {
      setCredit({ name, by, on: true });
      clearTimeout(timer);
      timer = window.setTimeout(() => setCredit((c) => ({ ...c, on: false })), 6000);
    };
    return () => clearTimeout(timer);
  }, [show]);

  // A new one starts straight away, when the choice changes, and with each new song.
  const song = now.current?.id;
  const begun = useRef<{ show: typeof show; watch: Watch } | null>(null);
  useEffect(() => {
    if (!show) return;
    show.from(mine, source);
    // Saving a visual changes what there is to choose from, but not what's on the screen.
    if (begun.current?.show === show && begun.current.watch === watch) return;
    begun.current = { show, watch };
    void show.next(0);
  }, [show, mine, source, watch]);
  const lastSong = useRef(song);
  useEffect(() => {
    if (lastSong.current === song) return;
    lastSong.current = song;
    if (!hold) void show?.next();
  }, [show, song, hold]);
  const [count, setCount] = useState(0);
  const next = useCallback(() => {
    void show?.next(1);
    setCount((n) => n + 1); // it gets its full time
  }, [show]);
  useEffect(() => {
    if (!show || hold) return;
    const timer = setInterval(() => void show.next(), STAY * 1000);
    return () => clearInterval(timer);
  }, [show, hold, song, count]);

  // The buttons and song name go away when the mouse is still.
  const sleep = useRef(0);
  const wake = useCallback(() => {
    setAwake(true);
    clearTimeout(sleep.current);
    sleep.current = window.setTimeout(() => setAwake(false), 4000);
  }, []);
  // The browser also says the mouse moved when only the picture under it changed.
  const mouse = useRef("");
  const moved = (e: MouseEvent) => {
    const place = `${e.screenX},${e.screenY}`;
    if (place !== mouse.current) wake();
    mouse.current = place;
  };
  useEffect(() => {
    wake();
    return () => clearTimeout(sleep.current);
  }, [wake, song]);

  // Stops the screen turning off. Windows lets go of it when the window is hidden.
  useEffect(() => {
    if (!now.playing) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const ask = () => {
      if (document.hidden) return;
      navigator.wakeLock?.request("screen").then((l) => (done ? void l.release() : (lock = l)), () => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [now.playing]);

  const fill = useCallback((on: boolean) => {
    setFull(on);
    void getCurrentWindow().setFullscreen(on);
  }, []);

  // Everything can be reached from the menu: a right-click, or F2.
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const options = (x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { name: full ? "Leave full screen" : "Full screen", keys: "F11", act: () => fill(!full) },
        { name: "Next visual", keys: "N", act: next },
        { name: "Keep this one", on: hold, act: () => setHold(!hold) },
        { name: "Show visuals’ names", on: names, act: () => onNames(!names) },
        ...(choices.length > 0
          ? (["line", { name: "Watch", heading: true }, ...choices.map((c) => ({ name: c.name, on: c.value === watch, act: () => onWatch(c.value) }))] as const)
          : []),
        "line",
        { name: "Make a visual", act: onMake },
        { name: "Add files…", act: onAdd },
        ...(canForget ? [{ name: "Remove added files from the list", act: onForget }] : []),
        "line",
        { name: "Close visuals", act: onClose },
      ],
    });
  const openOptions = useRef(options);
  openOptions.current = options;

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("select")) return;
      if (e.key === "Escape") full ? fill(false) : latest.current.onClose();
      else if (e.key.toLowerCase() === "f" || e.key === "F11") fill(!full);
      else if (e.key === "F2") openOptions.current(window.innerWidth / 2 - 130, window.innerHeight / 4);
      else if (e.key === " " && !(e.target as HTMLElement).closest("button")) latest.current.onToggle();
      else if (e.key.toLowerCase() === "n" || e.key === "ArrowRight") next();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [full, fill, next]);

  return (
    <>
      <div
        ref={screen}
        className="visuals"
        role="dialog"
        aria-label="Visuals"
        tabIndex={-1}
        data-awake={awake}
        onMouseMove={moved}
        onKeyDown={wake}
        onFocus={wake}
        onContextMenu={(e) => {
          e.preventDefault();
          options(e.clientX, e.clientY);
        }}
      >
        <canvas ref={canvas} onDoubleClick={() => fill(!full)} />
        {names && credit.name && (
          <p className="credit" data-on={credit.on || awake}>
            <b>{credit.name}</b>
            {credit.by && <span>Made by {credit.by}</span>}
          </p>
        )}
        <footer>
          <div className="playing">
            {now.current && (
              <>
                <b>{now.current.title}</b>
                <span>{now.current.artist}</span>
              </>
            )}
          </div>
          <button className="box" onClick={next}>
            <Icon name="next" />
            Next visual
          </button>
          <button className="box" aria-pressed={hold} onClick={() => setHold(!hold)}>
            <Icon name="pin" />
            Keep this one
          </button>
          {choices.length > 0 && (
            <select className="box" aria-label="Which visuals" value={watch} onChange={(e) => onWatch(e.target.value as Watch)}>
              {choices.map(({ value, name }) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <button className="box" onClick={onMake}>
            <Icon name="make" />
            Make a visual
          </button>
          {watch === "mine" && canForget ? (
            <button className="box" title="Take the files you added off the list" onClick={onForget}>
              Remove added
            </button>
          ) : (
            <button className="box" title="Add folders of Milkdrop files" onClick={onAdd}>
              <Icon name="folder" />
              Add files
            </button>
          )}
          <button aria-label={full ? "Leave full screen" : "Full screen"} title={full ? "Leave full screen" : "Full screen"} onClick={() => fill(!full)}>
            <Icon name={full ? "shrink" : "grow"} />
          </button>
          <button aria-label="Close visuals" title="Close visuals" onClick={onClose}>
            <Icon name="close" />
          </button>
        </footer>
      </div>
      {menu && <Menu menu={menu} onClose={closeMenu} />}
    </>
  );
}
