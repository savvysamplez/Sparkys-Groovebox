// The Options page. A tab for each part of the Groovebox, its sections down the left, and small boxes of
// options that fill the width. What's on it is in optionList.ts.

import { emit, listen } from "@tauri-apps/api/event";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ACTIONS, bind, isFixed, isPad, keyMap, keyName, nameOf, partsOf, setOf, usersOf, zoomsMusic, type ActionId, type Keys } from "./actions";
import { useArea } from "./Area";
import { percent } from "./Controls";
import { engine, type Pads, type Sample, type Speakers, type View } from "./engine";
import { SAFE } from "./groove";
import { Icon } from "./icons";
import { isTaken, keepNamed } from "./layouts";
import { everythingBack, optionList, sieve, TABS, type Now, type Row, type Section, type TabName } from "./optionList";
import { Naming, type MenuAt, type Question } from "./Popups";
import { catchKeys } from "./shortcuts";
import { ThemePanel } from "./ThemePanel";
import { tip } from "./Tip";

/** Which part of the page is open. With no section, it's everything in the tab. */
export type Opened = { tab: TabName; section: string | null };
type Props = {
  now: Omit<Now, "does" | "change" | "pads" | "grooves" | "speakers"> & { does: Omit<Now["does"], "go" | "allBack" | "pads" | "myKeys" | "saveKeys" | "putKeysBack"> };
  spot: Opened;
  onSpot: (spot: Opened) => void;
  attempt: (work: Promise<unknown>) => void;
  onChange: (part: Partial<View>) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  onClose: () => void;
  say: (text: string) => void;
};

/** Keys that are for writing with, so they don't look anything up in the search. */
const WRITING = /^Ctrl\+[ACVXYZ]$|^(Shift\+)?(Backspace|Delete|Left|Right|Up|Down|Home|End|Space|Esc|Tab|Enter|Caps Lock|.)$|^Ctrl\+(Shift\+)?(Left|Right|Home|End|Backspace|Delete)$|^Numpad/;
const written = (key: string) => partsOf(key).join(" + ");
const sorted = (mine: Keys["mine"]) => JSON.stringify(Object.entries(mine).sort(([a], [b]) => a.localeCompare(b)));

export function Options({ now, spot, onSpot, attempt, onChange, onMenu, onAsk, onClose, say }: Props) {
  const { view, keys } = now;
  const map = useMemo(() => keyMap(keys), [keys]);
  /** What's in the search: words, or keys that were pressed there. */
  const [look, setLook] = useState({ text: "", key: "" });
  const [changed, setChanged] = useState(false);
  /** The row the mouse is over, which the bar along the bottom tells about. */
  const [over, setOver] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const page = useRef<HTMLDivElement>(null);

  // ---- What goes for all the pads, which the sampler keeps ----

  const [pads, setPads] = useState<Pads | null>(null);
  useEffect(() => {
    const read = () => attempt(engine.samples().then((all) => waiting.current || setPads(all.pads)));
    read();
    const stop = listen("samples", read);
    return () => void stop.then((off) => off());
  }, []);
  const [grooves, setGrooves] = useState<Sample[]>([]);
  useEffect(() => attempt(engine.grooves().then((all) => setGrooves(all.filter((g) => g.category !== SAFE)))), []);
  const [speakers, setSpeakers] = useState<Speakers[]>([]);
  useEffect(() => {
    const read = () => attempt(engine.speakers().then(setSpeakers));
    read();
    // Some may have been plugged in since.
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  /** Changes that haven't been sent. Dragging a slider makes a lot of them. */
  const waiting = useRef<Partial<Pads> | null>(null);
  const changePads = (part: Partial<Pads>) => {
    setPads((old) => old && { ...old, ...part });
    if (waiting.current) return void Object.assign(waiting.current, part);
    waiting.current = { ...part };
    setTimeout(() => {
      const send = waiting.current!;
      waiting.current = null;
      // What's on the pads may have been changed in another window, and that one has to hear about this.
      attempt(engine.samples().then((all) => engine.setPads({ ...all.pads, ...send })).then(() => emit("samples", "")));
    }, 120);
  };

  // ---- Your own sets of keys ----

  const saved = keys.saved ?? [];
  const using = saved.find((s) => s.set === keys.set && zoomsMusic(s) === zoomsMusic(keys) && sorted(s.mine) === sorted(keys.mine));
  const use = (one: Omit<Keys, "saved">) => onChange({ keys: { set: one.set, mine: one.mine, ...(one.music !== undefined && { music: one.music }), ...(keys.saved && { saved: keys.saved }) } });
  const start = setOf(keys.set).name;
  const myKeys = (from: HTMLElement) => {
    const { left, bottom } = from.getBoundingClientRect();
    const at = { x: left, y: bottom + 4 };
    if (saved.length === 0) return say("You haven’t saved any yet. Change some keys, and then press “Save…” below it.");
    onMenu({
      ...at,
      items: [
        { name: "My keys", heading: true },
        ...saved.map((s) => ({
          name: s.name,
          on: s === using,
          act: () => (Object.keys(keys.mine).length > 0 && !using ? onAsk({ title: `Use ${s.name}?`, text: "The changes you’ve made since you last saved will be lost.", yes: "Use it", act: () => use(s) }) : use(s)),
        })),
        "line",
        {
          name: "Delete one…",
          danger: true,
          act: () => onMenu({ ...at, items: [{ name: "Delete which one?", heading: true }, ...saved.map((s) => ({ name: s.name, danger: true, act: () => onChange({ keys: { ...keys, saved: saved.filter((other) => other !== s) } }) }))] }),
        },
      ],
    });
  };

  // ---- What's on the page ----

  const allBack = () => {
    const back = everythingBack({ ...now, pads, grooves, speakers });
    if (Object.keys(back.view).length === 0 && Object.keys(back).length === 1) return say("Nothing has been changed.");
    onAsk({
      title: "Put every option back?",
      text: "All of them, in every tab, go back to how they started. Your theme stays, and so do your songs, lists, samples and anything you’ve saved.",
      yes: "Put them back",
      act: () => {
        onChange(back.view);
        if (back.switches) now.onSwitches(back.switches);
        if (back.pads) changePads(back.pads);
        if (back.many !== undefined) now.does.many(back.many);
        if (back.cable !== undefined) now.does.cable(back.cable);
        if (back.paused !== undefined) now.does.pauseBeats(back.paused);
        say("Every option is back to how it started.");
      },
    });
  };
  const go = (tab: TabName, section: string | null) => (setLook({ text: "", key: "" }), setChanged(false), setOver(null), onSpot({ tab, section }));
  const tabs = optionList({
    ...now,
    pads,
    grooves,
    speakers,
    change: onChange,
    does: {
      ...now.does,
      pads: changePads,
      go,
      myKeys,
      saveKeys: () => setNaming(true),
      allBack,
      putKeysBack: () => onAsk({ title: "Put all the keys back?", text: `Your changes will go, and it’ll be just as ${start} has it. Any you’ve saved are kept.`, yes: "Put them back", act: () => use({ set: keys.set, mine: {} }) }),
    },
  });
  const finding = !!look.text.trim() || !!look.key;
  const looking = finding || changed;
  const found = looking ? sieve(tabs, { ...look, changed }, (id) => map.of[id]) : null;
  const tab = tabs.find((t) => t.name === spot.tab) ?? tabs[0];
  const section = tab.sections.find((s) => s.name === spot.section) ?? null;
  const shown = found ? found.flatMap((t) => t.sections.map((s) => ({ ...s, path: [t.name, s.name] }))) : (section ? [section] : tab.sections).map((s) => ({ ...s, path: section ? [] : [s.name] }));
  const idOf = (path: string[], group: string, row: Row) => [...path, group, row.kind === "key" ? row.action : row.name].join("/");
  const rowOver = shown.flatMap((s) => s.groups.flatMap((g) => g.rows.map((row) => ({ id: idOf(s.path, g.name, row), row })))).find(({ id }) => id === over)?.row;
  useEffect(() => void page.current?.scrollTo(0, 0), [spot, looking]);

  // ---- Choosing a new key ----

  /** The one that's getting a key, and the key that goes if it's taking the place of one. */
  const [choosing, setChoosing] = useState<{ id: ActionId; old: string | null } | null>(null);
  const [trouble, setTrouble] = useState("");
  const choose = (id: ActionId, old: string | null) => (setTrouble(""), setChoosing({ id, old }));
  const give = (id: ActionId, old: string | null, key: string | null) => {
    const others = map.of[id].filter((k) => k !== old && k !== key);
    const at = old === null ? others.length : map.of[id].indexOf(old);
    onChange({ keys: bind(keys, id, key === null ? others : others.toSpliced(at, 0, key)) });
    setChoosing(null);
  };
  const pressed = useRef((_: string) => {});
  pressed.current = (key) => {
    if (!choosing) return;
    const { id, old } = choosing;
    if (key === "Esc") return setChoosing(null);
    if (isFixed(key)) return setTrouble(`${written(key)} always does the same thing. Try another.`);
    if (map.of[id].includes(key)) return setChoosing(null);
    const others = usersOf(map, id, key);
    const pad = isPad(key) && !ACTIONS.find((a) => a.id === id)!.in.includes("visuals");
    if (others.length === 0 && !pad) return give(id, old, key);
    setChoosing(null);
    onAsk({
      title: `${written(key)} is taken`,
      text: `${others.length > 0 ? `It’s for “${others.map(nameOf).join("” and “")}”.` : "It plays a pad in the sampler."} Use it for “${nameOf(id)}” instead?`,
      yes: "Use it here",
      act: () => give(id, old, key),
    });
  };
  const listening = choosing !== null;
  useEffect(() => {
    if (!listening) return;
    const stop = () => setChoosing(null);
    catchKeys((key) => pressed.current(key));
    window.addEventListener("blur", stop);
    return () => {
      catchKeys(null);
      window.removeEventListener("blur", stop);
    };
  }, [listening]);
  /** The keys of a shortcut, on small caps that change them. */
  const caps = (id: ActionId) =>
    choosing?.id === id ? (
      <span className="oKeys">
        <b role="status">Press the keys…</b>
        {choosing.old !== null && <button onClick={() => give(id, choosing.old, null)}>No key</button>}
        <button onClick={() => setChoosing(null)}>Cancel</button>
      </span>
    ) : (
      <span className="oKeys">
        {map.of[id].map((key) => (
          <button key={key} className="oCap" aria-label={`${nameOf(id)}: ${written(key)}. Change it`} onClick={() => choose(id, key)}>
            {partsOf(key).map((part, i) => (
              <Fragment key={i}>
                {i > 0 && "+"}
                <kbd>{part}</kbd>
              </Fragment>
            ))}
          </button>
        ))}
        {map.of[id].length === 0 ? (
          <button className="oNone" aria-label={`${nameOf(id)}: no key. Choose one`} onClick={() => choose(id, null)}>
            No key
          </button>
        ) : (
          <button className="oMore" aria-label={`Another key for ${nameOf(id)}`} onClick={() => choose(id, null)}>
            <Icon name="plus" />
          </button>
        )}
      </span>
    );

  /** What to say about a row along the bottom. */
  const about = (row: Row) => {
    if (row.off) return row.off;
    if (row.kind !== "key") return row.hint;
    if (choosing?.id === row.action) return trouble || "Press the keys you want, or Esc to leave it as it was.";
    const lost = map.lost[row.action];
    if (keys.mine[row.action]) return `This one’s yours. ${row.hint}`;
    return lost ? `Its usual key is yours for “${nameOf(lost)}”. ${row.hint}` : row.hint;
  };

  const line = (row: Row, id: string) => {
    const { name, hint, off } = row;
    const named = { "aria-label": name, "aria-description": off ?? hint, disabled: !!off };
    return (
      <div
        key={id}
        className={["o", row.back && "ch", off && "off", over === id && "hot", row.kind === "key" && choosing?.id === row.action && "wait"].filter(Boolean).join(" ")}
        onPointerEnter={() => setOver(id)}
        onFocus={() => setOver(id)}
        onClick={row.kind === "flip" && !off ? () => row.set(!row.on) : undefined}
        onContextMenu={(e) => (e.preventDefault(), row.back?.())}
      >
        <span>{name}</span>
        {row.kind === "flip" && <button className="switch" role="switch" aria-checked={row.on} {...named} onClick={(e) => (e.stopPropagation(), row.set(!row.on))} />}
        {row.kind === "pick" && (
          <select {...named} value={row.at} onChange={(e) => row.set(Number(e.target.value))}>
            {row.all.map((text, i) => (
              <option key={i} value={i}>
                {text}
              </option>
            ))}
          </select>
        )}
        {row.kind === "slide" && <LetGo {...row} />}
        {row.kind === "press" && (
          <button className="oPress" {...named} onClick={(e) => row.act(e.currentTarget)}>
            {row.text}
          </button>
        )}
        {row.kind === "key" && caps(row.action)}
        {row.kind === "says" && <em>{row.text}</em>}
      </div>
    );
  };

  /** Shows where a box is, in a section with a lot of them. */
  const point = (name: string) => {
    const box = [...(page.current?.querySelectorAll<HTMLElement>("[data-group]") ?? [])].find((el) => el.dataset.group === name);
    box?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    box?.animate([{ borderColor: "var(--clear)" }, {}], 1200);
  };
  const box = (s: Section & { path: string[] }) =>
    s.groups.map((group) =>
      group.panel && section && !looking ? (
        <div key="panel" className="settings oPanel">
          <ThemePanel onMenu={onMenu} onAsk={onAsk} say={say} view={view} attempt={attempt} onChange={onChange} />
        </div>
      ) : (
        <section key={[...s.path, group.name].join()} className="oBox" data-group={group.name}>
          <h4>
            {s.path.map((part) => (
              <Fragment key={part}>
                <span>{part}</span> ›{" "}
              </Fragment>
            ))}
            {group.name}
          </h4>
          {group.rows.map((row) => line(row, idOf(s.path, group.name, row)))}
          {group.note && <p>{group.note}</p>}
        </section>
      ),
    );
  const typed = (e: KeyboardEvent<HTMLInputElement>) => {
    const key = keyName(e.nativeEvent);
    if (e.key === "Escape") setLook({ text: "", key: "" });
    if (!key || WRITING.test(key)) return;
    e.preventDefault();
    e.stopPropagation();
    setLook({ text: "", key });
  };

  return (
    <section {...useArea("options", "opt")} aria-label="Options">
      <div className="oTop">
        <nav aria-label="Parts of the Groovebox">
          {TABS.map((name) => (
            <button key={name} aria-current={!looking && name === tab.name ? "page" : undefined} onClick={() => go(name, null)}>
              {name}
            </button>
          ))}
        </nav>
        <label className="oFind" {...tip("Search all options", "In every tab. You can press some keys here too, to see what they do")}>
          <Icon name="search" />
          <input type="search" id="search" aria-label="Search all options" placeholder="Search all options" value={look.key ? written(look.key) : look.text} onChange={(e) => setLook({ text: look.key ? "" : e.target.value, key: "" })} onKeyDown={typed} />
        </label>
        <button className="box" aria-pressed={changed} {...tip("Changed", "Show only the ones you’ve changed, in every tab")} onClick={() => setChanged(!changed)}>
          Changed
        </button>
        <button className="box" onClick={onClose}>
          Done
        </button>
      </div>
      <div className="oBody">
        <nav className="oTree" aria-label={`Sections of ${tab.name}`}>
          <button aria-current={!looking && !section ? "true" : undefined} onClick={() => go(tab.name, null)}>
            <i />
            Everything in {tab.name}
          </button>
          {tab.sections.map((s) => {
            const open = !looking && s === section;
            const count = s.groups.reduce((sum, g) => sum + g.rows.filter((r) => r.back).length, 0);
            return (
              <Fragment key={s.name}>
                <button aria-current={open ? "true" : undefined} aria-expanded={open} onClick={() => go(tab.name, open ? null : s.name)}>
                  <i>{open ? "▼" : "▶"}</i>
                  {s.name}
                  {count > 0 && <b aria-label={`${count} changed`}>{count}</b>}
                </button>
                {open &&
                  s.groups.length > 1 &&
                  s.groups.map((g) => (
                    <button key={g.name} className="sub" onClick={() => point(g.name)}>
                      {g.name}
                    </button>
                  ))}
              </Fragment>
            );
          })}
        </nav>
        <div className="oPage" ref={page} onPointerLeave={() => setOver(null)}>
          {shown.length === 0 && <p className="muted">{look.key ? `${written(look.key)} doesn’t do anything yet.` : finding ? "No option matches that." : "You haven’t changed anything yet."}</p>}
          <div className="oCols">{shown.map(box)}</div>
        </div>
      </div>
      <div className="oHint" role="status">
        {rowOver ? (
          <>
            <b>{rowOver.name}</b>
            <span title={about(rowOver)}>{about(rowOver)}</span>
            {rowOver.back && <span>Right-click to put it back</span>}
          </>
        ) : (
          <span>{found ? "" : "Rest the mouse on an option to see what it does. A blue bar means you’ve changed it."}</span>
        )}
      </div>
      {naming && (
        <Naming
          title="Save my keys"
          label="Name"
          yes="Save"
          start={using?.name ?? "My keys"}
          text={(name) => (isTaken(name, saved) ? "You have one with that name, and this will take its place." : "It keeps the set you started from and all of your changes.")}
          onClose={() => setNaming(false)}
          onName={(name) => {
            const { saved: _, ...one } = keys;
            onChange({ keys: { ...keys, saved: keepNamed(saved, { ...one, name }) } });
            say(`${name} is saved. It’s under “My keys”.`);
          }}
        />
      )}
    </section>
  );
}

/** A slider that only counts once it's let go of, or it would move from under the mouse as everything changed size. */
function LetGo({ name, hint, value, min, max, step, plain, set }: Extract<Row, { kind: "slide" }>) {
  const [now, setNow] = useState(value);
  useEffect(() => setNow(value), [value]);
  const slider = useRef<HTMLInputElement>(null);
  const done = useRef(() => {});
  done.current = () => now !== value && set(now);
  useEffect(() => {
    // The browser's own "change" comes when a slider is let go of. React's comes all the way along.
    const el = slider.current!;
    const change = () => setTimeout(() => done.current());
    el.addEventListener("change", change);
    // The wheel has no letting go, so it counts once it's been still for a moment.
    let still = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      clearTimeout(still);
      still = window.setTimeout(() => done.current(), 500);
    };
    el.addEventListener("wheel", wheel, { passive: true });
    return () => {
      clearTimeout(still);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("change", change);
    };
  }, []);
  return (
    <>
      <input
        ref={slider}
        type="range"
        aria-label={name}
        aria-description={hint}
        aria-valuetext={percent(now)}
        min={min}
        max={max}
        step={step}
        value={now}
        style={{ "--level": `${((now - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => setNow(Number(e.target.value))}
        onDoubleClick={() => (setNow(plain), set(plain))}
      />
      <output>{percent(now)}</output>
    </>
  );
}
