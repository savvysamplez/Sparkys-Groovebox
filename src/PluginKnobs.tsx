// A plugin's own knobs, on its place in the rack. knobs.ts says which go on which page. They're turned right in the
// plugin, and follow it when they're turned in its own window.

import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { engine } from "./engine";
import type { Insert } from "./inserts";
import { fromMiddle, kindOf, MINE, pagesOf, rowsOf, snapped, stagesOf, tidyName, tidyText, usable, type Knob, type Knobs, type Part, type Placed, type Reading, type Turned } from "./knobs";
import { arc, KnobTurn, Rings } from "./KnobTurn";
import { amountOf, amountText, type Mark, type Mover } from "./movers";
import { tip } from "./Tip";
import { notch, useTurn } from "./turning";
import { useSettings } from "./using";

const ears = new Set<(turned: Turned) => void>();
let hearing = false;
function hear(ear: (turned: Turned) => void) {
  ears.add(ear);
  if (!hearing) void listen<Turned>("insert-knobs", (e) => ears.forEach((one) => one(e.payload)));
  hearing = true;
  return () => void ears.delete(ear);
}

/** What a plugin has, once it's open. `run` is where the engine has it, and `busy` is while anything there is opening. */
function useKnobs(run: number | undefined, key: number, busy: boolean) {
  const [list, setList] = useState<Knobs | null>(null);
  const [touched, setTouched] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (run === undefined) return;
    let over = false;
    engine.insertKnobs(run, key).then((now) => !over && now && setList(now), () => {});
    const stop = hear((t) => {
      if (t.id !== run || t.key !== key) return;
      if (t.anew) setRound((n) => n + 1);
      if (t.touched !== null) setTouched(t.touched);
    });
    return () => ((over = true), stop());
  }, [run, key, busy, round]);
  return { list, touched };
}

/** Where these are, for as long as they show. */
function useReadings(run: number | undefined, key: number, list: Knobs | null, ids: number[]) {
  const [at, setAt] = useState(new Map<number, Reading>());
  const [choices, setChoices] = useState(new Map<number, [number, string][]>());
  const [by] = useState(() => Math.floor(Math.random() * 2 ** 32));
  /** They're asked for one after another, as the last is the one that counts. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const add = (some: Reading[]) => some.length > 0 && setAt((was) => new Map([...was, ...some.map((r) => [r.knob, r] as const)]));
  const wanted = ids.join();
  useEffect(() => {
    if (run === undefined || !list || !wanted) return;
    let over = false;
    const stop = hear((t) => t.id === run && t.key === key && add(t.readings));
    queue.current = queue.current.then(async () => {
      const now = over ? null : await engine.watchKnobs(run, key, wanted.split(",").map(Number), by);
      if (over || !now) return;
      add(now.readings);
      setChoices(new Map(now.choices.map((c) => [c.knob, c.all])));
    }).catch(() => {});
    return () => ((over = true), stop());
  }, [run, key, list, wanted, by]);
  useEffect(() => {
    if (run === undefined) return;
    return () => void (queue.current = queue.current.then(() => engine.watchKnobs(run, key, [], by)).catch(() => {}));
  }, [run, key, by]);
  return { at, choices };
}

// ---- One of them ----

/** While the knobs for a wave or a big knob are being chosen, dragging on one says how far it goes. `null` takes it off. */
export type Mapping = { mover: Mover; onMove: (knob: Knob, amount: number | null) => void };
/** What moves them, and the colour of each of those. */
type Moving = { tones: Map<number, string>; mapping?: Mapping };
type OneProps = Moving & { knob: Knob; name: string; big: boolean; reading?: Reading; choices?: [number, string][]; marks: Mark[]; onTurn: (value: number) => void; onMenu: (x: number, y: number) => void };
const NONE: Mark[] = [];

function One({ knob, name, big, reading, choices, marks, tones, mapping, onTurn, onMenu }: OneProps) {
  const settings = useSettings();
  /** Where the user has it, until the plugin has said the same. */
  const [mine, setMine] = useState<number | null>(null);
  const timer = useRef(0);
  const held = useRef(false);
  const [mapped, setMapped] = useState(false);
  const value = mine ?? reading?.value ?? knob.plain ?? 0;
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => () => clearTimeout(timer.current), []);
  const settle = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => held.current || setMine(null), 400);
  };
  const set = (to: number) => {
    const next = snapped(knob, to);
    settle();
    if (next === latest.current) return;
    latest.current = next;
    setMine(next);
    onTurn(next);
  };
  const nudge = (way: number, by: number) => {
    const moved = snapped(knob, latest.current + way * by);
    set(knob.steps > 0 && (moved - latest.current) * way <= 0 ? latest.current + way / knob.steps : moved);
  };
  const back = () => knob.plain !== null && set(knob.plain);
  const kind = kindOf(knob, choices?.map((c) => c[1]));
  const joined = mapping && marks.find((m) => m.mover.key === mapping.mover.key)?.move;
  const amount = joined?.amount ?? 0;
  const map = (to: number) => amountOf(to) !== amount && mapping!.onMove(knob, amountOf(to));
  const nudgeMap = (way: number, by: number) => map(amount + way * Math.max(0.01, by));
  const box = useTurn<HTMLDivElement>(kind !== "knob" ? null : (way, slow) => (mapping ? nudgeMap(way, notch(Infinity, slow) * settings.wheelSize) : nudge(way, notch(knob.steps || Infinity, slow) * settings.wheelSize)));
  const full = tidyName(knob.name);
  const text = tidyText(reading?.text ?? "", value);
  const menu = { onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), e.stopPropagation(), onMenu(e.clientX, e.clientY)) };
  if (kind !== "knob") {
    const now = choices!.reduce((best, c, i) => (Math.abs(c[0] - value) < Math.abs(choices![best][0] - value) ? i : best), 0);
    return (
      <div ref={box} className="pk pick" {...menu}>
        <span title={full}>{name}</span>
        {kind === "switch" ? (
          <button className="switch" role="switch" aria-label={full} aria-checked={now === 1} {...tip(full)} onClick={() => set(choices![1 - now][0])} />
        ) : (
          <select className="box" aria-label={full} title={`${full}: ${choices![now][1]}`} value={now} onChange={(e) => set(choices![Number(e.target.value)][0])}>
            {choices!.map(([, word], i) => <option key={i} value={i}>{word}</option>)}
          </select>
        )}
      </div>
    );
  }
  const start = fromMiddle(knob) ? 0.5 : 0;
  const arcs = (
    <>
      <path d={arc(0, 1)} stroke="var(--edge)" />
      {Math.abs(value - start) > 0.004 && <path d={arc(Math.min(start, value), Math.max(start, value))} stroke="var(--mine)" />}
      {marks.length > 0 && <Rings marks={marks} value={value} tones={tones} />}
    </>
  );
  return (
    <div ref={box} className={["pk", big && "main", marks.length > 0 && "moved", mapping && "can", joined && "joined"].filter(Boolean).join(" ")} style={mapping && ({ "--map": tones.get(mapping.mover.key) } as CSSProperties)} {...menu}>
      <span title={full}>{name}</span>
      {mapping ? (
        <KnobTurn
          key="map" label={`How far ${full} goes`} text={amountText(mapping.mover, amount)} hint=" to say how far it goes. Double-click to take it off." at={value} value={amount} low={-1}
          onSet={map} onNudge={nudgeMap} onBack={() => mapping.onMove(knob, null)}
          onHold={(on) => {
            setMapped(on);
            if (!on && joined && amount === 0) mapping.onMove(knob, null);
          }}
          over={mapped && <b className="howFar">{amountText(mapping.mover, amount)}</b>}
        >
          {arcs}
        </KnobTurn>
      ) : (
        <KnobTurn
          key="turn" label={full} text={text} hint={`.${settings.doubleBack && knob.plain !== null ? " Double-click to put it back." : ""} Right-click for more.`} at={value}
          onSet={set} onNudge={nudge} onBack={back}
          onHold={(on) => {
            held.current = on;
            if (!on) settle();
          }}
        >
          {arcs}
        </KnobTurn>
      )}
      <output title={text}>{text}</output>
    </div>
  );
}

/** What the knobs do to a note: how fast it comes up, where it stays, and how it goes. It's only a picture. */
function Shape({ stages }: { stages: number[] }) {
  const [attack, decay, sustain, release] = stages;
  const x1 = 6 + attack * 50;
  const x2 = x1 + 12 + decay * 50;
  const x3 = x2 + 34;
  const x4 = x3 + 8 + release * 54;
  const y = 72 - sustain * 60;
  const line = `M6 72L${x1} 12Q${x1 + 6} ${y} ${x2} ${y}H${x3}Q${x3 + 7} 72 ${x4} 72`;
  return (
    <svg className="noteShape" viewBox="0 0 220 84" aria-hidden="true">
      <path className="grid" d="M0 28H220M0 56H220M55 0V84M110 0V84M165 0V84" />
      <path className="under" d={`${line}Z`} />
      <path className="line" d={line} />
      {[[x1, 12], [x2, y], [x3, y]].map(([x, top], i) => <circle key={i} cx={x} cy={top} r="3.5" />)}
    </svg>
  );
}

// ---- All of it ----

const TABS = 5;
type FaceProps = Moving & {
  item: Insert;
  /** What moves each knob. */
  marks?: Map<number, Mark[]>;
  run: number | undefined;
  busy: boolean;
  wrong?: string;
  /** What's at the end of its top row. */
  end: ReactNode;
  onPage: (name: string) => void;
  onOpen: () => void;
  onTry: () => void;
  onKnobMenu: (knob: Knob, x: number, y: number) => void;
};

/** What shows of a plugin that isn't folded: a page of its knobs. */
export function Face({ item, run, busy, wrong, marks, tones, mapping, end, onPage, onOpen, onTry, onKnobMenu }: FaceProps) {
  const { stRackKnobs, stRackPage } = useSettings();
  const { key, knobs: mine, vendor } = item;
  const { list } = useKnobs(stRackKnobs && !wrong ? run : undefined, key, busy);
  const pages = useMemo(() => (list && stRackKnobs ? pagesOf(list, mine, stRackPage) : []), [list, mine, stRackKnobs, stRackPage]);
  const page = pages.find((p) => p.name === item.page) ?? pages[0];
  const { at, choices } = useReadings(run, key, list, page && !wrong ? page.parts.flatMap((p) => p.knobs.map((k) => k.knob.id)) : []);
  const tabs = pages.length <= TABS ? pages : pages.slice(0, TABS - 1);
  const rest = pages.slice(tabs.length);
  const one = ({ knob, name }: Placed, big: boolean) => (
    <One key={knob.id} knob={knob} name={name} big={big} reading={at.get(knob.id)} choices={choices.get(knob.id)} marks={marks?.get(knob.id) ?? NONE} tones={tones} mapping={mapping} onTurn={(value) => void engine.turnKnob(run!, key, knob.id, value)} onMenu={(x, y) => onKnobMenu(knob, x, y)} />
  );
  const part = ({ name, knobs }: Part) => {
    const stages = name === "Shape" ? stagesOf(knobs) : null;
    const { across, big } = stages ? { across: knobs.length <= 4 ? knobs.length : Math.ceil(knobs.length / 2), big: 0 } : rowsOf(knobs.length);
    return (
      <div key={name} className="knobPart" role="group" aria-label={name || page.name}>
        {name && <h4>{name}</h4>}
        {stages && <Shape stages={stages.map((s, i) => (s ? (at.get(s.knob.id)?.value ?? s.knob.plain ?? 0.5) : i === 2 ? 0.55 : 0.4))} />}
        <div className="knobRow">{knobs.slice(0, across).map((k, i) => one(k, i < big))}</div>
        {knobs.length > across && <div className="knobRow">{knobs.slice(across).map((k) => one(k, false))}</div>}
      </div>
    );
  };
  return (
    <div className="devFace">
      <header>
        {pages.length > 1 && !wrong ? (
          <nav aria-label={`Pages of ${item.name}`}>
            {tabs.map((p) => <button key={p.name} aria-pressed={p === page} onClick={() => onPage(p.name)}>{p.name}</button>)}
            {rest.length > 0 && (
              <select aria-label="More pages" className={rest.includes(page) ? "on" : undefined} value={rest.includes(page) ? page.name : ""} onChange={(e) => e.target.value && onPage(e.target.value)}>
                <option value="">More…</option>
                {rest.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            )}
          </nav>
        ) : (
          <small title={vendor}>{vendor || (item.synth ? "Synth" : "Effect")}</small>
        )}
        <span className="devEnd">{end}</span>
      </header>
      {page && !wrong ? (
        <div key={page.name} className="devBody">{page.parts.map(part)}</div>
      ) : (
        <div className="devPlain">
          <p className={wrong ? "wrong" : undefined} role={wrong ? "alert" : undefined}>{wrong || (busy ? "Opening…" : "Its knobs are in its own window.")}</p>
          {wrong ? <button className="box" onClick={onTry}>Try again</button> : !busy && <button className="box" onClick={onOpen}>Open</button>}
        </div>
      )}
    </div>
  );
}

// ---- Choosing them ----

/** As many as are listed at once. A search finds the others. */
const MOST = 150;
/** The user's own pick of a plugin's knobs. */
export function KnobChooser({ item, run, busy, onChange }: { item: Insert; run: number | undefined; busy: boolean; onChange: (knobs: number[]) => void }) {
  const { list, touched } = useKnobs(run, item.key, busy);
  const [search, setSearch] = useState("");
  const all = useMemo(() => usable(list?.knobs ?? []).map((k) => ({ id: k.id, name: tidyName(k.name) })), [list]);
  const mine = item.knobs ?? [];
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((k) => words.every((w) => k.name.toLowerCase().includes(w)));
  const chosen = mine.flatMap((id) => all.find((k) => k.id === id) ?? []);
  const last = all.find((k) => k.id === touched);
  const flip = (id: number) => onChange(mine.includes(id) ? mine.filter((k) => k !== id) : [...mine, id]);
  const tick = (k: { id: number; name: string }) => (
    <label key={k.id}>
      <input type="checkbox" checked={mine.includes(k.id)} onChange={() => flip(k.id)} />
      {k.name}
    </label>
  );
  return (
    <div className="knobChoice">
      <p className="muted">Tick the ones you want. They get a page of their own, “{MINE}”, which comes first.</p>
      <div className="knobLast">
        <span>{last ? <>You last turned <b>{last.name}</b></> : "Or turn one in the plugin’s own window, and it shows here."}</span>
        {last && <button className="box" disabled={mine.includes(last.id)} onClick={() => flip(last.id)}>{mine.includes(last.id) ? "Added" : "Add it"}</button>}
      </div>
      <input className="search" type="search" autoFocus placeholder={`Search ${all.length} knobs`} aria-label="Search the knobs" value={search} onChange={(e) => setSearch(e.target.value)} />
      {chosen.length > 0 && words.length === 0 && (
        <>
          <h4>Yours <button className="box" onClick={() => onChange([])}>Clear them</button></h4>
          {chosen.map(tick)}
          <h4>All of them</h4>
        </>
      )}
      {found.slice(0, MOST).map(tick)}
      {found.length > MOST && <p className="muted">And {found.length - MOST} more. Search to find them.</p>}
      {found.length === 0 && <p className="muted">{list ? "None by that name." : "It isn’t open yet."}</p>}
    </div>
  );
}
