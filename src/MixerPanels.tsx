// The studio's mixer, transport and master, which look the same in the studio as in windows of their own.
// What they show comes from a `Board`, and all they do goes out as an `Op` (desk.ts), so they don't know which it is.

import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Choice, ControlsContext, Dial, paceOf, percent } from "./Controls";
import {
  barText, BUSES, deskOf, EFFECTS, effectOf, faderLevel, faderPlace, LATEST_REVERB, levelFrom, LONGEST_REVERB, loud, panned, silentOf, stripsOf, TIMES, timeText, upMeter,
  type Board, type Bus, type BusEffect, type Op, type PanelArea, type StripPart, type Strips,
} from "./desk";
import { engine } from "./engine";
import { BARS, FASTEST, SLOWEST, type Track } from "./groove";
import { Inserts, RackTop, type Aim } from "./RackPanel";
import { insertsOf } from "./inserts";
import { hear } from "./meters";
import { deepOf, isGroup, rowsOf } from "./nest";
import { Icon } from "./icons";
import type { MenuAt } from "./Popups";
import { tip } from "./Tip";
import { useTurn } from "./turning";
import { useSettings } from "./using";

export type Act = (op: Op) => void;
/** The colours of A and B, wherever something goes to them. */
const BUS_TONES = ["var(--pad7)", "var(--pad8)"];
export type PanelProps = { board: Board; act: Act; onMenu: (menu: MenuAt) => void };

// ---- The meters ----

/** How long a mark stays at the loudest it has been, in twenty-fifths of a second. */
const HANG = 35;

/** `n` counts the tracks, or with `end`, A, B and the master. `on` is for those outside the mixer, which have a setting of their own. */
export function Meter({ n, end = false, on }: { n: number; end?: boolean; on?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const { stMeters, stPeaks } = useSettings();
  const shows = on ?? stMeters;
  useEffect(() => {
    if (!shows) return;
    const tops = [{ at: 0, hang: 0 }, { at: 0, hang: 0 }];
    const drawn = ["", ""];
    return hear(({ tracks, ends }) =>
      tops.forEach((top, side) => {
        const at = upMeter((end ? ends : tracks)[n]?.[side] ?? 0);
        if (at >= top.at) Object.assign(top, { at, hang: HANG });
        else if (top.hang-- <= 0) top.at = Math.max(at, top.at - 0.02);
        const now = `${at.toFixed(3)} ${top.at.toFixed(3)}`;
        if (now === drawn[side]) return;
        drawn[side] = now;
        const { style } = box.current!.children[side] as HTMLElement;
        style.setProperty("--now", at.toFixed(3));
        style.setProperty("--top-mark", top.at.toFixed(3));
      }),
    );
  }, [n, end, shows]);
  if (!shows) return null;
  return (
    <div className={stPeaks ? "levels marks" : "levels"} ref={box} aria-hidden="true">
      <span />
      <span />
    </div>
  );
}

// ---- A strip ----

/** A `flat` one goes from left to right. `plain` is what a double-click puts it at. */
export function Fader({ label, value, plain = 1, flat, onChange }: { label: string; value: number; plain?: number; flat?: boolean; onChange: (to: number) => void }) {
  const settings = useSettings();
  const most = Math.max(settings.stMost, value);
  const place = faderPlace(value, most);
  const drag = useRef<{ at: number; place: number } | null>(null);
  const placeAt = (e: { clientX: number; clientY: number }) => (flat ? e.clientX : -e.clientY);
  const set = (to: number) => {
    const level = faderLevel(to, most);
    if (level !== value) onChange(level);
  };
  const box = useTurn<HTMLDivElement>((way, slow) => set(place + way * (slow ? 0.004 : 0.02) * settings.wheelSize));
  return (
    <div
      ref={box}
      className={flat ? "fader flat" : "fader"}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={flat ? "horizontal" : "vertical"}
      aria-valuemin={0}
      aria-valuemax={most}
      aria-valuenow={value}
      aria-valuetext={`${loud(value)} dB`}
      {...tip(label, settings.doubleBack ? "Drag it, or use the mouse wheel. Double-click to put it back." : "Drag it, or use the mouse wheel.")}
      style={{ "--place": place, "--even": faderPlace(plain, most) } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { at: placeAt(e), place };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.at === placeAt(e)) return;
        d.place = Math.max(0, Math.min(1, d.place + ((placeAt(e) - d.at) / ((flat ? e.currentTarget.clientWidth : e.currentTarget.clientHeight) - 14)) * paceOf(e)));
        d.at = placeAt(e);
        set(d.place);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => value !== plain && onChange(plain)}
      onKeyDown={(e) => {
        const way = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
        if (!way && e.key !== "Home") return;
        e.preventDefault();
        if (way) set(place + way * 0.02);
        else if (value !== plain) onChange(plain);
      }}
    >
      <i />
    </div>
  );
}

/** How loud it is in decibels, which can be typed. */
function Loudness({ label, value, onChange }: { label: string; value: number; onChange: (to: number) => void }) {
  const { stMost } = useSettings();
  const [text, setText] = useState<string | null>(null);
  const keep = () => {
    const to = text === null ? null : levelFrom(text);
    if (to !== null && loud(to) !== loud(value)) onChange(Math.min(Math.max(stMost, value), to));
    setText(null);
  };
  return (
    <label className="loudness" title="Click to type how loud, in decibels">
      <input
        aria-label={`${label}, in decibels`}
        value={text ?? loud(value)}
        size={5}
        onFocus={(e) => (setText(loud(value)), requestAnimationFrame(() => e.target.select()))}
        onChange={(e) => setText(e.target.value.slice(0, 8))}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Escape") setText(null);
          if (e.key === "Enter" || e.key === "Escape") (e.stopPropagation(), requestAnimationFrame(() => (e.target as HTMLElement).blur()));
        }}
      />
      dB
    </label>
  );
}

export const Pan = ({ of, value, onChange }: { of: string; value: number; onChange: (to: number) => void }) => (
  <Dial name="Pan" label={`Pan ${of}`} value={value} min={-1} max={1} step={0.01} plain={0} show={panned} onChange={onChange} />
);

/** Mute and solo. With Ctrl, solo does the other of adding to those that are soloed and taking their place. */
export function MuteSolo({ of, muted, solo, onMute, onSolo }: { of: string; muted: boolean; solo?: boolean; onMute: () => void; onSolo?: (only: boolean) => void }) {
  const { stSolo } = useSettings();
  return (
    <div className="muteSolo">
      <button className="box" aria-label={`Mute ${of}`} aria-pressed={muted} {...tip(muted ? "Let it be heard" : "Mute")} onClick={onMute}>
        <Icon name={muted ? "muted" : "sound"} />
      </button>
      {onSolo && (
        <button className="box solo" aria-label={`Solo ${of}`} aria-pressed={!!solo} {...tip("Solo", `Hear just this one. Hold Ctrl to ${stSolo === "one" ? "add it to the others" : "take the place of any others"}`)} onClick={(e) => onSolo((stSolo === "one") !== (e.ctrlKey || e.metaKey))}>
          <Icon name="solo" />
        </button>
      )}
    </div>
  );
}

type TrackStripProps = { track: Track; at: number; name: string; colour: string; group: boolean; chosen: boolean; silent: boolean; act: Act; onMenu: (menu: MenuAt) => void };
const TrackStrip = memo(function TrackStrip({ track, at, name, colour, group, chosen, silent, act, onMenu }: TrackStripProps) {
  const { stSends } = useSettings();
  const { id, volume, muted, pan = 0, solo, sends = [0, 0] } = track;
  const set = (set: StripPart, only = false) => act({ do: "strip", id: id!, set, ...(only && { only }) });
  return (
    <div
      className={["strip", group && "group", chosen && "chosen", silent && !muted && "silent"].filter(Boolean).join(" ")}
      style={{ "--mine": colour } as CSSProperties}
      role="group"
      data-rack={id}
      aria-label={group ? `${name}, a group` : name}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({
          x: e.clientX, y: e.clientY,
          items: [
            { name: "Hear only this one", act: () => set({ solo: true }, true) },
            { name: "Hear everything", act: () => act({ do: "all" }) },
            "line",
            { name: "Effects…", act: () => act({ do: "effects", id: id! }) },
            { name: "Put this strip back to normal", act: () => set({ volume: 1, pan: 0, sends: [0, 0], muted: false, solo: false }) },
          ],
        });
      }}
    >
      <button className="stripName" title={`${name}. Click to pick it in the studio too`} onClick={(e) => act({ do: "pick", id: id!, more: e.ctrlKey || e.metaKey || e.shiftKey })}>
        {group && <Icon name="open" />}
        <span>{name}</span>
      </button>
      <div className="knobs">
        {stSends && (
          <div className="sends">
            {BUSES.map((bus, n) => (
              <span key={bus} style={{ "--mine": BUS_TONES[n] } as CSSProperties}>
                <Dial name={bus} label={`Send ${name} to ${bus}`} value={sends[n]} max={1} step={0.01} plain={0} bend={2} show={percent} onChange={(to) => set({ sends: n === 0 ? [to, sends[1]] : [sends[0], to] })} />
              </span>
            ))}
          </div>
        )}
        <Pan of={name} value={pan} onChange={(pan) => set({ pan })} />
      </div>
      <div className="slot">
        <Fader label={`Volume of ${name}`} value={volume} onChange={(volume) => set({ volume })} />
        <Meter n={at} />
      </div>
      <Loudness label={`Volume of ${name}`} value={volume} onChange={(volume) => set({ volume })} />
      <MuteSolo of={name} muted={muted} solo={solo} onMute={() => set({ muted: !muted })} onSolo={(only) => set({ solo: !solo }, only && !solo)} />
    </div>
  );
});

// ---- A and B ----

const seconds = (x: number) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(1)} s`);
const nameOfEffect = (effect: BusEffect) => EFFECTS.find(([kind]) => kind === effect.kind)![1];

/** What a bus does, which pops up over its name. */
function EffectBox({ bus, effect, under, onChange, onClose }: { bus: string; effect: BusEffect; under: Element; onChange: (to: BusEffect) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const [from, { width, height }] = [under.getBoundingClientRect(), box.current!.getBoundingClientRect()];
    const above = from.top - height - 6;
    setPlace({
      left: Math.max(6, Math.min(from.left + from.width / 2 - width / 2, window.innerWidth - width - 6)),
      top: Math.max(6, Math.min(above >= 6 ? above : from.bottom + 6, window.innerHeight - height - 6)),
    });
  }, [under, effect.kind]);
  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !under.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [under, onClose]);
  /** Going back to one that was there before brings its settings back. */
  const kept = useRef<Partial<Record<BusEffect["kind"], BusEffect>>>({});
  kept.current[effect.kind] = effect;
  return createPortal(
    <div role="dialog" ref={box} className="effectBox" style={{ ...place, "--mine": BUS_TONES[BUSES.indexOf(bus as "A")] } as CSSProperties} aria-label={`What ${bus} does`}>
      <header>
        <b>{bus}</b>
        <Choice name={`What ${bus} does`} value={effect.kind} all={EFFECTS} onChange={(kind) => kind !== effect.kind && onChange(kept.current[kind] ?? effectOf(kind))} />
      </header>
      {effect.kind === "reverb" && (
        <div className="dials">
          <Dial name="Length" value={effect.seconds} min={0.2} max={LONGEST_REVERB} step={0.1} plain={2} bend={2} show={seconds} hint="How long it rings on for" onChange={(seconds) => onChange({ ...effect, seconds })} />
          <Dial name="Tone" value={effect.tone} max={1} step={0.01} plain={0.6} show={percent} hint="Darker to the left, brighter to the right" onChange={(tone) => onChange({ ...effect, tone })} />
          <Dial name="Starts after" value={effect.before} max={LATEST_REVERB} step={0.005} plain={0.02} show={seconds} hint="A little gap keeps the sound itself clear" onChange={(before) => onChange({ ...effect, before })} />
        </div>
      )}
      {effect.kind === "delay" && (
        <div className="dials">
          <label className="pickTime">
            <span>Repeats every</span>
            <select className="box" value={effect.beats} onChange={(e) => onChange({ ...effect, beats: Number(e.target.value) })}>
              {(TIMES.some(([beats]) => beats === effect.beats) ? TIMES : [...TIMES, [effect.beats, `${effect.beats} beats`] as const]).map(([beats, name]) => (
                <option key={beats} value={beats}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Dial name="Repeats" value={effect.again} max={0.95} step={0.01} plain={0.4} show={percent} hint="How much of each one is heard again" onChange={(again) => onChange({ ...effect, again })} />
          <Dial name="Tone" value={effect.tone} max={1} step={0.01} plain={0.6} show={percent} hint="Darker to the left, brighter to the right" onChange={(tone) => onChange({ ...effect, tone })} />
          <label className="flip" title="The repeats go from one side to the other">
            Side to side
            <button className="switch" role="switch" aria-label="Side to side" aria-checked={effect.cross} onClick={() => onChange({ ...effect, cross: !effect.cross })} />
          </label>
        </div>
      )}
      {effect.kind === "none" && <p className="muted">What’s sent here comes out just as it is.</p>}
    </div>,
    document.body,
  );
}

const BusStrip = memo(function BusStrip({ n, bus, act }: { n: 0 | 1; bus: Bus; act: Act }) {
  const [open, setOpen] = useState<Element | null>(null);
  const close = useRef(() => setOpen(null)).current;
  const { effect, volume, pan, muted, solo } = bus;
  const what = effect.kind === "none" ? "" : ` ${nameOfEffect(effect)}`;
  const name = `${BUSES[n]}${what}`;
  const set = (set: Partial<Bus>, only = false) => act({ do: "bus", n, set, ...(only && { only }) });
  return (
    <div className="strip bus" style={{ "--mine": BUS_TONES[n] } as CSSProperties} role="group" aria-label={name}>
      <div className="stripName">
        <span>{name}</span>
      </div>
      <div className="knobs">
        <button className="box effect" aria-haspopup="dialog" aria-expanded={!!open} title={`Choose what ${BUSES[n]} does, and how`} onClick={(e) => setOpen(open ? null : e.currentTarget)}>
          {nameOfEffect(effect)}
        </button>
        <Pan of={name} value={pan} onChange={(pan) => set({ pan })} />
      </div>
      <div className="slot">
        <Fader label={`Volume of ${name}`} value={volume} onChange={(volume) => set({ volume })} />
        <Meter n={n} end />
      </div>
      <Loudness label={`Volume of ${name}`} value={volume} onChange={(volume) => set({ volume })} />
      <MuteSolo of={name} muted={muted} solo={solo} onMute={() => set({ muted: !muted })} onSolo={(only) => set({ solo: !solo }, only && !solo)} />
      {open && <EffectBox bus={BUSES[n]} effect={effect} under={open} onChange={(effect) => set({ effect })} onClose={close} />}
    </div>
  );
});

// ---- The master ----

/** Lights when it has been too loud, and stays lit until it's clicked. */
function ClipLight() {
  const [lit, setLit] = useState(false);
  useEffect(() => hear(({ clipped }) => setLit(clipped)), []);
  return (
    <button className="clipLight" aria-pressed={lit} {...tip("Clipped", lit ? "It was too loud. Turn the master down, then click here to put this out" : "Lights up when it’s too loud, and stays lit until you click it")} onClick={() => (setLit(false), void engine.unclipStudio().catch(() => {}))}>
      Clipped
      <i />
    </button>
  );
}

function MasterStrip({ board, act }: { board: Board; act: Act }) {
  const { volume, muted } = deskOf(board);
  const set = (to: number) => act({ do: "master", set: { volume: to } });
  return (
    <div className="strip master" style={{ "--mine": "var(--ink)" } as CSSProperties} role="group" aria-label="Master">
      <div className="stripName">
        <span>Master</span>
      </div>
      <div className="knobs">
        <div className="listening">
          <button className="box" aria-pressed={board.mono} {...tip("Mono", "Hear both sides as one, to check it still sounds right. It’s only for you, and isn’t saved")} onClick={() => act({ do: "mono" })}>
            Mono
          </button>
          <button className="box" aria-pressed={board.dim} {...tip("Dim", "Turn it down for a moment. It’s only for you, and isn’t saved")} onClick={() => act({ do: "dim" })}>
            Dim
          </button>
        </div>
        <ClipLight />
      </div>
      <div className="slot">
        <Fader label="Master volume" value={volume} onChange={set} />
        <Meter n={2} end />
      </div>
      <Loudness label="Master volume" value={volume} onChange={set} />
      <MuteSolo of="everything" muted={muted} onMute={() => act({ do: "master", set: { muted: !muted } })} />
    </div>
  );
}

// ---- The panels ----

function Mixer({ board, act, onMenu }: PanelProps) {
  const { stStrip, stFolds, stMasterIn } = useSettings();
  const { tracks, names, colours, picked } = board;
  const silent = silentOf(tracks);
  const shown = stFolds ? new Set(rowsOf(tracks)) : null;
  const deepest = Math.max(0, ...tracks.map((t, i) => (!shown || shown.has(i) ? deepOf(t) + Number(isGroup(tracks, i)) : 0)));
  const { buses } = deskOf(board);
  const draw = ({ at, inside }: Strips): ReactNode => {
    if (shown && !shown.has(at)) return null;
    const strip = <TrackStrip key={tracks[at].id} track={tracks[at]} at={at} name={names[at]} colour={colours[at]} group={!!inside} chosen={picked.includes(tracks[at].id!)} silent={silent[at]} act={act} onMenu={onMenu} />;
    if (!inside) return strip;
    return (
      <div key={`in ${tracks[at].id}`} className="bracket" style={{ "--mine": colours[at] } as CSSProperties}>
        {strip}
        {inside.map(draw)}
      </div>
    );
  };
  return (
    <ControlsContext.Provider value="knobs">
      <div className="mixerBody" style={{ "--deepest": deepest, "--strip": `${stStrip}px` } as CSSProperties}>
        <div className="strips">{stripsOf(tracks).map(draw)}</div>
        <div className="strips ends">
          <BusStrip n={0} bus={buses[0]} act={act} />
          <BusStrip n={1} bus={buses[1]} act={act} />
          {stMasterIn && <MasterStrip board={board} act={act} />}
        </div>
      </div>
    </ControlsContext.Provider>
  );
}

function Master({ board, act }: PanelProps) {
  return (
    <div className="mixerBody only">
      <div className="strips">
        <MasterStrip board={board} act={act} />
      </div>
    </div>
  );
}

/** Where it has got to, or where it starts from. It looks by itself, so the rest needn't be drawn again each time. */
function Position({ bpm, bar, begin }: Pick<Board, "bpm" | "bar" | "begin">) {
  const [at, setAt] = useState(-1);
  useEffect(() => {
    let over = false;
    const timer = setInterval(() => document.hidden || engine.studioPlace().then((seconds) => over || setAt(seconds), () => {}), 50);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, []);
  const seconds = at < 0 ? (begin * 60) / bpm : at;
  return (
    <>
      <b className="barsAt" title="The bar, the beat, and the quarter of that beat">{barText((seconds * bpm) / 60, bar)}</b>
      <span className="timeAt" title="Minutes and seconds">{timeText(seconds)}</span>
    </>
  );
}

/** The tempo can be typed, or stepped up and down. */
function Tempo({ bpm, least, onChange }: { bpm: number; least: number; onChange: (bpm: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const set = (to: number) => onChange(Math.max(least, Math.min(FASTEST, Math.round(to))));
  const box = useTurn<HTMLSpanElement>((way) => set(bpm + way));
  const keep = () => {
    if (text !== null && Number(text) > 0 && Number(text) !== bpm) set(Number(text));
    setText(null);
  };
  return (
    <span className="tempo" role="group" aria-label="Tempo" ref={box}>
      <span>Tempo</span>
      <button className="box" aria-label="Slower" disabled={bpm <= least} title={bpm <= least && least > SLOWEST ? "Any slower and it would be longer than 5 minutes" : undefined} onClick={() => set(bpm - 1)}>
        <Icon name="minus" />
      </button>
      <input
        className="naming"
        inputMode="numeric"
        aria-label="Beats a minute"
        title="Beats a minute. Type it, or turn the mouse wheel over it"
        value={text ?? bpm}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 3))}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") (e.preventDefault(), setText(null), set(bpm + (e.key === "ArrowUp" ? 1 : -1)));
        }}
      />
      <button className="box" aria-label="Faster" disabled={bpm >= FASTEST} onClick={() => set(bpm + 1)}>
        <Icon name="plus" />
      </button>
    </span>
  );
}

export function Transport({ board, act, onMenu }: PanelProps) {
  const { on, empty, looped, click, bpm, least, bar, begin } = board;
  const press = (id: string) => () => act({ do: "key", id });
  return (
    <>
      <button className="box main" aria-label={on ? "Pause" : "Play"} disabled={empty && !on} {...tip(on ? "Pause" : "Play", undefined, "play")} onClick={press(on ? "pause" : "go")}>
        <Icon name={on ? "pause" : "play"} />
      </button>
      <button className="box tool" aria-label="Stop" {...tip("Stop", "Click it again to go back to the start")} onClick={press("halt")}>
        <Icon name="stop" />
      </button>
      <button className="box tool" aria-label="Loop" aria-pressed={looped} {...tip("Loop", "Go round and round. Drag the bar over the numbers to choose just a part", "loop")} onClick={() => act({ do: "loop" })}>
        <Icon name="loop" />
      </button>
      <button className="box tool" aria-label="Metronome" aria-pressed={click} {...tip("Metronome", "A click on every beat. It’s never in what you save or grab", "metronome")} onClick={press("metronome")}>
        <Icon name="live" />
      </button>
      <Position bpm={bpm} bar={bar} begin={begin} />
      <Tempo bpm={bpm} least={least} onChange={(bpm) => act({ do: "tempo", bpm })} />
      <button
        className="barSize"
        aria-haspopup="menu"
        title="Beats in a bar"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          onMenu({ x: left, y: bottom + 4, items: [{ name: "Beats in a bar", heading: true }, ...BARS.map((n) => ({ name: String(n), on: n === bar, act: () => act({ do: "bar", bar: n }) }))] });
        }}
      >
        {bar} / 4
      </button>
    </>
  );
}

export const PANEL_NAMES: Record<PanelArea, string> = { mixer: "Mixer", transport: "Transport", master: "Master", inserts: "Rack" };

/** One of the panels, with its top row. `before` and `after` are what's at the ends of that, and `riding` is in the middle of the mixer's. */
export function Panel({ area, before, riding, after, ...props }: PanelProps & { area: PanelArea; before?: ReactNode; riding?: ReactNode; after: ReactNode }) {
  const aiming = useState<Aim>({ synths: false });
  if (area === "transport")
    return (
      <div className="heading deskTop playBar" role="group" aria-label="Transport">
        {before}
        <Transport {...props} />
        <span className="deskEnd">{after}</span>
      </div>
    );
  const { board, act, onMenu } = props;
  const of = area === "inserts" ? board.tracks.findIndex((t) => t.id === board.shown) : -1;
  return (
    <>
      <div className="heading deskTop">
        {before}
        <h3>{PANEL_NAMES[area]}</h3>
        {of >= 0 && (
          <button
            className="whose"
            aria-haspopup="menu"
            aria-label={`The rack of ${board.names[of]}`}
            title={`This is ${board.names[of]}’s rack. Click for another track`}
            style={{ "--mine": board.colours[of] } as CSSProperties}
            onClick={(e) => {
              const { left, bottom } = e.currentTarget.getBoundingClientRect();
              onMenu({ x: left, y: bottom + 4, items: board.tracks.map((t, i) => ({ name: `${"\u2003".repeat(deepOf(t))}${board.names[i]}${t.effects ? ` (${insertsOf(t).length})` : ""}`, on: i === of, act: () => act({ do: "pick", id: t.id!, more: false }) })) });
            }}
          >
            {board.names[of]}
          </button>
        )}
        {riding}
        {of >= 0 && <RackTop board={board} act={act} onMenu={onMenu} aiming={aiming} />}
        <span className="deskEnd">{after}</span>
      </div>
      {area === "inserts" ? <Inserts {...props} aiming={aiming} /> : area === "master" ? <Master {...props} /> : <Mixer {...props} />}
    </>
  );
}
