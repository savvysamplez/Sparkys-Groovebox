// The waveform of the sound that's being changed.

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { SpaceKey, useAreas } from "./Area";
import type { ActionId } from "./actions";
import { piecesOf, type Piece, type Way } from "./chops";
import { Dial, GridChoice, paceOf, percent, time } from "./Controls";
import { pickUp, type Carried } from "./Drag";
import { Edge, sizeOf } from "./Edge";
import { clock, engine, plural, type Edit, type Rhythm } from "./engine";
import { colourOf, type Colours } from "./look";
import { useDrawings } from "./themed";
import { useDoes } from "./shortcuts";
import { settingsNow, useSettings } from "./using";
import { beatsIn, gridLines, lengthOf, mark, move, moveBeats, nextGrid, snap, toSample, toSound, type Grid } from "./snippet";
import { slide, type Span } from "./span";
import { Tool } from "./Tip";
import type { Work, Working } from "./work";
import { useZoom, ZoomBar, ZoomButtons } from "./Zoom";

const ARROWS = "Hold Shift to go slowly, or Ctrl to go very slowly. The left and right keys move it too, unless you’ve changed them";

type Props = {
  work: Work;
  playKey: Working["playKey"];
  grid: Grid;
  onGrid: (grid: Grid) => void;
  place: number;
  colours: Colours;
  /** The pad that a piece is on, counting from 0, or that it would go on. */
  padOf: (piece: Piece) => number;
  onChange: (part: Partial<Work>) => void;
  onWay: (way: Way) => void;
  onFill: () => void;
  filling: boolean;
  onCut: (at: number) => void;
  onUndo: () => void;
  onSave: () => void;
  /** This sound, for the studio. */
  carried: Carried;
  onStudio: () => void;
  onDelete: () => void;
  fail: (e: unknown) => void;
};

const WAYS: [Way, string][] = [["hits", "At the drum hits"], [4, "Into 4 even parts"], [8, "Into 8 even parts"], [16, "Into 16 even parts"], ["mine", "Where I’ve cut"]];

/** The waveform, where the part to keep is marked and cut up, and everything that can be done to it. */
export function Wave({ work, playKey, grid, onGrid, place, colours, padOf, onChange, onWay, onFill, filling, onCut, onUndo, onSave, carried, onStudio, onDelete, fail }: Props) {
  const { id, seconds, file, edit, gain, looped, rhythm, cuts, way } = work;
  const pieces = useMemo(() => piecesOf(edit, cuts), [edit, cuts]);
  const cutUp = pieces.length > 1;
  /** The colour of each piece, or of all of it before it's cut. */
  const look = useDrawings();
  const colourAt = (pad: number) => look.sample(colourOf(colours, pad, look.sixteen));
  const paint = cutUp ? pieces.map((p) => colourAt(padOf(p))).join() : colourAt(0);
  const { big, sizes, space } = useAreas();
  const which = big === "sampler" ? "bigWave" : "wave";
  const { waveCatch, cutLead, clickPlays } = useSettings();
  const lead = cutLead / 1000;
  const [snapping, setSnapping] = useState(() => settingsNow().waveSnap);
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
  const reach = () => (waveCatch / box.current!.clientWidth) * long;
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
  /** Where the user last clicked or stopped it, which is where a cut goes when it isn't playing. */
  const [spot, setSpot] = useState<number | null>(null);
  const head = place >= 0 ? toSound(edit, place) : null;
  const stop = () => {
    setStarting(false);
    if (head !== null) setSpot(head);
    void engine.stopSample();
  };
  const cutHere = () => {
    if (head !== null) return onCut(snap(head, beats, undefined, lead)); // it's hard to press it exactly on the beat
    onCut(spot === null ? -1 : snap(spot, beats, reach(), lead));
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
    const moved = moveBeats(rhythm, first, by, seconds, grid === "off" ? undefined : gridLines(rhythm, grid).map((l) => l.time), lead);
    onChange({ rhythm: moved.rhythm, edit: { ...first, ...moved.part } });
  };
  const moving = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moving && Math.abs(e.clientX - d.x) < 3)) return;
    if (!d.moving) setDragging((d.moving = true));
    if (d.what === "mark") return setPart(mark(d.began, at(e.clientX), seconds, beats, reach(), lead));
    const pace = paceOf(e);
    if (pace !== d.pace) Object.assign(d, { pace, by: 0, first: edit, rhythm });
    d.by += ((e.clientX - d.x) / box.current!.clientWidth) * long * pace;
    d.x = e.clientX;
    if (d.what === "beats") d.rhythm && slideBeats(d.rhythm, d.first, d.by);
    else setPart(move(d.first, d.what, (d.what === "to" ? d.first.to : d.first.from) + d.by, seconds, pace === 1 ? beats : [], reach(), lead));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    // A click in the part that's kept plays from there, unless they'd rather it only moved the line.
    if (d?.what !== "mark" || d.moving || d.began <= edit.from || d.began >= edit.to) return;
    setSpot(d.began);
    if (clickPlays) play(toSample(edit, d.began));
  };
  const cancel = () => {
    if (drag.current?.moving) onChange(drag.current.old);
    drag.current = null;
    setDragging(false);
  };
  /** Moves what was touched last. `small` is how far in seconds, or from beat to beat if that isn't said. */
  const shift = (way: 1 | -1, small = 0) => {
    if (chosen === "beats" && rhythm) return slideBeats(rhythm, edit, way * (small || 0.05));
    const what = chosen === "beats" ? "all" : chosen;
    // From beat to beat, unless it's to go slowly.
    const steps = small ? [] : beats;
    const gap = small || (steps.length > 1 ? (steps[steps.length - 1] - steps[0]) / (steps.length - 1) : 0.05);
    const part = move(edit, what, (what === "to" ? edit.to : edit.from) + way * gap, seconds, steps, undefined, lead);
    setPart(part);
    // The view goes along if it would be left behind.
    const [before, now] = what === "to" ? [edit.to, part.to] : [edit.from, part.from];
    if (inView(before) && !inView(now)) zooming.change((view, total) => slide(view, total, now - (view.from + view.to) / 2));
  };
  const middle = (edit.from + edit.to) / 2;
  const flip = { loop: () => onChange({ looped: !looped }), reverse: () => onChange({ edit: { ...edit, reverse: !edit.reverse } }), snap: () => setSnapping(!snapping) };
  const does: Partial<Record<ActionId, () => void>> = {
    undo: () => work.undo.length > 0 && onUndo(),
    save: onSave,
    loop: flip.loop,
    snap: () => rhythm && flip.snap(),
    finer: () => rhythm && onGrid(nextGrid(grid, 1)),
    wider: () => rhythm && onGrid(nextGrid(grid, -1)),
    left: () => shift(-1),
    right: () => shift(1),
    leftSlow: () => shift(-1, 0.01),
    rightSlow: () => shift(1, 0.01),
    leftSlower: () => shift(-1, 0.001),
    rightSlower: () => shift(1, 0.001),
    zoomIn: () => zooming.zoom(2, middle),
    zoomOut: () => zooming.zoom(0.5, middle),
    zoomAll: zooming.all,
    cut: cutHere,
    reverse: flip.reverse,
    fill: () => filling || onFill(),
  };
  useDoes("sampler", drag.current ? {} : does);
  // Esc puts back what's being dragged.
  const letGo = useRef(cancel);
  letGo.current = cancel;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => void (e.key === "Escape" && drag.current && letGo.current());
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
    const colour = paint.split(",");
    const spans = cutUp ? pieces.map((p, i) => ({ from: p.from, to: p.to, colour: colour[i] })) : [{ from: edit.from, to: edit.to, colour: colour[0] }];
    spans.sort((a, b) => a.from - b.from);
    for (const s of spans) {
      c.fillStyle = `${s.colour}1c`;
      c.fillRect(x(s.from), 0, x(s.to) - x(s.from), height);
    }
    if (outline) {
      const { bytes, from, to } = outline;
      const columns = bytes.length / 2;
      // Until the picture for this view comes, the last one is stretched to fit.
      const wide = Math.max(1, (((to - from) / columns) * width) / long);
      let now = 0;
      for (let i = 0; i < columns; i++) {
        const t = from + ((i + 0.5) / columns) * (to - from);
        if (t < view.from || t > view.to) continue;
        const [low, high] = [(bytes[2 * i] - 128) / 128, (bytes[2 * i + 1] - 127) / 128];
        const top = height / 2 - high * (height / 2 - 3);
        while (now < spans.length - 1 && t >= spans[now].to) now++;
        c.fillStyle = t >= edit.from && t <= edit.to ? spans[now].colour : look.rim;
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
        c.fillStyle = `${look.top}${["2b", "50", "a0"][weight]}`;
        c.fillRect(Math.round(x(time)), 0, 1, height);
      }
    }
    // Where the sound is silent.
    c.fillStyle = `${look.top}70`;
    c.fillRect(0, Math.round(height / 2), width, 1);
    if (!cutUp) return;
    // The cuts are thicker than the grid, and each piece has its number in its own colour.
    c.font = "700 12px 'Segoe UI', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const [i, p] of pieces.entries()) {
      if (p.from > edit.from) {
        c.fillStyle = look.well;
        c.fillRect(Math.round(x(p.from)) - 2, 0, 4, height);
        c.fillStyle = look.top;
        c.fillRect(Math.round(x(p.from)) - 1, 0, 2, height);
      }
      const [start, end] = [Math.max(0, x(p.from)), Math.min(width, x(p.to))];
      if (end - start < 24) continue;
      c.fillStyle = `${look.well}d0`;
      c.fillRect((start + end) / 2 - 11, 16, 22, 16);
      c.fillStyle = colour[i];
      c.fillText(String(p.number), (start + end) / 2, 24.5);
    }
  }, [outline, size, scale, edit.from, edit.to, rhythm, lines, view.from, view.to, pieces, paint, look]);

  // The beats can be moved once there's room to take hold of one.
  const roomy = rhythm && grid !== "off" && (60 / rhythm.bpm / long) * size.width >= 40;
  const length = lengthOf(edit);
  const count = rhythm ? beatsIn(edit, rhythm.times) : 0;
  const beatText = rhythm === undefined ? "Finding the beat…" : rhythm === null ? "No steady beat found" : `${plural(count, "beat")}, ${Math.round(rhythm.bpm * edit.speed)} BPM`;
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
          {!playing && spot !== null && spot > edit.from && spot < edit.to && inView(spot) && <div className="head still" style={{ left: across(spot) }} />}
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
        <ZoomButtons zooming={zooming} at={middle} />
      </div>
      <Edge name="Height of the sample" which={which} holder=".cutter" area=".cutBox" />
      <div className="cutTools">
        <div className="tools">
          <Tool icon={playing ? "stop" : "play"} name={playing ? "Stop" : "Play"} does={space === "sample" ? "play" : undefined} className="main" onClick={() => (playing ? stop() : play())}>
            <SpaceKey plays="sample" />
          </Tool>
          <Tool icon="loop" name="Loop" does="loop" hint="Goes round and round" on={looped} onClick={flip.loop} />
          <Tool icon="reverse" name="Reverse" does="reverse" hint="Plays it backwards" on={edit.reverse} onClick={flip.reverse} />
          {rhythm && <Tool icon="snap" name="Snap" does="snap" hint={`The ends and the cuts catch on the ${grid === "off" ? "beat" : "grid"} when they’re close to it`} on={snapping} onClick={flip.snap} />}
        </div>
        <div className="tools dials">
          <Dial name="Volume" icon="sound" value={gain} max={2} step={0.05} plain={1} show={percent} onChange={(gain) => onChange({ gain })} />
          <Dial name="Speed" icon="speed" hint="Its notes stay the same" value={edit.speed} min={0.5} max={1.5} step={0.01} plain={1} show={percent} onChange={(speed) => onChange({ edit: { ...edit, speed } })} />
          <Dial name="Fade" icon="fadeIn" hint="Fades in and out at the ends" value={Math.min(edit.fade, most)} max={most} step={0.01} plain={0} show={time} onChange={(fade) => onChange({ edit: { ...edit, fade } })} />
        </div>
        <div className="tools">
          <Tool icon="fillPads" name="Fill pads" does="fill" hint="Cuts it up and puts the pieces on the pads. Pads set to Keep are left alone" className="fill" off={filling} onClick={onFill} />
          <select className="box" aria-label="Where Fill pads cuts" value={way} onChange={(e) => onWay(WAYS.find(([w]) => String(w) === e.target.value)![0])}>
            {WAYS.map(([w, name]) => (
              <option key={w} value={w}>
                {name}
              </option>
            ))}
          </select>
          <Tool icon="cutHere" name="Cut here" does="cut" hint="Cuts where it’s playing, or where you last clicked on the wave" onClick={cutHere} />
          <Tool icon="undo" name="Undo cuts" does="undo" hint="Takes back the last cut, or the last Fill pads" off={work.undo.length === 0} onClick={onUndo} />
        </div>
        <div className="tools ends">
          <Tool
            icon="grip"
            name="To the studio"
            hint={`Drag it to the studio, or click to put it on a track there. ${carried.unsaved ? "You’ll be asked to save it first" : "It plays from the same file, which stays as it is"}`}
            className="grab"
            onPointerDown={(e) => e.button === 0 && pickUp(e, carried)}
            onClick={onStudio}
          />
          <Tool icon="save" name="Save" does="save" hint="Keeps it in My samples" className="main" onClick={onSave} />
          <Tool icon="bin" name={file ? "Delete" : "Throw away"} hint={file ? "Sends it to the Recycle Bin. It asks first" : "It hasn’t been saved, so it asks first"} className="danger" onClick={onDelete} />
        </div>
      </div>
    </section>
  );
}
