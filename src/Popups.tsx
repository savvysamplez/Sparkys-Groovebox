import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Song } from "./engine";
import type { ActionId } from "./actions";
import { Icon, type IconName } from "./icons";
import { SIXTEEN } from "./look";
import { keyOf } from "./shortcuts";

/** `on` is for one that can be ticked, and `does` is what it does in the list of shortcuts, so its key shows too. */
export type MenuItem = { name: string; icon?: IconName; heading?: boolean; danger?: boolean; /** A dot of this colour before it. */ dot?: string; /** What's after it, and whether that's muted. */ note?: { text: string; muted: boolean }; /** It can't be used now. */ off?: boolean; on?: boolean; does?: ActionId; /** The sixteen colours, to pick one of. */ tones?: { on?: number; pick: (tone: number) => void }; act?: () => void } | "line";
/** `main` is for the one that drops down from the Menu button. */
export type MenuAt = { x: number; y: number; items: MenuItem[]; main?: boolean };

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
    box.current!.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu]);
  useEffect(() => {
    // The button it dropped down from closes it by itself.
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[aria-haspopup=menu][aria-expanded=true]") && onClose();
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
        const buttons = [...box.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) buttons.at((buttons.indexOf(document.activeElement as HTMLButtonElement) + step) % buttons.length)?.focus();
        if (e.key === "Escape" || e.key === "F2") onClose();
        if (e.key !== "Enter" && e.key !== " ") e.preventDefault();
        e.stopPropagation();
      }}
    >
      {menu.items.map((item, i) =>
        item === "line" ? (
          <hr key={i} />
        ) : item.tones ? (
          <div className="tones" key={i} role="group" aria-label={item.name}>
            {SIXTEEN.map((_, tone) => (
              <button key={tone} role="menuitemradio" aria-checked={tone === item.tones!.on} aria-label={`Colour ${tone + 1}`} style={{ background: `var(--pad${tone})` }} onClick={() => (onClose(), item.tones!.pick(tone))} />
            ))}
          </div>
        ) : item.heading ? (
          <small key={i}>{item.name}</small>
        ) : (
          <button
            key={i}
            role={item.on === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.on}
            className={item.danger ? "danger" : ""}
            disabled={item.off}
            onClick={() => (onClose(), item.act?.())}
          >
            {item.icon && <Icon name={item.icon} />}
            {item.dot && <span className="dot" style={{ background: item.dot }} />}
            {item.dot ? <span className="called">{item.name}</span> : item.name}
            {item.note && <span className={item.note.muted ? "note muted" : "note"} style={{ color: item.dot }}>{item.note.text}<Icon name="muted" /></span>}
            {item.does && keyOf(item.does) && <kbd>{keyOf(item.does)}</kbd>}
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

export type Question = { title: string; text: string; yes: string; no?: string; act: () => void };

export function Ask({ question, onClose }: { question: Question; onClose: () => void }) {
  return (
    <Box title={question.title} onClose={onClose}>
      <p>{question.text}</p>
      <div className="buttons">
        <button className="box" autoFocus onClick={onClose}>
          {question.no ?? "Cancel"}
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

type NamingProps = { /** What it starts as. */ start?: string; title: string; label: string; yes: string; text: (name: string) => string; onName: (name: string) => void; onClose: () => void };

/** Asks for a name. */
export function Naming({ start = "", title, label, yes, text, onName, onClose }: NamingProps) {
  const [name, setName] = useState(start);
  return (
    <Box title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onName(name.trim());
          onClose();
        }}
      >
        <p>{text(name.trim())}</p>
        <input className="naming" autoFocus maxLength={60} aria-label={label} placeholder={label} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
        <div className="buttons">
          <button className="box" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="box" disabled={!name.trim()}>
            {yes}
          </button>
        </div>
      </form>
    </Box>
  );
}

const NEW = "\n";

type SaveProps = {
  title: string;
  /** The one that's being changed, if it has been saved before. */
  file: { name: string; category: string; by?: string } | null;
  categories: string[];
  suggested: string[];
  /** Where the last category that was used is kept. */
  remember: string;
  /** Whether it asks who made it. */
  signed?: boolean;
  /** The category a new one starts in, or nothing for the last that was used. */
  into?: string;
  /** What to call a new one to begin with, if it came from something with a name. */
  called?: string;
  newName: () => string;
  onSave: (name: string, category: string, by: string, replace: boolean) => Promise<void>;
  onClose: () => void;
};

/** Names something the user has made, and chooses where it goes. */
export function SaveBox({ title, file, categories, suggested, remember, into, signed, called: first, newName, onSave, onClose }: SaveProps) {
  const all = [...new Set([...categories, ...suggested])].sort((a, b) => a.localeCompare(b));
  const [name, setName] = useState(() => file?.name ?? (first || newName()));
  const [category, setCategory] = useState(() => {
    const last = file?.category || into || localStorage.getItem(remember) || "";
    return all.includes(last) ? last : suggested[1];
  });
  const [own, setOwn] = useState("");
  const [by, setBy] = useState(() => file?.by || localStorage.getItem("madeBy") || "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const place = (category === NEW ? own : category).trim();
  const save = async (replace: boolean) => {
    if (busy || !name.trim() || !place) return;
    // A copy needs a name of its own.
    const called = !replace && name.trim() === file?.name && place === file.category ? newName() : name.trim();
    setBusy(true);
    try {
      await onSave(called, place, by, replace);
      if (signed && by.trim() !== file?.by) localStorage.setItem("madeBy", by.trim());
      localStorage.setItem(remember, place);
      onClose();
    } catch (e) {
      setProblem(`${e}.`);
      setBusy(false);
    }
  };
  return (
    <Box title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(file !== null);
        }}
      >
        <label className="field">
          Name
          <span>
            <input className="naming" autoFocus maxLength={60} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
            <button className="box" type="button" onClick={() => setName(newName())}>
              <Icon name="dice" />
              Another name
            </button>
          </span>
        </label>
        <label className="field">
          Category
          <select className="box" value={category} onChange={(e) => setCategory(e.target.value)}>
            {all.map((c) => (
              <option key={c}>{c}</option>
            ))}
            <option value={NEW}>New category…</option>
          </select>
        </label>
        {category === NEW && (
          <input className="naming" autoFocus maxLength={60} aria-label="Name of the new category" placeholder="Name of the new category" value={own} onChange={(e) => setOwn(e.target.value)} />
        )}
        {signed && (
          <label className="field">
            Made by
            <input className="naming" maxLength={60} placeholder="Your name, to show on the screen (optional)" value={by} onChange={(e) => setBy(e.target.value)} />
          </label>
        )}
        {problem && (
          <p className="danger" role="alert">
            {problem}
          </p>
        )}
        <div className="buttons">
          <button className="box" type="button" onClick={onClose}>
            Cancel
          </button>
          {file && (
            <button className="box" type="button" disabled={busy || !name.trim() || !place} onClick={() => save(false)}>
              Save as a new one
            </button>
          )}
          <button className="box main" disabled={busy || !name.trim() || !place}>
            {file ? "Save changes" : "Save"}
          </button>
        </div>
      </form>
    </Box>
  );
}
