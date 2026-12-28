import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { plural, type Song } from "./engine";

export type MenuItem = { name: string; heading?: boolean; danger?: boolean; act?: () => void } | "line";
export type MenuAt = { x: number; y: number; items: MenuItem[] };

/** The right-click menu. */
export function Menu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    const { width, height } = box.current!.getBoundingClientRect();
    setPlace({
      left: Math.max(6, Math.min(menu.x, window.innerWidth - width - 6)),
      top: Math.max(6, Math.min(menu.y, window.innerHeight - height - 6)),
    });
    box.current!.querySelector("button")?.focus();
  }, [menu]);
  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  return (
    <div
      className="menu"
      role="menu"
      ref={box}
      style={place}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const buttons = [...box.current!.querySelectorAll("button")];
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) buttons.at((buttons.indexOf(document.activeElement as HTMLButtonElement) + step) % buttons.length)?.focus();
        if (e.key === "Escape") onClose();
        if (e.key !== "Enter" && e.key !== " ") e.preventDefault();
        e.stopPropagation();
      }}
    >
      {menu.items.map((item, i) =>
        item === "line" ? (
          <hr key={i} />
        ) : item.heading ? (
          <small key={i}>{item.name}</small>
        ) : (
          <button key={i} role="menuitem" className={item.danger ? "danger" : ""} onClick={() => (onClose(), item.act?.())}>
            {item.name}
          </button>
        ),
      )}
    </div>
  );
}

/** A window that stops everything else until it's closed. */
function Box({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} aria-label={title} onClose={onClose} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.target === box.current && box.current.close()}>
      <div className="inside">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export type Question = { title: string; text: string; yes: string; act: () => void };

export function Ask({ question, onClose }: { question: Question; onClose: () => void }) {
  return (
    <Box title={question.title} onClose={onClose}>
      <p>{question.text}</p>
      <div className="buttons">
        <button className="box" autoFocus onClick={onClose}>
          Cancel
        </button>
        <button className="box danger" onClick={() => (onClose(), question.act())}>
          {question.yes}
        </button>
      </div>
    </Box>
  );
}

/** Corrects a song's beat, for the few that are found slightly wrong. */
export function FixBeat({ song, onFix, onClose }: { song: Song; onFix: (nudge: number, barShift: number) => void; onClose: () => void }) {
  const { nudge, barShift } = song;
  return (
    <Box title="Fix the beat" onClose={onClose}>
      <p>
        <b>{song.title}</b> will use these settings every time it’s mixed.
      </p>
      <div className="fix">
        <span>
          Drums sound doubled
          <small>Move the beat until they land together</small>
        </span>
        <div>
          <button className="box" onClick={() => onFix(nudge - 5, barShift)}>
            Earlier
          </button>
          <output>{nudge > 0 ? `+${nudge}` : nudge} ms</output>
          <button className="box" onClick={() => onFix(nudge + 5, barShift)}>
            Later
          </button>
        </div>
      </div>
      <div className="fix">
        <span>
          Songs come in on the wrong beat
          <small>Move the start of the bar</small>
        </span>
        <div role="radiogroup" aria-label="Start of the bar">
          {[0, 1, 2, 3].map((n) => (
            <button key={n} className="box" role="radio" aria-checked={barShift === n} onClick={() => onFix(nudge, n)}>
              {n === 0 ? "As found" : `+${n}`}
            </button>
          ))}
        </div>
      </div>
      <div className="buttons">
        <button className="box" disabled={nudge === 0 && barShift === 0} onClick={() => onFix(0, 0)}>
          Undo both
        </button>
        <button className="box" autoFocus onClick={onClose}>
          Done
        </button>
      </div>
    </Box>
  );
}

export function NewList({ count, onName, onClose }: { count: number; onName: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  return (
    <Box title="New list" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onName(name.trim());
          onClose();
        }}
      >
        <p>{plural(count, "song")} will go in it.</p>
        <input className="naming" autoFocus maxLength={60} aria-label="Name of the list" placeholder="Name of the list" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="buttons">
          <button className="box" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="box" disabled={!name.trim()}>
            Make list
          </button>
        </div>
      </form>
    </Box>
  );
}
