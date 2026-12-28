import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { Now } from "./engine";
import { Icon } from "./icons";
import type { Show, Source } from "./show";

/** How long each visual stays, in seconds. */
const STAY = 25;

type Props = {
  now: Now;
  /** The user's own Milkdrop files. */
  mine: string[];
  source: Source;
  onSource: (source: Source) => void;
  onAdd: () => void;
  onForget: () => void;
  onClose: () => void;
  say: (text: string) => void;
};

export function Visuals({ now, mine, source, onSource, onAdd, onForget, onClose, say }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState<Show | null>(null);
  const [hold, setHold] = useState(false);
  const [full, setFull] = useState(false);
  const [awake, setAwake] = useState(true);
  const latest = useRef({ onClose, say });
  latest.current = { onClose, say };

  useEffect(() => {
    let closed = false;
    let made: Show | null = null;
    const trouble = (text: string) => {
      latest.current.say(text);
      latest.current.onClose();
    };
    import("./show")
      .then(({ Show }) => {
        if (closed) return;
        made = new Show(
          canvas.current!,
          (text) => latest.current.say(text),
          () => trouble("The visuals stopped. Open them again to carry on."),
        );
        setShow(made);
      })
      .catch(() => closed || trouble("This PC’s graphics can’t draw the visuals."));
    const resize = () => made?.resize();
    window.addEventListener("resize", resize);
    screen.current?.focus();
    return () => {
      closed = true;
      window.removeEventListener("resize", resize);
      made?.stop();
      void getCurrentWindow().setFullscreen(false);
    };
  }, []);

  // A new one starts straight away, when the choice changes, and with each new song.
  const song = now.current?.id;
  useEffect(() => {
    if (!show) return;
    show.from(mine, source);
    void show.next(0);
  }, [show, mine, source]);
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
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("select")) return;
      if (e.key === "Escape") full ? fill(false) : latest.current.onClose();
      else if (e.key === "f" || e.key === "F11") fill(!full);
      else if (e.key === "n" || e.key === "ArrowRight") next();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [full, fill, next]);

  return (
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
    >
      <canvas ref={canvas} onDoubleClick={() => fill(!full)} />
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
        {mine.length > 0 && (
          <select className="box" aria-label="Which visuals" value={source} onChange={(e) => onSource(e.target.value as Source)}>
            <option value="all">All visuals</option>
            <option value="mine">My visuals ({mine.length.toLocaleString("en-GB")})</option>
            <option value="builtIn">Built-in visuals</option>
          </select>
        )}
        {source === "mine" && mine.length > 0 ? (
          <button className="box" onClick={onForget}>
            Remove mine
          </button>
        ) : (
          <button className="box" onClick={onAdd}>
            <Icon name="folder" />
            Add Milkdrop files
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
  );
}
