import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import type { Now, Watch } from "./engine";
import { Icon } from "./icons";
import { Menu, type MenuAt } from "./Popups";
import { useShow } from "./useShow";
import type { Showing } from "./VisualsWindow";
import { keyName } from "./actions";
import { find, isBrowsers } from "./shortcuts";
import { settingsNow, useSettings } from "./using";
import { WindowBar } from "./WindowBar";

/** How long each visual can stay, in seconds. 0 is until the song changes. */
const STAYS: [number, string][] = [[30, "30 seconds"], [60, "1 minute"], [90, "1 minute 30"], [120, "2 minutes"], [180, "3 minutes"], [300, "5 minutes"], [0, "The whole song"]];

type Props = Showing & {
  now: Now;
  onWatch: (watch: Watch) => void;
  onNames: (on: boolean) => void;
  onLike: (id: string, on: boolean) => void;
  onStay: (stay: number) => void;
  onMake: () => void;
  onAdd: () => void;
  onForget: () => void;
  onToggle: () => void;
  onClose: () => void;
  onTrouble: (text: string) => void;
  say: (text: string) => void;
};

export function Visuals({ now, mine, source, watch, choices, liked, names, stay, onWatch, onNames, onLike, onStay, onMake, onAdd, canForget, onForget, onToggle, onClose, onTrouble, say }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const show = useShow(canvas, say, onTrouble);
  const s = useSettings();
  const [hold, setHold] = useState(false);
  const [full, setFull] = useState(false);
  const [awake, setAwake] = useState(true);
  const latest = useRef({ onClose, onToggle });
  latest.current = { onClose, onToggle };
  useEffect(() => screen.current?.focus(), []);

  // Says what each one is and who made it, for a few seconds.
  const [credit, setCredit] = useState({ name: "", by: "", id: "", on: false });
  const stays = useRef(0);
  stays.current = s.viNameStays;
  useEffect(() => {
    if (!show) return;
    let timer = 0;
    show.onShowing = (name, by, id) => {
      setCredit({ name, by, id, on: true });
      clearTimeout(timer);
      if (stays.current) timer = window.setTimeout(() => setCredit((c) => ({ ...c, on: false })), stays.current * 1000);
    };
    return () => clearTimeout(timer);
  }, [show]);

  // A new one starts straight away, when the choice changes, and with each new song.
  const song = now.current?.id;
  const likes = useRef(liked);
  likes.current = liked;
  useEffect(() => show?.likes(liked), [show, liked]);
  const chosen = JSON.stringify([s.viOrder, s.viLiked, ...Object.entries(s).filter(([id]) => id.startsWith("kind"))]);
  useEffect(() => show?.again(), [show, chosen]);
  const begun = useRef<{ show: typeof show; watch: Watch } | null>(null);
  useEffect(() => {
    if (!show) return;
    show.from(mine, source);
    show.likes(likes.current);
    // Saving a visual changes what there is to choose from, but not what's on the screen.
    if (begun.current?.show === show && begun.current.watch === watch) return;
    begun.current = { show, watch };
    void show.next(0);
  }, [show, mine, source, watch]);
  // One that changes by itself can wait for the beat.
  const holding = useRef(hold);
  holding.current = hold;
  const onward = useCallback(() => {
    const go = () => void (holding.current || show?.next());
    settingsNow().viBeat && playing.current ? show?.onBeat(go) : go();
  }, [show]);
  const playing = useRef(now.playing);
  playing.current = now.playing;
  const lastSong = useRef(song);
  useEffect(() => {
    if (lastSong.current === song) return;
    lastSong.current = song;
    if (!hold && (s.viSong || stay === 0)) onward();
  }, [onward, song, hold, s.viSong, stay]);
  const [count, setCount] = useState(0);
  const next = useCallback(() => {
    void show?.next(Math.min(1, settingsNow().viBlend));
    setCount((n) => n + 1); // it gets its full time
  }, [show]);
  useEffect(() => {
    if (!show || hold || stay === 0) return;
    const timer = setInterval(onward, stay * 1000);
    return () => clearInterval(timer);
    // It starts again with each song only if that brought a new one.
  }, [show, onward, hold, stay, s.viSong && song, count]);

  // The buttons and song name go away when the mouse is still.
  const sleep = useRef(0);
  const wake = useCallback(() => {
    setAwake(true);
    clearTimeout(sleep.current);
    if (s.viRest) sleep.current = window.setTimeout(() => setAwake(false), s.viRest * 1000);
  }, [s.viRest]);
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
  const staysOn = s.viAwake === "open" || (s.viAwake === "playing" && now.playing);
  useEffect(() => {
    if (!staysOn) return;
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
  }, [staysOn]);

  // A layout may have opened it full screen.
  useEffect(() => {
    let over = false;
    const look = () => void getCurrentWindow().isFullscreen().then((on) => over || setFull(on), () => {});
    look();
    window.addEventListener("resize", look);
    return () => {
      over = true;
      window.removeEventListener("resize", look);
    };
  }, []);
  const fill = useCallback((on: boolean) => {
    setFull(on);
    void getCurrentWindow().setFullscreen(on);
  }, []);

  useEffect(() => {
    if (settingsNow().viFull) fill(true);
  }, [fill]);

  // Everything can be reached from the menu: a right-click, or F2.
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const options = (x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { name: full ? "Leave full screen" : "Full screen", does: "full", act: () => fill(!full) },
        { name: "Next visual", does: "next", act: next },
        { name: "Keep this one", on: hold, act: () => setHold(!hold) },
        ...(credit.id ? [{ name: "A favourite", on: liked.includes(credit.id), act: () => onLike(credit.id, !liked.includes(credit.id)) }] : []),
        { name: "Show visuals’ names", on: names, act: () => onNames(!names) },
        "line",
        { name: "Change every", heading: true },
        ...STAYS.map(([time, name]) => ({
          name,
          on: !hold && time === stay,
          act: () => {
            setHold(false); // choosing a time means they want it to change
            onStay(time);
          },
        })),
        "line",
        { name: "Watch", heading: true },
        ...choices.map((c) => ({ name: c.name, on: c.value === watch, act: () => onWatch(c.value) })),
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
      const key = keyName(e);
      if (!key || e.defaultPrevented || (e.target as HTMLElement).closest("select")) return;
      const does = find(key, ["visuals"]);
      if (key === "Esc") full ? fill(false) : latest.current.onClose();
      else if (key === "Space" && (e.target as HTMLElement).closest("button")) return;
      else if (does === "full") e.repeat || fill(!full);
      else if (does === "menu") openOptions.current(window.innerWidth / 2 - 130, window.innerHeight / 4);
      else if (does === "play") e.repeat || latest.current.onToggle();
      else if (does === "next") next();
      else if (!isBrowsers(key)) return;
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
        {!full && <WindowBar moves={false} />}
        <canvas
          ref={canvas}
          // The picture moves the window, as there's nothing else to hold. The second press comes here too.
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            if (e.detail === 2) s.viDouble === "full" ? fill(!full) : s.viDouble === "next" && next();
            else if (e.detail === 1 && !full) void getCurrentWindow().startDragging().catch(() => {});
          }}
        />
        {names && credit.name && (
          <p className="credit" data-on={credit.on || awake || s.viNameStays === 0}>
            <b>{credit.name}</b>
            {credit.by && <span>Made by {credit.by}</span>}
          </p>
        )}
        <footer data-song={s.viSongName}>
          <div className="playing">
            {now.current && s.viSongName !== "never" && (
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
          <select className="box" aria-label="Which visuals" value={watch} onChange={(e) => onWatch(e.target.value as Watch)}>
            {choices.map(({ value, name }) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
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
          {full && (
            <button aria-label="Close visuals" title="Close visuals" onClick={onClose}>
              <Icon name="close" />
            </button>
          )}
        </footer>
      </div>
      {menu && <Menu menu={menu} onClose={closeMenu} />}
    </>
  );
}
