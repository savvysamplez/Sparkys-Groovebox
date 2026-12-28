// The sampler: cutting up what was just playing, and playing the pieces on pads.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { randomName } from "./create";
import { clock, engine, plural, type Edit, type Pads, type Rhythm, type Sample, type Samples, type Taken } from "./engine";
import { Grow, SpaceKey, useArea, useAreas } from "./Area";
import { Edge, sizeOf } from "./Edge";
import { Icon } from "./icons";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { byCategory, Shelf } from "./Shelf";
import { beatsIn, firstPart, gridLines, lengthOf, mark, move, moveBeats, toSample, toSound, type Grid } from "./snippet";
import { slide, type Span } from "./span";
import { useZoom, ZoomBar, ZoomButtons } from "./Zoom";

/** How much a grab can take, in seconds. */
const LENGTHS = [30, 45, 60, 90, 120];
export const GRAB = 60;
const PLAIN: Omit<Edit, "from" | "to"> = { reverse: false, speed: 1, fade: 0 };

/** The sound that's being changed. */
type Work = {
  id: number;
  seconds: number;
  file: Sample | null;
  edit: Edit;
  gain: number;
  looped: boolean;
  /** `undefined` while it's being found, and `null` if there's no steady beat. */
  rhythm: Rhythm | null | undefined;
  /** There are changes that haven't been saved. */
  touched: boolean;
};

export type Working = ReturnType<typeof useWork>;

/** Keeps what's being changed while other pages are showing. */
export function useWork(say: (text: string) => void, onAsk: (question: Question) => void, onShow: (grabbed: boolean) => void) {
  const [work, setWork] = useState<Work | null>(null);
  const latest = useRef(work);
  latest.current = work;
  const asked = useRef(0);
  /** Plays or stops the sample that's open. */
  const playKey = useRef<(() => void) | null>(null);

  const start = (taking: Promise<Taken>, file: Sample | null, looped: boolean) => {
    const turn = ++asked.current;
    void taking.then(
      ({ id, seconds }) => {
        if (turn !== asked.current) return; // another was opened while this one loaded
        void engine.stopSample();
        const part = file ? { from: 0, to: seconds } : firstPart(seconds, null);
        setWork({ id, seconds, file, edit: { ...PLAIN, ...part }, gain: 1, looped, rhythm: undefined, touched: false });
        onShow(!file);
        const found = (rhythm: Rhythm | null) =>
          setWork((w) => {
            if (w?.id !== id) return w;
            // What the user has marked already is left alone.
            const better = rhythm && !w.touched && !w.file ? { edit: { ...w.edit, ...firstPart(seconds, rhythm) } } : {};
            return { ...w, rhythm, ...better };
          });
        engine.sampleRhythm(id).then(found, () => found(null));
      },
      (e) => say(`${e}.`),
    );
  };
  /** Asks first if there are changes that would be lost. */
  const careful = (act: () => void) => {
    if (!latest.current?.touched) return act();
    onAsk({ title: "Leave this sample without saving?", text: "Your changes to it will be lost.", yes: "Leave it", act });
  };
  /** One was saved. By now another may be open, or this one may have been changed again. */
  const saved = (was: Work, file: Sample) =>
    setWork((w) => (w?.id === was.id ? { ...w, file, touched: w.edit !== was.edit || w.gain !== was.gain || w.looped !== was.looped } : w));
  return {
    work,
    saved,
    playKey,
    change: useCallback((part: Partial<Work>) => setWork((w) => w && { ...w, touched: true, ...part }), []),
    grab: (seconds: number) => careful(() => start(engine.grab(seconds), null, false)),
    open: (file: Sample, looped = false) => careful(() => start(engine.openSample(file.path), file, looped)),
    close: () => {
      asked.current++;
      void engine.stopSample();
      setWork(null);
    },
  };
}

/** Chooses how much a grab takes. */
export function GrabLength({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  const name = (s: number) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${s / 60} minutes`);
  return (
    <select className="box" aria-label="How much the Groovebox Grabber takes" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {LENGTHS.map((s) => (
        <option key={s} value={s}>
          {name(s)}
        </option>
      ))}
    </select>
  );
}

export const GRID: Grid = "beats";
const GRIDS: [Grid, string][] = [["off", "Off"], ["bars", "Bars"], ["beats", "Beats"], ["halves", "Half beats"], ["quarters", "Quarter beats"]];

/** Chooses which lines show over a sample. */
export function GridChoice({ value, name: label = "Lines on samples", onChange }: { value: Grid; name?: string; onChange: (grid: Grid) => void }) {
  return (
    <select className="box" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Grid)}>
      {GRIDS.map(([grid, name]) => (
        <option key={grid} value={grid}>
          {name}
        </option>
      ))}
    </select>
  );
}

type Props = {
  working: Working;
  grid: Grid;
  onGrid: (grid: Grid) => void;
  grab: number;
  onGrab: (seconds: number) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  say: (text: string) => void;
};

export function Sampler({ working, grid, onGrid, grab, onGrab, onMenu, onAsk, say }: Props) {
  const { work, open, close, change, saved } = working;
  const [samples, setSamples] = useState<Samples | null>(null);
  const [places, setPlaces] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  /** The pad that a sample is being held over. */
  const [over, setOver] = useState<number | null>(null);
  const fail = useCallback((e: unknown) => say(`${e}.`), [say]);

  useEffect(() => {
    engine.samples().then(setSamples, fail);
    void engine.samplerReady(true);
    let last = "";
    const timer = setInterval(() => {
      if (document.hidden) return;
      engine.padPlaces().then(
        (now) => {
          if (last !== (last = now.join())) setPlaces(now);
        },
        () => {},
      );
    }, 50);
    return () => {
      clearInterval(timer);
      void engine.samplerReady(false);
      void engine.stopSample();
    };
  }, [fail]);

  // One change at a time, or an earlier one could finish last and undo a later one.
  const line = useRef({ last: Promise.resolve() as Promise<unknown>, count: 0 });
  const setPads = (pads: Pads) => {
    setSamples((old) => old && { ...old, pads }); // the pictures come after
    const turn = ++line.current.count;
    line.current.last = line.current.last.then(() => engine.setPads(pads)).then((all) => turn === line.current.count && setSamples(all), fail);
  };
  const pads = samples?.pads;
  const made = samples?.made ?? [];
  const put = (slot: number, sample: Sample | null, looped = false) =>
    pads && setPads({ ...pads, pads: pads.pads.map((old, i) => (i === slot ? sample && { path: sample.path, looped } : old)) });
  const openIt = (sample: Sample) => open(sample, pads?.pads.some((p) => p?.path === sample.path && p.looped));
  const erase = (sample: Sample) =>
    onAsk({
      title: `Delete ${sample.name}?`,
      text: "It goes to the Recycle Bin, and comes off the pads.",
      yes: "Delete",
      act: () => {
        if (work?.file?.path === sample.path) close();
        engine.deleteSample(sample.path).then(() => engine.samples()).then(setSamples, fail);
      },
    });

  const padMenu = (slot: number, x: number, y: number) => {
    const pad = pads?.pads[slot];
    const sample = pad && (made.find((m) => m.path === pad.path) ?? null);
    if (!pad) {
      if (made.length === 0) return say("Save a sample first, and it goes on a pad by itself.");
      return onMenu({ x, y, items: byCategory(made, (s) => put(slot, s)) });
    }
    onMenu({
      x, y,
      items: [
        ...(sample ? [{ name: "Edit", act: () => openIt(sample) }] : []),
        { name: "Repeat until it’s pressed again", on: pad.looped, act: () => setPads({ ...pads!, pads: pads!.pads.map((p, i) => (i === slot && p ? { ...p, looped: !p.looped } : p)) }) },
        { name: "Put another here…", act: () => onMenu({ x, y, items: byCategory(made, (s) => put(slot, s)) }) },
        { name: "Take it off", act: () => put(slot, null) },
      ],
    });
  };

  const save = async (name: string, category: string, _by: string, replace: boolean) => {
    const { id, edit, gain, looped, file, rhythm } = work!;
    const path = await engine.saveSample({ id, edit, beats: rhythm?.times ?? [], gain, looped, category, name, old: replace ? (file?.path ?? null) : null });
    const all = await engine.samples();
    setSamples(all);
    saved(work!, all.made.find((m) => m.path === path) ?? { path, name, category });
    const slot = all.pads.pads.findIndex((p) => p?.path === path);
    say(slot < 0 ? `Saved ${name}. All the pads are taken, so drag it on to the one you want.` : `Saved ${name}. It’s on pad ${slot + 1}.`);
  };

  return (
    <section {...useArea("sampler", "songs online sampler")}>
      <div className="heading">
        <h2 className="showing">Sampler</h2>
        <label>
          Grab takes the last <GrabLength value={grab} onChange={onGrab} />
        </label>
        <Grow area="sampler" />
      </div>
      <div className="scroll">
        {work ? (
          <Cutter key={work.id} work={work} playKey={working.playKey} grid={grid} onGrid={onGrid} place={places[0] ?? -1} onChange={change} onSave={() => setSaving(true)} onDelete={() => (work.file ? erase(work.file) : close())} fail={fail} />
        ) : (
          <div className="nothing">
            <Icon name="cut" />
            <p>
              <b>Heard something good?</b>
              Press Grab at the top, and the last part of what was playing comes here to be cut up. It works on your songs, and on anything you play while listening to Windows.
            </p>
          </div>
        )}
        {pads && (
          <>
            <div className="padHead">
              <h3>Pads</h3>
              <Switch name="On the beat" hint="Pads wait for the next beat of the music" on={pads.onBeat} onFlip={() => setPads({ ...pads, onBeat: !pads.onBeat })} />
              <Slide name="Volume" value={pads.volume} max={1.5} step={0.05} show={percent} onChange={(volume) => setPads({ ...pads, volume })} />
              <button className="box" onClick={() => engine.pressPad(null, true)}>
                <Icon name="stop" />
                Stop all
              </button>
            </div>
            <div className="pads">
              {pads.pads.map((pad, i) => {
                const sample = pad && made.find((m) => m.path === pad.path);
                const picture = samples.pictures[i];
                const state = (places[i + 1] ?? -1) === -1 ? "" : places[i + 1] === -2 ? "waiting" : "playing";
                const name = sample?.name ?? pad?.path.split(/[\\/]/).at(-1);
                return (
                  <button
                    key={i}
                    data-pad={i}
                    className={["pad", !pad && "bare", state, over === i && "over", pad && work?.file?.path === pad.path && "chosen"].filter(Boolean).join(" ")}
                    aria-label={pad ? `Pad ${i + 1}, ${name}` : `Pad ${i + 1}, empty`}
                    title={pad ? `Press ${i + 1} on the keyboard, or click. Right-click for more` : "Choose a sample for this pad"}
                    // On the way down, so it plays at once.
                    onPointerDown={(e) => e.button === 0 && pad && void engine.pressPad(i + 1)}
                    onClick={(e) => (pad ? e.detail === 0 && void engine.pressPad(i + 1) : padMenu(i, e.clientX, e.clientY))}
                    onContextMenu={(e) => (e.preventDefault(), padMenu(i, e.clientX, e.clientY))}
                  >
                    <span>
                      <b>{i + 1}</b>
                      <span className="name">{pad ? name : "Empty"}</span>
                      {pad?.looped && <Icon name="loop" />}
                    </span>
                    {picture ? <Picture levels={picture} /> : pad && samples.pictures[i] === null && <small>The file isn’t there</small>}
                  </button>
                );
              })}
            </div>
          </>
        )}
        <div className="padHead">
          <h3>My samples</h3>
          <button className="box" onClick={() => engine.openMySamples().catch(fail)}>
            <Icon name="open" />
            Open folder
          </button>
        </div>
        {samples && made.length === 0 && <p className="muted">None yet. They’re kept in the My Samples folder, beside the Groovebox. You can put your own sounds in there too.</p>}
        <Shelf
          made={made}
          chosen={work?.file?.path}
          hint="Click to change it, or drag it on to a pad"
          onPick={openIt}
          onCarry={(sample, at) => setOver(sample && padAt(at))}
          onDrop={(sample, at) => {
            const slot = padAt(at);
            if (slot !== null) put(slot, sample);
          }}
          onMenu={(e, sample) =>
            onMenu({
              x: e.clientX, y: e.clientY,
              items: [
                { name: "Edit", act: () => openIt(sample) },
                { name: "Put on pad", heading: true },
                ...(pads?.pads.map((p, i) => ({ name: `${i + 1}${p ? "" : " (empty)"}`, act: () => put(i, sample) })) ?? []),
                "line",
                { name: "Delete…", danger: true, act: () => erase(sample) },
              ],
            })
          }
        />
      </div>
      {saving && work && (
        <SaveBox
          title="Save this sample"
          file={work.file}
          categories={made.map((m) => m.category).filter(Boolean)}
          suggested={["Drums", "Loops", "Voices", "Sounds"]}
          remember="sampleCategory"
          newName={() => randomName(made.map((m) => m.name))}
          onSave={save}
          onClose={() => setSaving(false)}
        />
      )}
    </section>
  );
}

const padAt = ({ x, y }: { x: number; y: number }) => {
  const pad = document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.pad !== undefined);
  return pad ? Number(pad.dataset.pad) : null;
};

/** How near an end has to be to a beat to catch on it, in pixels. */
const CATCH = 9;

/** With Shift or Ctrl held, things follow the mouse slowly or very slowly. */
export const paceOf = (e: { ctrlKey: boolean; shiftKey: boolean }) => (e.ctrlKey ? 0.04 : e.shiftKey ? 0.2 : 1);

const ARROWS = "Hold Shift to go slowly, or Ctrl to go very slowly. The left and right keys move it too";

export const percent = (x: number) => `${Math.round(x * 100)}%`;

export function Switch({ name, hint, on, onFlip }: { name: string; hint?: string; on: boolean; onFlip: () => void }) {
  return (
    <label className="flip" title={hint}>
      {name}
      <button className="switch" role="switch" aria-label={name} aria-checked={on} onClick={onFlip} />
    </label>
  );
}

type SlideProps = { name: string; value: number; min?: number; max: number; step: number; show: (x: number) => string; onChange: (x: number) => void; children?: ReactNode };

/** A slider that says what it's set to. A double click puts it back. */
export function Slide({ name, value, min = 0, max, step, show, onChange }: SlideProps) {
  const plain = name === "Fade" ? 0 : 1;
  return (
    <label className="slide">
      {name}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--level": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(plain)}
      />
      <output>{show(value)}</output>
    </label>
  );
}

function Picture({ levels }: { levels: number[] }) {
  const columns = levels.length / 2;
  const path = Array.from({ length: columns }, (_, i) => `M${i + 0.5} ${255 - levels[2 * i + 1]}V${256 - levels[2 * i]}`).join("");
  return (
    <svg className="picture" viewBox={`0 0 ${columns} 256`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

type CutterProps = { work: Work; playKey: Working["playKey"]; grid: Grid; onGrid: (grid: Grid) => void; place: number; onChange: (part: Partial<Work>) => void; onSave: () => void; onDelete: () => void; fail: (e: unknown) => void };

/** The waveform, where the part to keep is marked, and everything that can be done to it. */
function Cutter({ work, playKey, grid, onGrid, place, onChange, onSave, onDelete, fail }: CutterProps) {
  const { id, seconds, file, edit, gain, looped, rhythm } = work;
  const { active, big, sizes } = useAreas();
  const which = big === "sampler" ? "bigWave" : "wave";
  const [snapping, setSnapping] = useState(true);
  const lines = useMemo(() => (rhythm ? gridLines(rhythm, grid) : []), [rhythm, grid]);
  // What the ends catch on: the lines that show, or the beats if none do.
  const beats = !snapping || !rhythm ? [] : grid === "off" ? rhythm.times : lines.map((l) => l.time);
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const zooming = useZoom(box, seconds, 0.25, dragging);
  const { view } = zooming;
  const long = view.to - view.from;
  const at = (x: number) => {
    const { left, width } = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(seconds, view.from + ((x - left) / width) * long));
  };
  const across = (t: number) => `${((t - view.from) / long) * 100}%`;
  const inView = (t: number) => t >= view.from && t <= view.to;
  /** Zoomed in, that's only a moment, so an end can go anywhere between the beats. */
  const reach = () => (CATCH / box.current!.clientWidth) * long;
  const setPart = (part: Span) => (part.from !== edit.from || part.to !== edit.to) && onChange({ edit: { ...edit, ...part } });

  // ---- Listening to it ----

  const [starting, setStarting] = useState(false);
  const playing = starting || place !== -1;
  const play = (from = 0) => {
    setStarting(true);
    engine
      .listenToSample(id, edit, gain, looped, from)
      .catch(fail)
      .finally(() => setTimeout(() => setStarting(false), 150));
  };
  const stop = () => {
    setStarting(false);
    void engine.stopSample();
  };
  useEffect(() => {
    const press = () => (playing ? stop() : play());
    playKey.current = press;
    return () => void (playKey.current === press && (playKey.current = null));
  });
  const baked = JSON.stringify(edit);
  const heard = useRef(baked);
  const again = useRef(() => {});
  again.current = () => (playing ? play() : undefined);
  useEffect(() => {
    if (heard.current === baked) return;
    heard.current = baked;
    // While it plays, it starts again with the change, once the user has stopped moving things.
    const timer = setTimeout(() => again.current(), 250);
    return () => clearTimeout(timer);
  }, [baked]);
  useEffect(() => void engine.tuneSample(gain, looped), [gain, looped]);

  // ---- Marking the part to keep ----

  type What = "from" | "to" | "all" | "mark" | "beats";
  type Drag = {
    what: What;
    x: number;
    began: number;
    moving: boolean;
    /** How much of the mouse's movement it follows, and how far that has come to in seconds. */
    pace: number;
    by: number;
    /** How things were when it began, or when the pace last changed. */
    first: Edit;
    rhythm: Work["rhythm"];
    /** What to go back to if it's called off. */
    old: Partial<Work>;
  };
  const drag = useRef<Drag | null>(null);
  const down = (e: PointerEvent, on: What) => {
    if (e.button !== 0) return;
    // Slowly, it moves what was touched last from anywhere on the wave.
    const pace = paceOf(e);
    const what = on !== "mark" || pace === 1 ? on : chosen === "beats" && !rhythm ? "all" : chosen;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (what !== "mark") setChosen(what);
    drag.current = { what, x: e.clientX, began: at(e.clientX), moving: false, pace, by: 0, first: edit, rhythm, old: { edit, rhythm } };
  };
  /** What the arrow keys move: whichever was touched last. */
  const [chosen, setChosen] = useState<Exclude<What, "mark">>("all");
  const slideBeats = (rhythm: Rhythm, first: Edit, by: number) => {
    const moved = moveBeats(rhythm, first, by, seconds, grid === "off" ? undefined : gridLines(rhythm, grid).map((l) => l.time));
    onChange({ rhythm: moved.rhythm, edit: { ...first, ...moved.part } });
  };
  const moving = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moving && Math.abs(e.clientX - d.x) < 3)) return;
    if (!d.moving) setDragging((d.moving = true));
    if (d.what === "mark") return setPart(mark(d.began, at(e.clientX), seconds, beats, reach()));
    const pace = paceOf(e);
    if (pace !== d.pace) Object.assign(d, { pace, by: 0, first: edit, rhythm });
    d.by += ((e.clientX - d.x) / box.current!.clientWidth) * long * pace;
    d.x = e.clientX;
    if (d.what === "beats") d.rhythm && slideBeats(d.rhythm, d.first, d.by);
    else setPart(move(d.first, d.what, (d.what === "to" ? d.first.to : d.first.from) + d.by, seconds, pace === 1 ? beats : [], reach()));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    // A click in the part that's kept plays from there.
    if (d?.what === "mark" && !d.moving && d.began > edit.from && d.began < edit.to) play(toSample(edit, d.began));
  };
  const cancel = () => {
    if (drag.current?.moving) onChange(drag.current.old);
    drag.current = null;
    setDragging(false);
  };
  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (e) => {
    if (e.key === "Escape" && drag.current) return cancel();
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    // The same keys work sliders, and other parts of the window have their own uses for them.
    const busy = active !== "sampler" || (e.target as Element).closest?.("input, textarea, select, dialog, .decks, .turntables") || document.querySelector("dialog[open], .menu, .player[inert]");
    if (!way || drag.current || e.defaultPrevented || e.altKey || e.metaKey || busy) return;
    e.preventDefault();
    const small = e.ctrlKey ? 0.001 : e.shiftKey ? 0.01 : 0;
    if (chosen === "beats" && rhythm) return slideBeats(rhythm, edit, way * (small || 0.05));
    const what = chosen === "beats" ? "all" : chosen;
    // From beat to beat, unless it's to go slowly.
    const steps = small ? [] : beats;
    const gap = small || (steps.length > 1 ? (steps[steps.length - 1] - steps[0]) / (steps.length - 1) : 0.05);
    const part = move(edit, what, (what === "to" ? edit.to : edit.from) + way * gap, seconds, steps);
    setPart(part);
    // The view goes along if it would be left behind.
    const [before, now] = what === "to" ? [edit.to, part.to] : [edit.from, part.from];
    if (inView(before) && !inView(now)) zooming.change((view, total) => slide(view, total, now - (view.from + view.to) / 2));
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  // ---- Drawing it ----

  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }));
    watcher.observe(canvas.current!);
    return () => watcher.disconnect();
  }, []);
  const [outline, setOutline] = useState<{ bytes: Uint8Array; from: number; to: number } | null>(null);
  useEffect(() => {
    if (size.width === 0) return;
    let over = false;
    const { from, to } = view;
    engine.sampleOutline(id, from, to, size.width).then(
      (bytes) => over || setOutline({ bytes: new Uint8Array(bytes), from, to }),
      () => {},
    );
    return () => void (over = true);
  }, [id, view.from, view.to, size.width]);
  const scale = window.devicePixelRatio || 1;
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || size.width === 0) return;
    const { width, height } = size;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.clearRect(0, 0, width, height);
    const x = (t: number) => ((t - view.from) / long) * width;
    const [left, right] = [x(edit.from), x(edit.to)];
    c.fillStyle = "#7cbcff1c";
    c.fillRect(left, 0, right - left, height);
    if (outline) {
      const { bytes, from, to } = outline;
      const columns = bytes.length / 2;
      // Until the picture for this view comes, the last one is stretched to fit.
      const wide = Math.max(1, (((to - from) / columns) * width) / long);
      for (let i = 0; i < columns; i++) {
        const t = from + ((i + 0.5) / columns) * (to - from);
        if (t < view.from || t > view.to) continue;
        const [low, high] = [(bytes[2 * i] - 128) / 128, (bytes[2 * i + 1] - 127) / 128];
        const top = height / 2 - high * (height / 2 - 3);
        c.fillStyle = t >= edit.from && t <= edit.to ? "#7cbcff" : "#46607d";
        c.fillRect(x(t) - wide / 2, top, wide, Math.max(1, (high - low) * (height / 2 - 3)));
      }
    }
    // The grid goes over the wave, so that loud parts don't hide it.
    if (rhythm) {
      // The lighter lines are left out when they'd be too close together.
      const beat = (60 / rhythm.bpm / long) * width;
      const apart = [beat / (grid === "quarters" ? 4 : 2), beat, beat * 4];
      for (const { time, weight } of lines) {
        if (!inView(time) || apart[weight] < 7) continue;
        c.fillStyle = ["#ffffff2b", "#ffffff50", "#ffffffa0"][weight];
        c.fillRect(Math.round(x(time)), 0, 1, height);
      }
    }
    // Where the sound is silent.
    c.fillStyle = "#ffffff70";
    c.fillRect(0, Math.round(height / 2), width, 1);
  }, [outline, size, scale, edit.from, edit.to, rhythm, lines, view.from, view.to]);

  // The beats can be moved once there's room to take hold of one.
  const roomy = rhythm && grid !== "off" && (60 / rhythm.bpm / long) * size.width >= 40;
  const length = lengthOf(edit);
  const count = rhythm ? beatsIn(edit, rhythm.times) : 0;
  const beatText = rhythm === undefined ? "Finding the beat…" : rhythm === null ? "No steady beat found" : `${plural(count, "beat")}, ${Math.round(rhythm.bpm * edit.speed)} BPM`;
  const head = place >= 0 ? toSound(edit, place) : null;
  const most = Math.max(0.1, Math.min(5, Math.floor(length * 10) / 20));
  const handles = [
    { what: "from", name: "Start", place: edit.from },
    { what: "to", name: "End", place: edit.to },
    { what: "all", name: "Move the part that’s kept", place: (Math.max(edit.from, view.from) + Math.min(edit.to, view.to)) / 2 },
  ] as const;
  return (
    <section className="cutter" aria-label="Sample" style={sizeOf(sizes, which)}>
      <div className="cutName">
        <b className="name">{file?.name ?? "New sample"}</b>
        <span>
          {length.toFixed(length < 1 ? 2 : 1)} seconds · {beatText}
        </span>
        <small>{file ? "" : `From the last ${clock(seconds)} that played`}</small>
        {rhythm && (
          <label className="flip" title="The lines over the sample">
            Grid <GridChoice value={grid} onChange={onGrid} />
          </label>
        )}
      </div>
      <div className="waveRow">
        <div className={`cutBox${zooming.zoomed ? " zoomed" : ""}${dragging ? " moving" : ""}`} ref={box} onPointerDown={(e) => down(e, "mark")} onPointerMove={moving} onPointerUp={up} onPointerCancel={cancel}>
          <canvas ref={canvas} width={size.width * scale} height={size.height * scale} aria-label="Drag across the part to keep" />
          {head !== null && inView(head) && <div className="head" style={{ left: across(head) }} />}
          {roomy &&
            rhythm.times.map(
              (t, i) =>
                inView(t) && (
                  <button
                    key={i}
                    className={chosen === "beats" ? "beatLine chosen" : "beatLine"}
                    style={{ left: across(t) }}
                    role="slider"
                    aria-label={`Beat ${i + 1}`}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(seconds)}
                    aria-valuenow={Math.round(t)}
                    aria-valuetext={`${t.toFixed(3)} seconds`}
                    title={`Drag to move the beats, if they aren’t quite in the right place. ${ARROWS}`}
                    onPointerDown={(e) => down(e, "beats")}
                    onFocus={() => setChosen("beats")}
                  >
                    <i />
                  </button>
                ),
            )}
          {handles.map(
            ({ what, name, place }) =>
              (inView(place) || dragging) && (
                <button
                  key={what}
                  className={`end-${what}${chosen === what ? " chosen" : ""}`}
                  style={{ left: across(place) }}
                  role="slider"
                  aria-label={name}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(seconds)}
                  aria-valuenow={Math.round(place)}
                  aria-valuetext={`${place.toFixed(2)} seconds`}
                  title={`${what === "all" ? "Drag to move this part along" : "Drag to change what’s kept"}. ${ARROWS}`}
                  onPointerDown={(e) => down(e, what)}
                  onFocus={() => setChosen(what)}
                />
              ),
          )}
          <div onPointerDown={(e) => e.stopPropagation()}>
            <ZoomBar zooming={zooming} total={seconds} />
          </div>
        </div>
        <ZoomButtons zooming={zooming} at={(edit.from + edit.to) / 2} />
      </div>
      <Edge name="Height of the sample" which={which} holder=".cutter" area=".cutBox" />
      <div className="tools">
        <button className="box main" onClick={() => (playing ? stop() : play())}>
          <Icon name={playing ? "stop" : "play"} />
          {playing ? "Stop" : "Play"}
          <SpaceKey plays="sample" />
        </button>
        <Switch name="Loop" hint="Go round and round" on={looped} onFlip={() => onChange({ looped: !looped })} />
        <Switch name="Reverse" on={edit.reverse} onFlip={() => onChange({ edit: { ...edit, reverse: !edit.reverse } })} />
        {rhythm && <Switch name={grid === "off" ? "Snap to beat" : "Snap to grid"} hint="The ends catch on a line when they’re close to it" on={snapping} onFlip={() => setSnapping(!snapping)} />}
        <span className="ends">
          <button className="box main" onClick={onSave}>
            Save…
          </button>
          <button className="box danger" onClick={onDelete}>
            {file ? "Delete…" : "Throw away"}
          </button>
        </span>
      </div>
      <div className="tools">
        <Slide name="Volume" value={gain} max={2} step={0.05} show={percent} onChange={(gain) => onChange({ gain })} />
        <Slide name="Speed" value={edit.speed} min={0.5} max={1.5} step={0.01} show={percent} onChange={(speed) => onChange({ edit: { ...edit, speed } })} />
        <Slide name="Fade" value={Math.min(edit.fade, most)} max={most} step={0.05} show={(x) => `${x.toFixed(2)} s`} onChange={(fade) => onChange({ edit: { ...edit, fade } })} />
      </div>
    </section>
  );
}
