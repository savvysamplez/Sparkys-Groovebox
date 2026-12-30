// The rack of one of the studio's tracks or groups: the user's own plugins, from the first to the last, and racks
// inside it, which can have chains side by side and more racks in those. It goes from left to right, or down if it's in a tall panel. Like the mixer, what it shows is
// from a `Board` and all it does is an `Op`, so it can be in another window.

import { listen } from "@tauri-apps/api/event";
import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Pointer } from "react";
import type { Board, Op } from "./desk";
import { engine, type Sample } from "./engine";
import { Icon } from "./icons";
import { chainOf, chainsIn, everyItem, findChain, findItem, freshBox, freshChain, freshKey, isBox, isMover, isPlugin, itemsOf, kindsText, nameOf, nextChain, plainName, pluginsIn, runOf, type Box, type Chain, type Insert, type Item, type Shown } from "./inserts";
import { MINE, tidyName, toneFor, type Knob } from "./knobs";
import { Fader, Meter, MuteSolo, type PanelProps } from "./MixerPanels";
import { deepOf, TONES } from "./nest";
import { amountText, KNOB_TONE, marksOf, moversIn, reachOf, tonesOf, WAVE_TONE, type Marks, type Move, type Mover, plainMover } from "./movers";
import { BigFace, freshMover, MoveList, WaveFace } from "./MoverFaces";
import { Face, KnobChooser } from "./PluginKnobs";
import type { MenuItem } from "./Popups";
import { Finder } from "./Rack";
import { tip } from "./Tip";
import { PluginsContext, useShown } from "./TrackEffects";
import { useSettings } from "./using";

/** After everything that's there. */
const LAST = 1_000_000;
const NAME = 40;

// ---- Dragging ----

/** Where what's being dragged would go: in the rack, in one of its chains, or on `into` another track. */
type Spot = { chain?: number; to: number; into?: number; mark?: { left: number; top: number; width: number; height: number } };
type Carried = { key: number; name: string; x: number; y: number; spot: Spot | null };

function spotAt(x: number, y: number, key: number, id: number): Spot | null {
  const under = document.elementFromPoint(x, y);
  const track = Number(under?.closest<HTMLElement>("[data-rack]")?.dataset.rack ?? 0);
  if (track) return track === id ? null : { into: track, to: LAST };
  // On the name of a chain is the end of that one.
  const way = under?.closest<HTMLElement>("[data-chain]");
  if (way && !way.closest(`[data-item="${key}"]`)) {
    const { left, bottom, width } = way.getBoundingClientRect();
    return { chain: Number(way.dataset.chain), to: LAST, mark: { left, top: bottom - 3, width, height: 3 } };
  }
  // Anywhere else in the rack is the rack itself.
  const list = under?.closest<HTMLElement>("[data-list]") ?? under?.closest(".rackRow")?.querySelector<HTMLElement>("[data-list='0']");
  if (!list || list.closest(`[data-item="${key}"]`)) return null; // nothing goes inside itself
  const across = getComputedStyle(list).flexDirection.startsWith("row");
  const all = [...list.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.item);
  const boxes = all.map((el) => el.getBoundingClientRect());
  const gap = boxes.filter((b) => (across ? b.left + b.width / 2 < x : b.top + b.height / 2 < y)).length;
  const from = all.findIndex((el) => Number(el.dataset.item) === key);
  const chain = Number(list.dataset.list) || undefined;
  if (from >= 0 && (gap === from || gap === from + 1)) return { chain, to: from };
  const whole = list.getBoundingClientRect();
  const at = gap > 0 ? boxes[gap - 1] : boxes[0];
  const side = !at ? (across ? whole.left : whole.top) + 4 : gap > 0 ? (across ? at.right : at.bottom) + 3 : (across ? at.left : at.top) - 5;
  const [low, high] = at ? (across ? [at.top, at.bottom] : [at.left, at.right]) : across ? [whole.top + 4, whole.bottom - 4] : [whole.left + 4, whole.right - 4];
  return { chain, to: from >= 0 && gap > from ? gap - 1 : gap, mark: across ? { left: side, top: low, width: 3, height: high - low } : { left: low, top: side, width: high - low, height: 3 } };
}

/** Lets things be dragged by whatever has what `hold` gives back. A click there does `click` instead. */
function useCarry(id: number, act: (op: Op) => void) {
  const from = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  useEffect(() => {
    document.querySelectorAll("[data-rack].rackInto").forEach((el) => el.classList.remove("rackInto"));
    if (carried?.spot?.into) document.querySelectorAll(`[data-rack="${carried.spot.into}"]`).forEach((el) => el.classList.add("rackInto"));
  }, [carried]);
  useEffect(() => {
    if (!carried) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      from.current = null;
      setCarried(null);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [carried]);
  const hold = (item: Item, click: (e: Pointer) => void) => ({
    onPointerDown: (e: Pointer) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: Pointer) => {
      const f = from.current;
      if (f?.pointer !== e.pointerId || (!carried && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 6)) return;
      setCarried({ key: item.key, name: nameOf(item), x: e.clientX, y: e.clientY, spot: spotAt(e.clientX, e.clientY, item.key, id) });
    },
    onPointerUp: (e: Pointer) => {
      const held = from.current?.pointer === e.pointerId;
      from.current = null;
      if (!carried) return void (held && click(e));
      setCarried(null);
      if (held && carried.spot) act({ do: "moveEffect", id, key: item.key, to: carried.spot.to, ...(carried.spot.chain && { chain: carried.spot.chain }), ...(carried.spot.into && { into: carried.spot.into }) });
    },
    onPointerCancel: () => ((from.current = null), setCarried(null)),
  });
  return { carried, hold };
}

// ---- What's in it ----

type Tools = {
  shown: Shown;
  carried: Carried | null;
  hold: ReturnType<typeof useCarry>["hold"];
  act: (op: Op) => void;
  id: number;
  onMenu: (item: Item, x: number, y: number, chain?: number) => void;
  /** Steps along with the arrow keys. */
  onStep: (item: Item, by: number, chain?: number) => void;
  /** The rack or the chain whose name is being typed. */
  naming: number | null;
  onNaming: (key: number | null) => void;
  /** Shows what can be added at a place. */
  onAdd: (to: Omit<Aim, "synths">, x: number, y: number) => void;
  onKnobMenu: (item: Insert, knob: Knob, x: number, y: number) => void;
  /** Where the engine has a plugin. */
  runOf: (key: number) => number | undefined;
  onChainMenu: (box: Box, chain: Chain, x: number, y: number) => void;
  /** How loud a new chain is. */
  level: number;
  /** What moves each knob, and the colours of all that do. */
  marks: Marks;
  tones: Map<number, string>;
  /** The wave or big knob whose knobs are being chosen, and the plugins that it reaches. */
  mapping: { mover: Mover; reach: Set<number> } | null;
  onMap: (key: number | null) => void;
  onMoveMenu: (mover: Mover, move: Move, x: number, y: number) => void;
  /** What a plugin is called, and its colour. */
  pluginOf: (key: number) => { name: string; tone: string };
};
const toneOfPlugin = (name: string) => `var(--pad${toneFor(name, TONES)})`;

/** Down the left of everything in the rack: its light, and its name to drag it by. A click on that folds it, and then this is all there is. */
function Bar({ item, chain, on, wrong, note, tools }: { item: Item; chain?: number; on: boolean; wrong?: string; note?: string; tools: Tools }) {
  const { act, id } = tools;
  const name = nameOf(item);
  const fold = () => act({ do: "foldEffect", id, key: item.key, folded: !item.folded });
  return (
    <div className="devBar">
      <button className="lamp" role="switch" aria-label={`Use ${name}`} aria-checked={on} {...tip(on ? "Turn it off" : "Turn it on")} onClick={() => act({ do: "effect", id, key: item.key, on: !on })} />
      <button
        className="devName"
        aria-expanded={!item.folded}
        aria-label={`${item.folded ? "Unfold" : "Fold"} ${name}`}
        {...tip(name, wrong || `${note ? `${note}. ` : ""}Click to ${item.folded ? "unfold" : "fold"} it, or drag it to move it. Right-click for more`)}
        {...tools.hold(item, fold)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
          if (e.key === "Enter" || e.key === " ") (e.preventDefault(), e.stopPropagation(), fold());
          if (by) (e.preventDefault(), e.stopPropagation(), tools.onStep(item, by, chain));
        }}
      >
        <b>{name}</b>
        <Icon name="more" />
      </button>
    </div>
  );
}

/** Its last button, with everything else that can be done with it. */
const More = ({ item, chain, tools }: { item: Item; chain?: number; tools: Tools }) => (
  <button aria-haspopup="menu" aria-label={`More for ${nameOf(item)}`} {...tip("More")} onClick={(e) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    tools.onMenu(item, left, bottom + 4, chain);
  }}>
    <Icon name="dots" />
  </button>
);

function Card({ item, chain, tone, tools }: { item: Insert; chain?: number; tone?: string; tools: Tools }) {
  const { act, id, shown, carried } = tools;
  const { key, name, on, folded } = item;
  const wrong = shown.trouble[key];
  const open = () => act({ do: "openEffect", id, key });
  const { mapping } = tools;
  const mover = mapping?.reach.has(key) ? mapping.mover : undefined;
  return (
    <div
      className={["dev", !on && "resting", wrong && "wrong", folded && "shut", carried?.key === key && "lifted"].filter(Boolean).join(" ")}
      style={{ "--mine": tone ?? toneOfPlugin(name) } as CSSProperties}
      role="group" aria-label={name} data-item={key}
      onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), tools.onMenu(item, e.clientX, e.clientY, chain))}
    >
      <Bar item={item} chain={chain} on={on} wrong={wrong} note={on ? "" : "Turned off"} tools={tools} />
      {!folded && (
        <Face
          item={item} run={tools.runOf(key)} busy={shown.busy} wrong={wrong} marks={tools.marks.get(key)} tones={tools.tones}
          mapping={mover && { mover, onMove: (knob, amount) => act(amount === null ? { do: "dropMove", id, key: mover.key, of: key, knob: knob.id } : { do: "move", id, key: mover.key, move: { ...mover.moves.find((m) => m.key === key && m.knob === knob.id), key, knob: knob.id, name: knob.name, amount } }) }}
          onPage={(page) => act({ do: "page", id, key, page })} onOpen={open} onTry={() => act({ do: "tryEffect", id, key })}
          onKnobMenu={(knob, x, y) => tools.onKnobMenu(item, knob, x, y)}
          end={
            <>
              {!wrong && (
                <button aria-label={`Open the window of ${name}`} {...tip("Open its window", "The plugin as its maker drew it")} onClick={open}>
                  <Icon name="window" />
                </button>
              )}
              <More item={item} chain={chain} tools={tools} />
            </>
          }
        />
      )}
    </div>
  );
}

/** Where a new name is typed. */
function Naming({ name, plain, onName, onDone }: { name: string; plain?: string; onName: (name: string) => void; onDone: () => void }) {
  return (
    <input
      autoFocus defaultValue={name} maxLength={NAME} aria-label={`Name of ${name}`}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => {
        const to = e.target.value.trim();
        onDone();
        if (to && to !== name) onName(to === plain ? "" : to);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") e.currentTarget.value = name;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
    />
  );
}

/** A wave or a big knob, which moves the knobs of the others. */
function MoverCard({ item, chain, tools }: { item: Mover; chain?: number; tools: Tools }) {
  const { act, id, naming, onNaming } = tools;
  const { key, folded, off, wave, moves } = item;
  const name = nameOf(item);
  const mapping = tools.mapping?.mover.key === key;
  const set = (set: (Op & { do: "mover" })["set"]) => act({ do: "mover", id, key, set });
  const typing = naming === key && <Naming name={name} plain={plainMover(item)} onName={(name) => act({ do: "nameBox", id, key, name })} onDone={() => onNaming(null)} />;
  const count = moves.length === 0 ? "It doesn’t move anything yet" : `It moves ${moves.length} knob${moves.length === 1 ? "" : "s"}`;
  return (
    <div
      className={["dev mover", off && "resting", folded && "shut", tools.carried?.key === key && "lifted"].filter(Boolean).join(" ")}
      style={{ "--mine": tools.tones.get(key) } as CSSProperties} role="group" aria-label={name} data-item={key}
      onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), tools.onMenu(item, e.clientX, e.clientY, chain))}
    >
      <Bar item={item} chain={chain} on={!off} note={`${off ? "Turned off. " : ""}${count}`} tools={tools} />
      {!folded && (
        <div className="devFace">
          <header>
            {(wave && typing) || <small>{wave ? "Goes up and down" : "One turns several"}</small>}
            <span className="devEnd"><More item={item} chain={chain} tools={tools} /></span>
          </header>
          <div className="devBody">
            {wave ? <WaveFace mover={item} wave={wave} onSet={set} /> : <BigFace mover={item} name={name} naming={typing || null} onName={() => onNaming(key)} onSet={set} />}
            <MoveList
              mover={item} pluginOf={tools.pluginOf} mapping={mapping} onMap={() => tools.onMap(mapping ? null : key)} onMove={(move) => act({ do: "move", id, key, move })}
              onMute={(move) => act({ do: "muteMove", id, key, of: move.key, knob: move.knob, muted: !move.muted })} onMenu={(move, x, y) => tools.onMoveMenu(item, move, x, y)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** A rack in the rack: its chains, and what's in the one that's picked. */
function BoxCard({ box, chain, tools }: { box: Box; chain?: number; tools: Tools }) {
  const { act, id, carried, naming, onNaming, onChainMenu, level } = tools;
  const { key, chains, folded, off } = box;
  const inside = pluginsIn([box]);
  const single = chains.length === 1;
  const count = single ? (inside.length > 0 ? kindsText(inside) : "nothing in it yet") : `${chains.length} chains`;
  const wrong = inside.some((e) => tools.shown.trouble[e.key]);
  const alone = chains.some((c) => c.solo);
  const picked = chainOf(box);
  const toneOf = (i: number) => `var(--pad${(key + i) % TONES})`;
  return (
    <div
      className={["dev besides", folded && "shut", single && "single", off && "resting", wrong && "wrong", carried?.key === key && "lifted"].filter(Boolean).join(" ")}
      style={{ "--mine": "var(--blue)" } as CSSProperties} role="group" aria-label={`${nameOf(box)}, ${count}`} data-item={key}
      onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), tools.onMenu(box, e.clientX, e.clientY, chain))}
    >
      <Bar item={box} chain={chain} on={!off} tools={tools} wrong={wrong ? "Something is wrong with a plugin in it" : ""} note={`${off ? "Turned off. " : ""}${single ? `A rack with ${count}` : `${count} side by side`}`} />
      {!folded && (
        <>
          <div className="devFace ways">
            <header>
              {naming === key ? <Naming name={nameOf(box)} plain={plainName(box)} onName={(name) => act({ do: "nameBox", id, key, name })} onDone={() => onNaming(null)} /> : <small>{plainName(box)}</small>}
              <span className="devEnd">
                <button aria-label={`Add a chain to ${nameOf(box)}`} {...tip("Add a chain", "It gets the same sound as the one that’s there, and they’re added together")} onClick={() => act({ do: "addChain", id, key, chain: freshChain(nextChain(chains), level) })}>
                  <Icon name="plus" />
                </button>
                <More item={box} chain={chain} tools={tools} />
              </span>
            </header>
            <div className="wayRows">
              {chains.map((c, i) => {
                const set = (set: (Op & { do: "chain" })["set"], only = false) => act({ do: "chain", id, key: c.key, set, ...(only && { only }) });
                const of = single ? nameOf(box) : c.name;
                return (
                  <div
                    key={c.key} data-chain={c.key} role="group" aria-label={c.name} style={{ "--mine": toneOf(i) } as CSSProperties}
                    className={["way", c === picked && !single && "on", (c.muted || (alone && !c.solo)) && "silent"].filter(Boolean).join(" ")}
                    onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), onChainMenu(box, c, e.clientX, e.clientY))}
                  >
                    {naming === c.key ? (
                      <Naming name={c.name} onName={(name) => set({ name })} onDone={() => onNaming(null)} />
                    ) : (
                      !single && (
                        <button className="wayName" aria-pressed={c === picked} title={`${c.name}. Click to see what’s in it, or double-click to change its name`} onClick={() => act({ do: "chainShown", id, key: c.key })} onDoubleClick={() => onNaming(c.key)}>
                          {c.name}
                        </button>
                      )
                    )}
                    <MuteSolo of={of} muted={c.muted} solo={c.solo} onMute={() => set({ muted: !c.muted })} {...(!single && { onSolo: (only: boolean) => set({ solo: !c.solo }, only && !c.solo) })} />
                    <Fader flat label={`Volume of ${of}`} value={c.volume} plain={single ? 1 : level} onChange={(volume) => set({ volume })} />
                  </div>
                );
              })}
            </div>
          </div>
          <div className="wayList" data-list={picked.key}>
            {picked.effects.length === 0 && <span className="muted">The plain sound</span>}
            <Items items={picked.effects} chain={picked.key} tone={single ? undefined : toneOf(chains.indexOf(picked))} of={single ? nameOf(box) : picked.name} tools={tools} />
          </div>
        </>
      )}
    </div>
  );
}

/** What's in the rack or in a chain, one after another, with a place after each to add more. */
function Items({ items, chain, tone, of, tools }: { items: Item[]; chain?: number; tone?: string; of: string; tools: Tools }) {
  const add = (after?: Item) => (
    <button className="addHere" aria-haspopup="menu" aria-label={after ? `Add after ${nameOf(after)}` : `Add to ${of}`} {...tip("Add", "A synth, an effect, a modulator or another rack, right here")} onClick={(e) => {
      const { left, bottom } = e.currentTarget.getBoundingClientRect();
      tools.onAdd({ chain, after: after?.key }, left, bottom + 4);
    }}>
      <Icon name="plus" />
    </button>
  );
  if (items.length === 0) return add();
  return items.map((e) => (
    <Fragment key={e.key}>
      {isBox(e) ? <BoxCard box={e} chain={chain} tools={tools} /> : isMover(e) ? <MoverCard item={e} chain={chain} tools={tools} /> : <Card item={e} chain={chain} tone={tone} tools={tools} />}
      {add(e)}
    </Fragment>
  ));
}

/** Where the next plugin goes: after one that's there, or at the end of a chain or of the rack. */
export type Aim = { synths: boolean; chain?: number; after?: number };
export type Aiming = [Aim, (aim: Aim) => void];
/** Shows the list of plugins to add, or hides it if that's what it was showing. */
function finds({ board, act }: Pick<PanelProps, "board" | "act">, [aim, setAim]: Aiming) {
  return (to: Aim) => {
    const same = board.finding && aim.synths === to.synths && aim.chain === to.chain && aim.after === to.after;
    setAim(to);
    act({ do: "finding", on: !same });
  };
}

const newMovers = (add: (kind: "wave" | "knob") => void, names = ["A wave", "A big knob"]): MenuItem[] => [{ name: names[0], dot: WAVE_TONE, act: () => add("wave") }, { name: names[1], dot: KNOB_TONE, act: () => add("knob") }];

/** What's in the panel's top row. */
export function RackTop({ board, act, onMenu, aiming }: PanelProps & { aiming: Aiming }) {
  const settings = useSettings();
  const { stChainLevel } = settings;
  const find = finds({ board, act }, aiming);
  const [aim] = aiming;
  const open = (synths: boolean) => board.finding && aim.synths === synths && aim.chain === undefined && aim.after === undefined;
  // What doesn't fit goes, as the places to add more in the rack have it all too.
  return (
    <>
      <div className="rackTop">
      <button className="box" aria-expanded={open(true)} {...tip("Add a synth", "One of your own, at the start of the rack. Play it with the keyboard button at the top of the studio")} onClick={() => find({ synths: true })}>+ Synth</button>
      <button className="box" aria-expanded={open(false)} {...tip("Add an effect", "One of your own plugins, at the end of the rack")} onClick={() => find({ synths: false })}>+ Effect</button>
      <button className="box modul" aria-haspopup="menu" {...tip("Add a modulator", "It moves the plugins’ knobs for you: a wave that goes up and down, or one big knob that turns several")} onClick={(e) => {
        const { left, bottom } = e.currentTarget.getBoundingClientRect();
        onMenu({ x: left, y: bottom + 4, items: newMovers((kind) => act({ do: "addMover", id: board.shown, mover: freshMover(kind, settings) })) });
      }}>+ Modulator</button>
      <button className="box" {...tip("Side by side", "Two chains that each get the same sound, and are added together again")} onClick={() => act({ do: "addBox", id: board.shown, box: freshBox(stChainLevel, "Chain 1", "Chain 2") })}>+ Side by side</button>
      </div>
      <SavedRacks board={board} act={act} />
    </>
  );
}

/** The panel. */
export function Inserts({ board, act, onMenu, aiming }: PanelProps & { aiming: Aiming }) {
  const known = useContext(PluginsContext);
  const settings = useSettings();
  const shownOf = useShown();
  const row = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState<number | null>(null);
  const [aim, setAim] = aiming;
  const { synths } = aim;
  /** The plugin whose knobs are being chosen. */
  const [choosing, setChoosing] = useState<number | null>(null);
  /** The wave or big knob whose knobs are. */
  const [mapped, setMapped] = useState<number | null>(null);
  const { finding, shown: id } = board;
  const at = board.tracks.findIndex((t) => t.id === id);
  const { carried, hold } = useCarry(id, act);
  useEffect(() => {
    if (!finding) setAim({ synths: false });
    else setChoosing(null);
  }, [finding, id]);
  useEffect(() => (setChoosing(null), setMapped(null)), [id]);
  useEffect(() => {
    if (mapped === null) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setMapped(null);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mapped]);
  // What's just been added comes into view, as the end of a long rack is often out of it.
  const had = useRef<{ id: number; keys: Set<number> } | null>(null);
  useEffect(() => {
    const before = had.current;
    const keys = new Set(everyItem(itemsOf(board.tracks[at])).map((e) => e.key));
    had.current = { id, keys };
    const added = before?.id === id ? [...keys].filter((key) => !before.keys.has(key)) : [];
    if (added.length > 0) row.current?.querySelector(`[data-item="${added[0]}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [board.tracks, id]);
  // With nowhere to go up or down, the wheel goes along it.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const on = e.target as Element;
      const body = on.closest(".devBody");
      if ((settings.wheelTurns && on.closest("[role=slider]")) || (body && body.scrollHeight > body.clientHeight + 1)) return; // it's for those
      if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.deltaX !== 0 || el.scrollHeight > el.clientHeight + 1 || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [at < 0, settings.wheelTurns]);
  if (at < 0) return <div className="rackBody" />;

  const track = board.tracks[at];
  const name = board.names[at];
  const items = itemsOf(track);
  const shown = shownOf(track);
  const chain = findChain(items, aim.chain);
  const find = finds({ board, act }, aiming);
  const listOf = (key?: number): Item[] => findChain(items, key)?.effects ?? items;
  const boxes = everyItem(items).filter(isBox);
  const chains = boxes.flatMap((box) => box.chains.map((c) => ({ box, c })));
  const placeName = (box: Box, c: Chain) => (box.chains.length === 1 ? nameOf(box) : boxes.length > 1 ? `${nameOf(box)}: ${c.name}` : c.name);
  const choose = (key: number) => {
    if (finding) act({ do: "finding", on: false });
    setChoosing(key);
  };
  const tones = tonesOf(items);
  const marks = marksOf(items);
  const mapping = moversIn(items).find((m) => m.key === mapped && !m.folded);
  const pluginOf = (key: number) => {
    const name = pluginsIn(items).find((e) => e.key === key)?.name ?? "";
    return { name: name.replace(/^kHs /, ""), tone: toneOfPlugin(name) };
  };
  const moveMenu = (mover: Mover, move: Move, x: number, y: number) => {
    const which = { id, key: mover.key, of: move.key, knob: move.knob };
    onMenu({
      x, y,
      items: [
        { name: `${pluginOf(move.key).name} ${tidyName(move.name)}`, heading: true },
        { name: move.muted ? "Move it again" : "Leave it alone", act: () => act({ do: "muteMove", ...which, muted: !move.muted }) },
        { name: "Turn it round", act: () => act({ do: "move", id, key: mover.key, move: { ...move, amount: -move.amount } }) },
        "line",
        { name: "Take it off the list", danger: true, act: () => act({ do: "dropMove", ...which }) },
      ],
    });
  };
  const knobMenu = (item: Insert, knob: Knob, x: number, y: number) => {
    const { key, knobs = [] } = item;
    const mine = knobs.includes(knob.id);
    const run = runOf(board.tracks, key);
    const by = marks.get(key)?.get(knob.id) ?? [];
    const move: Move = { key, knob: knob.id, name: knob.name, amount: settings.stMoveBy };
    const others = moversIn(items).filter((m) => !by.some((b) => b.mover === m) && reachOf(items, m.key).has(key));
    /** A new one goes right after the plugin. */
    const place = placeOf({ chain: chainsIn(items).find((c) => c.effects.includes(item))?.key, after: key });
    onMenu({
      x, y,
      items: [
        { name: by.length > 0 ? `${tidyName(knob.name)} is moved by` : tidyName(knob.name), heading: true },
        ...by.map(({ mover, move }): MenuItem => ({ name: nameOf(mover), dot: tones.get(mover.key), note: { text: amountText(mover, move.amount), muted: !!move.muted }, act: () => act({ do: "muteMove", id, key: mover.key, of: key, knob: knob.id, muted: !move.muted }) })),
        ...(by.length > 0 ? [{ name: "Stop moving it", act: () => by.forEach(({ mover }) => act({ do: "dropMove", id, key: mover.key, of: key, knob: knob.id })) }, "line" as const] : []),
        { name: "Move it with…", heading: true },
        ...others.map((m): MenuItem => ({ name: nameOf(m), dot: tones.get(m.key), act: () => act({ do: "move", id, key: m.key, move }) })),
        ...newMovers((kind) => act({ do: "addMover", ...place, mover: freshMover(kind, settings, [move]) }), ["A new wave", "A new big knob"]),
        "line",
        { name: "Put it back", off: knob.plain === null || run === undefined, act: () => void engine.turnKnob(run!, key, knob.id, knob.plain!) },
        { name: mine ? `Take it off “${MINE}”` : `Add it to “${MINE}”`, act: () => act({ do: "knobs", id, key, knobs: mine ? knobs.filter((k) => k !== knob.id) : [...knobs, knob.id] }) },
        { name: "Choose its knobs…", act: () => choose(key) },
      ],
    });
  };
  const moreOf = (item: Item, x: number, y: number, from?: number) => {
    const { key } = item;
    const own = isBox(item) ? chainsIn([item]) : [];
    const others = chains.filter(({ c }) => c.key !== from && !own.includes(c));
    const to: MenuItem[] = [
      ...(from === undefined && others.length === 0 ? [] : [
        { name: "In this rack", heading: true },
        ...(from !== undefined ? [{ name: "On the track itself", act: () => act({ do: "moveEffect", id, key, to: LAST }) }] : []),
        ...others.map(({ box, c }) => ({ name: placeName(box, c), act: () => act({ do: "moveEffect", id, key, to: LAST, chain: c.key }) })),
      ]),
      // What moves knobs can't reach any on another track.
      ...(isMover(item) ? [] : [{ name: "Another track", heading: true }]),
      ...board.tracks.flatMap((t, i) => (t.id === id || isMover(item) ? [] : [{ name: `${"\u2003".repeat(deepOf(t))}${board.names[i]}`, act: () => act({ do: "moveEffect", id, key, to: LAST, into: t.id! }) }])),
    ];
    const plugin = isPlugin(item);
    const mover = isMover(item);
    const all: MenuItem[] = [
      ...(plugin ? [{ name: "Open its window", off: !!shown.trouble[key], act: () => act({ do: "openEffect", id, key }) }, { name: item.on ? "Turn it off" : "Turn it on", act: () => act({ do: "effect", id, key, on: !item.on }) }, { name: "Choose its knobs…", off: !!shown.trouble[key], act: () => choose(key) }] : []),
      ...(mover ? [{ name: item.moves.length > 0 ? "Map more knobs" : "Map its knobs", act: () => (act({ do: "foldEffect", id, key, folded: false }), setMapped(key)) }] : []),
      ...(plugin ? [] : [{ name: "Rename", act: () => (act({ do: "foldEffect", id, key, folded: false }), setNaming(key)) }, { name: item.off ? "Turn it on" : "Turn it off", act: () => act({ do: "effect", id, key, on: !!item.off }) }]),
      { name: item.folded ? "Unfold" : "Fold", act: () => act({ do: "foldEffect", id, key, folded: !item.folded }) },
      { name: "Fold everything", act: () => act({ do: "foldEffect", id, folded: true }) },
      { name: "Unfold everything", act: () => act({ do: "foldEffect", id, folded: false }) },
      "line",
      ...(mover ? [] : [{ name: "Put it in a rack of its own", act: () => act({ do: "addBox", id, around: key, box: freshBox(1, "Chain 1") }) },
      { name: "Put it side by side with the plain sound", act: () => act({ do: "addBox", id, around: key, box: freshBox(settings.stChainLevel, "The plain sound", nameOf(item)) }) },
      { name: `Save it as “${nameOf(item)}”`, act: () => act({ do: "saveRack", id, key, name: nameOf(item), old: null }) }]),
      { name: "Move to…", off: to.length < 2, act: () => onMenu({ x, y, items: to }) },
      "line",
      ...(isBox(item) && item.chains.length > 1 ? [{ name: `Remove just “${chainOf(item).name}”`, danger: true, act: () => act({ do: "dropEffect", id, key: chainOf(item).key }) }] : []),
      { name: "Remove", danger: true, act: () => act({ do: "dropEffect", id, key }) },
    ];
    onMenu({ x, y, items: all });
  };
  const chainMenu = (box: Box, c: Chain, x: number, y: number) =>
    onMenu({
      x, y,
      items: [
        { name: "Rename", act: () => setNaming(c.key) },
        { name: "Hear only this chain", act: () => act({ do: "chain", id, key: c.key, set: { solo: true }, only: true }) },
        { name: "Back to its usual volume", act: () => act({ do: "chain", id, key: c.key, set: { volume: settings.stChainLevel } }) },
        "line",
        { name: box.chains.length === 1 ? "Remove, and the box with it" : "Remove this chain", danger: true, act: () => act({ do: "dropEffect", id, key: c.key }) },
      ],
    });
  const step = (item: Item, by: number, from?: number) => {
    const list = listOf(from);
    act({ do: "moveEffect", id, key: item.key, to: Math.max(0, Math.min(list.length - 1, list.findIndex((e) => e.key === item.key) + by)), ...(from !== undefined && { chain: from }) });
  };
  /** What's put in at a place, once it's known what. */
  const placeOf = (to: Omit<Aim, "synths">) => {
    const at = to.after === undefined ? -1 : listOf(to.chain).findIndex((e) => e.key === to.after);
    return { id, ...(to.chain !== undefined && { chain: to.chain }), ...(at >= 0 && { at: at + 1 }) };
  };
  const adding = (to: Omit<Aim, "synths">, x: number, y: number) =>
    onMenu({
      x, y,
      items: [
        { name: "A synth…", act: () => find({ ...to, synths: true }) },
        { name: "An effect…", act: () => find({ ...to, synths: false }) },
        ...newMovers((kind) => act({ do: "addMover", ...placeOf(to), mover: freshMover(kind, settings) })),
        { name: "A rack", act: () => act({ do: "addBox", ...placeOf(to), box: freshBox(1, "Chain 1") }) },
        { name: "Chains side by side", act: () => act({ do: "addBox", ...placeOf(to), box: freshBox(settings.stChainLevel, "Chain 1", "Chain 2") }) },
      ],
    });
  const chosen = choosing === null ? undefined : findItem(items, choosing);
  const tools: Tools = { shown, carried, hold, act, id, onMenu: moreOf, onStep: step, naming, onNaming: setNaming, onAdd: adding, onChainMenu: chainMenu, onKnobMenu: knobMenu, runOf: (key) => runOf(board.tracks, key), level: settings.stChainLevel, marks, tones, mapping: mapping ? { mover: mapping, reach: reachOf(items, mapping.key) } : null, onMap: setMapped, onMoveMenu: moveMenu, pluginOf };
  const over = carried?.spot?.into !== undefined ? board.names[board.tracks.findIndex((t) => t.id === carried.spot!.into)] : "";
  return (
    <div className="rackBody">
      <div className="rackIn">
        <div className="rackRow" ref={row}>
          <div className="rackList" data-list="0" role="group" aria-label={`The rack of ${name}`} aria-busy={shown.busy}>
            {items.length > 0 ? (
              <Items items={items} of={name} tools={tools} />
            ) : (
              <div className="rackAdd">
                <button className="box" onClick={() => find({ synths: true })}>
                  <Icon name="plus" />
                  Add a synth
                </button>
                <button className="box" onClick={() => find({ synths: false })}>
                  <Icon name="plus" />
                  Add an effect
                </button>
              </div>
            )}
          </div>
          {items.length === 0 && <p className="muted">Everything on {name} goes through the effects you add here, and nothing else does. A synth plays along with it.</p>}
        </div>
        {settings.stRackMeter && <Meter n={at} on />}
      </div>
      {finding && known && (
        <div className="fx rackFind">
          <header>
            <b>{chain ? `Add to ${chains.filter(({ c }) => c === chain).map(({ box, c }) => placeName(box, c))}` : `Add to ${name}`}</b>
            <button aria-label="Close the list" {...tip("Close the list")} onClick={() => act({ do: "finding", on: false })}>
              <Icon name="close" />
            </button>
          </header>
          <div className="findKind" role="group" aria-label="What to add">
            {[false, true].map((synth) => (
              <button key={String(synth)} className="box" aria-pressed={synths === synth} onClick={() => setAim({ ...aim, synths: synth })}>
                {synth ? "Synths" : "Effects"}
              </button>
            ))}
          </div>
          <Finder
            key={String(synths)} synths={synths}
            effects={known.effects} order={known.order} onOrder={known.onOrder} typing
            onAdd={({ name, vendor, path, id: inside }) => {
              const { at, ...to } = placeOf(aim);
              const effect = { key: freshKey(), name, vendor, path, id: inside, on: true, ...(settings.stRackFold && { folded: true }) };
              act(synths ? { do: "addSynth", ...to, effect: { ...effect, synth: true }, beside: freshBox(settings.stChainLevel, "", "") } : { do: "addEffect", ...to, ...(at !== undefined && { at }), effect });
            }}
          />
        </div>
      )}
      {chosen && isPlugin(chosen) && (
        <div className="fx rackFind">
          <header>
            <b>Knobs on {chosen.name}</b>
            <button aria-label="Close the list" {...tip("Close the list")} onClick={() => setChoosing(null)}>
              <Icon name="close" />
            </button>
          </header>
          <KnobChooser key={chosen.key} item={chosen} run={runOf(board.tracks, chosen.key)} busy={shown.busy} onChange={(knobs) => act({ do: "knobs", id, key: chosen.key, knobs })} />
        </div>
      )}
      {carried && (
        <>
          {carried.spot?.mark && <div className="rackMark" style={carried.spot.mark} />}
          <div className="rackHeld" style={{ left: carried.x + 12, top: carried.y + 10 }}>
            {over ? `${carried.name} to ${over}` : carried.name}
          </div>
        </>
      )}
    </div>
  );
}
// ---- The ones that are saved ----

/** What's under "Saved racks…". */
export function SavedRacks({ board, act }: { board: Board; act: (op: Op) => void }) {
  const [under, setUnder] = useState<Element | null>(null);
  return (
    <>
      <button className="box savedRacks" aria-haspopup="dialog" aria-expanded={!!under} {...tip("Saved racks", "Keep this rack to use on other tracks, or add one that you kept")} onClick={(e) => setUnder(under ? null : e.currentTarget)}>
        Saved racks…
      </button>
      {under && <RackBox board={board} act={act} under={under} onClose={() => setUnder(null)} />}
    </>
  );
}

function RackBox({ board, act, under, onClose }: { board: Board; act: (op: Op) => void; under: Element; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const [all, setAll] = useState<Sample[] | null>(null);
  const [name, setName] = useState("");
  const [wrong, setWrong] = useState("");
  const closing = useRef(onClose);
  closing.current = onClose;
  const fail = (e: unknown) => setWrong(String(e));
  useEffect(() => {
    const load = () => engine.racks().then(setAll, fail);
    void load();
    const stop = listen("racks", load);
    return () => void stop.then((off) => off());
  }, []);
  useLayoutEffect(() => {
    const [from, { width, height }] = [under.getBoundingClientRect(), box.current!.getBoundingClientRect()];
    const above = from.top - height - 6;
    setPlace({
      left: Math.max(6, Math.min(from.right - width, window.innerWidth - width - 6)),
      top: Math.max(6, Math.min(above >= 6 ? above : from.bottom + 6, window.innerHeight - height - 6)),
    });
  }, [under, all, wrong]);
  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !under.contains(e.target as Node) && closing.current();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), closing.current());
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [under]);
  const at = board.tracks.findIndex((t) => t.id === board.shown);
  const empty = itemsOf(board.tracks[at]).length === 0;
  const old = all?.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <div role="dialog" ref={box} className="effectBox rackBox" style={place} aria-label="Saved racks">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (empty || !name.trim()) return;
          act({ do: "saveRack", id: board.shown, name: name.trim(), old: old?.path ?? null });
          setName("");
        }}
      >
        <label htmlFor="rackName">{empty ? `There’s nothing in ${board.names[at]}’s rack to save yet.` : `Save ${board.names[at]}’s rack as`}</label>
        <div>
          <input id="rackName" className="box" autoFocus={!empty} disabled={empty} maxLength={NAME} value={name} placeholder="Such as Dirty drums" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()} />
          <button className="box" disabled={empty || !name.trim()}>{old ? "Replace" : "Save"}</button>
        </div>
      </form>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      {all && all.length > 0 ? (
        <ul>
          {all.map((r) => (
            <li key={r.path}>
              <button className="rackName" {...tip(`Add ${r.name}`, empty ? `To ${board.names[at]}` : `As a rack at the end of ${board.names[at]}’s`)} onClick={() => (act({ do: "useRack", id: board.shown, path: r.path }), onClose())}>
                <Icon name="plus" />
                <span>{r.name}</span>
              </button>
              <button aria-label={`Delete ${r.name}`} {...tip("Delete", "It goes in the Recycle Bin. Tracks that have it keep it")} onClick={() => engine.deleteRack(r.path).catch(fail)}>
                <Icon name="bin" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        all && <p className="muted">None saved yet.</p>
      )}
      <button className="box" onClick={() => void engine.openMyRacks().catch(fail)}>
        Open the folder
      </button>
    </div>
  );
}
