// What's on a wave and on a big knob in the rack: what it is, and the list of knobs that it moves.

import { useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import type { Op } from "./desk";
import { Icon } from "./icons";
import { freshKey } from "./inserts";
import { arc, KnobTurn } from "./KnobTurn";
import { tidyName } from "./knobs";
import { useClock } from "./meters";
import { amountOf, amountText, BEATS, levelAt, nearest, SECONDS, SHAPES, type Move, type Mover, type Shape, type Wave } from "./movers";
import type { Settings } from "./settings";
import { tip } from "./Tip";
import { notch, useTurn } from "./turning";
import { useSettings } from "./using";

export const freshMover = (kind: "wave" | "knob", { stWaveEvery }: Pick<Settings, "stWaveEvery">, moves: Move[] = []): Mover => ({ key: freshKey(), moves, ...(kind === "wave" ? { wave: { shape: "smooth", every: stWaveEvery } } : { at: 0 }) });

type Set = (set: (Op & { do: "mover" })["set"]) => void;

// ---- The wave ----

const [LEFT, WIDE] = [6, 208];
const high = (level: number) => 42 - level * 28;
/** Two rounds of it, with a dot where it is now. */
function Picture({ wave, on }: { wave: Wave; on: boolean }) {
  const { stMoveShow } = useSettings();
  const mark = useRef<SVGGElement>(null);
  const line = useMemo(() => {
    const one = (i: number) => levelAt({ wave: { ...wave, every: 1, free: false } }, i, 0);
    // What jumps does so at the end of a round, or for one that's on and off, in its middle too.
    const points = Array.from({ length: 129 }, (_, i) => i / 64).flatMap((at) => [at - 1e-6, at].filter((n) => n >= 0 && n < 2).map((n) => `${(LEFT + (n / 2) * WIDE).toFixed(1)} ${high(one(n)).toFixed(1)}`));
    return `M${points.join("L")}`;
  }, [wave.shape, wave.up]);
  useClock((beats, seconds) => {
    const rounds = (wave.free ? seconds : beats) / wave.every / 2;
    const x = LEFT + (rounds - Math.floor(rounds)) * WIDE;
    mark.current?.setAttribute("transform", `translate(${x.toFixed(1)} 0)`);
    mark.current?.lastElementChild?.setAttribute("cy", high(levelAt({ wave }, beats, seconds)).toFixed(1));
  }, on && stMoveShow);
  return (
    <svg className="wavePic" viewBox="0 0 220 84" aria-hidden="true">
      <path className="grid" d="M0 42H220M58 0V84M110 0V84M162 0V84" />
      <path className="line" d={line} />
      {stMoveShow && <g ref={mark}><path d="M0 4V80" /><circle r="4.5" /></g>}
    </svg>
  );
}

function Pick({ name, hint, value, all, onPick }: { name: string; hint: string; value: string; all: readonly (readonly [string, string])[]; onPick: (value: string) => void }) {
  return (
    <label {...tip(name, hint)}>
      {name}
      <select className="box" value={value} onChange={(e) => onPick(e.target.value)}>
        {all.map(([to, word]) => <option key={to} value={to}>{word}</option>)}
      </select>
    </label>
  );
}
const words = (all: typeof BEATS) => all.map(([n, word]) => [String(n), word] as const);

export function WaveFace({ mover, wave, onSet }: { mover: Mover; wave: Wave; onSet: Set }) {
  const { shape, every, free = false, up = false } = wave;
  const set = (part: Partial<Wave>) => {
    const to = { ...wave, ...part };
    onSet({ wave: { shape: to.shape, every: nearest(to.free ? SECONDS : BEATS, to.every), ...(to.free && { free: true }), ...(to.up && { up: true }) } });
  };
  return (
    <div className="knobPart waveFace">
      <Picture wave={wave} on={!mover.off} />
      <div className="wavePicks">
        <Pick name="Shape" hint="Smooth is like a siren. On and off jumps between the two" value={shape} all={SHAPES} onPick={(to) => set({ shape: to as Shape })} />
        <Pick name="Speed" hint={free ? "How often it goes round" : "How long it takes to go round, in the song’s own time"} value={String(every)} all={words(free ? SECONDS : BEATS)} onPick={(to) => set({ every: Number(to) })} />
        {/* A beat and half a second are about the same, so it carries on much as it was. */}
        <Pick name="Timing" hint="With the song it follows its tempo, and starts where the song does. Free goes by the clock" value={free ? "free" : "song"} all={[["song", "With song"], ["free", "Free"]]} onPick={(to) => (to === "free") !== free && set({ free: to === "free", every: to === "free" ? every / 2 : every * 2 })} />
        <Pick name="Goes" hint="Both ways from where you have the knob, or just one way from it" value={up ? "up" : "both"} all={[["both", "Both ways"], ["up", "One way"]]} onPick={(to) => set({ up: to === "up" })} />
      </div>
    </div>
  );
}

// ---- The big knob ----

/** `naming` is there in place of its name while that's being typed. */
export function BigFace({ mover, name, naming, onName, onSet }: { mover: Mover; name: string; naming: ReactNode; onName: () => void; onSet: Set }) {
  const { wheelSize } = useSettings();
  const at = mover.at ?? 0;
  const set = (to: number) => onSet({ at: Number(Math.max(0, Math.min(1, to)).toFixed(4)) });
  const nudge = (way: number, by: number) => set(at + way * by);
  const box = useTurn<HTMLDivElement>((way, slow) => nudge(way, notch(Infinity, slow) * wheelSize));
  return (
    <div className="knobPart bigFace">
      <div ref={box} className="pk giant">
        {naming ?? <button className="bigName" {...tip(name, "Click to give it another name")} onClick={onName}>{name}</button>}
        <KnobTurn label={name} text={`${Math.round(at * 100)}`} hint=". It turns everything in its list. Double-click to put it back" at={at} onSet={set} onNudge={nudge} onBack={() => set(0)}>
          <path d={arc(0, 1)} stroke="var(--edge)" />
          {at > 0.004 && <path d={arc(0, at)} stroke="var(--mine)" />}
        </KnobTurn>
        <output>{Math.round(at * 100)}</output>
      </div>
    </div>
  );
}

// ---- What they move ----

/** How far it goes, as a bar from the middle that can be dragged. */
function Amount({ label, text, amount, onSet }: { label: string; text: string; amount: number; onSet: (amount: number) => void }) {
  const { stMoveBy, wheelSize } = useSettings();
  const drag = useRef<{ x: number; at: number } | null>(null);
  const nudge = (way: number, by: number) => onSet(amountOf(amount + way * by));
  const box = useTurn<HTMLDivElement>((way, slow) => nudge(way, slow ? 0.01 : 0.05 * wheelSize));
  return (
    <div
      ref={box} className="amount" role="slider" tabIndex={0} aria-label={label} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={amount} aria-valuetext={text}
      {...tip("How far it goes", "Drag it to the left to go the other way")}
      style={{ "--from": `${50 + Math.min(0, amount) * 50}%`, "--wide": `${Math.abs(amount) * 50}%` } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, at: amount };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) onSet(amountOf(d.at + ((e.clientX - d.x) / e.currentTarget.getBoundingClientRect().width) * 2));
      }}
      onLostPointerCapture={() => void (drag.current = null)}
      onDoubleClick={() => onSet(stMoveBy)}
      onKeyDown={(e) => {
        const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (!way) return;
        e.preventDefault();
        e.stopPropagation();
        nudge(way, 0.01);
      }}
    />
  );
}

type ListProps = {
  mover: Mover;
  /** What a plugin is called, and its colour. */
  pluginOf: (key: number) => { name: string; tone: string };
  mapping: boolean;
  onMap: () => void;
  onMove: (move: Move) => void;
  onMute: (move: Move) => void;
  onMenu: (move: Move, x: number, y: number) => void;
};
export function MoveList({ mover, pluginOf, mapping, onMap, onMove, onMute, onMenu }: ListProps) {
  return (
    <div className="knobPart moveList">
      <h4>What it moves</h4>
      <ul>
        {mover.moves.map((move) => {
          const { name: plugin, tone } = pluginOf(move.key);
          const name = `${plugin} ${tidyName(move.name)}`;
          const text = amountText(mover, move.amount);
          return (
            <li key={`${move.key} ${move.knob}`} className={move.muted ? "rests" : undefined} style={{ "--of": tone } as CSSProperties} onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), onMenu(move, e.clientX, e.clientY))}>
              <span title={`${name}. Right-click to take it off`}>{name}</span>
              <b>{text}</b>
              <button aria-label={`Leave ${name} alone`} aria-pressed={!!move.muted} {...tip(move.muted ? "Move it again" : "Leave it alone", move.muted ? undefined : "It stays in the list, but isn’t moved")} onClick={() => onMute(move)}>
                <Icon name="muted" />
              </button>
              <Amount label={`How far ${name} goes`} text={text} amount={move.amount} onSet={(amount) => amount !== move.amount && onMove({ ...move, amount })} />
            </li>
          );
        })}
      </ul>
      {mapping ? <p className="muted">Drag on any knob that’s lit up to say how far it goes. Double-click it to take it off.</p> : mover.moves.length === 0 && <p className="muted">Nothing yet. Press Map, then drag on a knob.</p>}
      <button className="map" aria-pressed={mapping} {...tip(mapping ? "Done" : "Map", mapping ? "Escape does this too" : "Choose the knobs that it moves, by dragging on them")} onClick={onMap}>{mapping ? "Done" : "Map"}</button>
    </div>
  );
}
