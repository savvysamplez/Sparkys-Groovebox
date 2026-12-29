// The studio: laying samples out on tracks to make something new.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { randomName } from "./create";
import { engine, type Sample } from "./engine";
import { Grow, SpaceKey, useArea, useAreas } from "./Area";
import type { Point } from "./Drag";
import {
  addClip, BAR, beatsLong, beatsShown, changeClip, dropTrack, EMPTY, FASTEST, fitOf, MOST_CLIPS, MOST_TRACKS, place, planOf, read, repeat, secondsLong, slowest, SLOWEST, snapTo, stepOf, write, SHORTEST,
  type Clip, type Groove, type Sounds,
} from "./groove";
import { Icon } from "./icons";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { GridChoice, paceOf, percent, Switch } from "./Controls";
import { byCategory, Shelf } from "./Shelf";
import type { Grid } from "./snippet";
import { follow } from "./span";
import { useZoom, ZoomBar, ZoomButtons, type Zooming } from "./Zoom";

type Open = {
  groove: Groove;
  file: Sample | null;
  /** There are changes that haven't been saved. */
  touched: boolean;
};

const UNDOS = 60;
export type Making = ReturnType<typeof useGroove>;

/** Keeps what's being made while other pages are showing, and until next time. */
export function useGroove(say: (text: string) => void, onAsk: (question: Question) => void) {
  const [open, setOpen] = useState<Open>({ groove: EMPTY, file: null, touched: false });
  const latest = useRef(open);
  latest.current = open;
  const [ready, setReady] = useState(false);
  const past = useRef<{ all: Groove[]; what: string }>({ all: [], what: "" });
  /** Plays or stops it. */
  const playKey = useRef<(() => void) | null>(null);
  /** Counts the grooves that were started or opened, so what was slow to load doesn't go in the wrong one. */
  const which = useRef(0);

  useEffect(() => {
    engine
      .studioLast()
      .then((last) => {
        const { groove, file, touched } = (last ?? {}) as Partial<Open>;
        const kept = read(groove);
        if (kept) setOpen({ groove: { ...kept, song: groove!.song, sample: groove!.sample }, file: file ?? null, touched: !!touched });
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => engine.keepStudio(open).catch((e) => say(String(e))), 100);
    return () => clearTimeout(timer);
  }, [open, ready, say]);

  const start = (groove: Groove, file: Sample | null) => {
    which.current++;
    past.current = { all: [], what: "" };
    void engine.playStudio(null);
    setOpen({ groove, file, touched: false });
  };
  /** Asks first if there are changes that would be lost. */
  const careful = (act: () => void) => {
    if (!latest.current.touched || (latest.current.groove.clips.length === 0 && !latest.current.file)) return act();
    onAsk({ title: "Leave this groove without saving?", text: "Your changes to it will be lost.", yes: "Leave it", act });
  };
  return {
    ...open,
    latest,
    playKey,
    which,
    /** Changes with the same `what` are undone together. */
    change: useCallback((groove: Groove, what = "") => {
      const { all, what: before } = past.current;
      if (what === "" || what !== before) past.current = { all: [...all, latest.current.groove].slice(-UNDOS), what };
      latest.current = { ...latest.current, groove, touched: true };
      setOpen(latest.current);
    }, []),
    canUndo: past.current.all.length > 0,
    undo: () => {
      const before = past.current.all.at(-1);
      if (!before) return;
      past.current = { all: past.current.all.slice(0, -1), what: "" };
      latest.current = { ...latest.current, groove: before, touched: true };
      setOpen(latest.current);
    },
    startNew: () => careful(() => start(EMPTY, null)),
    openFile: (file: Sample, made: Sample[]) =>
      careful(() => {
        const mine = ++which.current;
        engine.openGroove(file.path).then(
          (text) => {
            if (which.current !== mine) return;
            let groove: Groove | null = null;
            try {
              groove = read(JSON.parse(text), made);
            } catch {
              // said below
            }
            if (groove) start(groove, file);
            else say(`${file.name} couldn’t be read.`);
          },
          (e) => say(`${e}.`),
        );
      }),
    /** It was saved. By now it may have been changed again. */
    saved: (was: Groove, file: Sample) => setOpen((o) => ({ ...o, file, touched: o.groove !== was })),
    /** It was made into a song or a sample. */
    finished: (what: "song" | "sample", file: Sample) => setOpen((o) => ({ ...o, groove: { ...o.groove, [what]: file } })),
    forget: (path: string) => setOpen((o) => (o.file?.path === path ? { ...o, file: null, touched: true } : o)),
  };
}

type Props = {
  making: Making;
  grid: Grid;
  onGrid: (grid: Grid) => void;
  onEdit: (sample: Sample) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  say: (text: string) => void;
};

/** The height of the bar numbers, and of each track. */
const RULER = 24;
const LANE = 56;
/** The longest a sample can be, in seconds. */
const MOST_SAMPLE = 120;

export function Studio({ making, grid, onGrid, onEdit, onMenu, onAsk, say }: Props) {
  const { groove, file, change, undo, latest, which } = making;
  const { active } = useAreas();
  const { bpm, tracks, clips } = groove;
  const step = stepOf(grid);
  const [made, setMade] = useState<Sample[] | null>(null);
  const [sounds, setSounds] = useState<Sounds>({});
  const [chosen, setChosen] = useState<number | null>(null);
  /** Where it starts from, in beats. */
  const [from, setFrom] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState<"groove" | "song" | "sample" | null>(null);
  const [names, setNames] = useState<Sample[]>([]);
  const fail = useCallback((e: unknown) => say(`${e}.`), [say]);
  const nameOf = (path: string) => path.split(/[\\/]/).at(-1)!.replace(/\.\w+$/, "");

  // ---- The samples ----

  const asked = useRef(new Map<string, Promise<Sounds[string]>>());
  const learn = useCallback((path: string) => {
    let asking = asked.current.get(path);
    if (!asking) {
      asking = engine.studioSound(path).catch(() => null);
      asked.current.set(path, asking);
      void asking.then((sound) => setSounds((all) => ({ ...all, [path]: sound })));
    }
    return asking;
  }, []);
  useEffect(() => clips.forEach((c) => void learn(c.path)), [clips, learn]);
  useEffect(() => {
    engine.samples().then((all) => setMade(all.made), fail);
    void engine.samplerReady(true);
    return () => {
      void engine.samplerReady(false);
      void engine.stopSample();
      void engine.restStudio();
    };
  }, [fail]);

  // ---- Playing it ----

  /** What to play, once every sample in it is known. */
  const planned = useCallback(async () => {
    const paths = latest.current.groove.clips.map((c) => c.path);
    const found = await Promise.all(paths.map(learn));
    return planOf(latest.current.groove, Object.fromEntries(paths.map((path, i) => [path, found[i]])));
  }, [latest, learn]);
  const gone = useRef(false);
  const line = useRef({ sent: "", last: Promise.resolve() });
  /** Sends the latest, one at a time, or an earlier one could arrive last. */
  const send = useCallback(() => {
    const queue = line.current;
    queue.last = queue.last.catch(() => {}).then(async () => {
      const plan = await planned();
      if (gone.current) return;
      const text = JSON.stringify(plan);
      if (text === queue.sent) return;
      queue.sent = "";
      await engine.setStudio(plan);
      queue.sent = text;
    });
    return queue.last;
  }, [planned]);
  useEffect(() => {
    const timer = setTimeout(() => send().catch(fail), 150);
    return () => clearTimeout(timer);
  }, [groove, send, fail]);
  const turn = useRef(0);
  const play = (at: number) => {
    const mine = ++turn.current;
    setStarting(true);
    void engine.stopSample();
    send()
      .then(() => (turn.current === mine ? engine.playStudio((at * 60) / latest.current.groove.bpm) : undefined))
      .catch(fail)
      .finally(() => setTimeout(() => turn.current === mine && setStarting(false), 150));
  };
  const stop = () => {
    turn.current++;
    setStarting(false);
    void engine.playStudio(null);
  };
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true; // one that's still loading mustn't play now
      turn.current++;
    };
  }, []);
  const on = playing || starting;
  const begin = from < beatsLong(groove) ? from : 0;
  useEffect(() => {
    const press = () => (on ? stop() : play(begin));
    making.playKey.current = press;
    return () => void (making.playKey.current === press && (making.playKey.current = null));
  });

  // ---- Where things are on the screen ----

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, []);
  const [dragging, setDragging] = useState(false);
  const shown = useRef(0);
  if (!dragging) shown.current = beatsShown(groove);
  const total = shown.current;
  const zooming = useZoom(box, total, 2, dragging);
  const { view } = zooming;
  const long = view.to - view.from;
  const across = (beat: number) => ((beat - view.from) / long) * 100;
  const wide = width / long; // pixels to a beat
  /** The track and beat under the mouse. */
  const under = ({ x, y }: Point) => {
    const { left, top, right } = box.current!.getBoundingClientRect();
    const track = Math.floor((y - top - RULER) / LANE);
    return x < left || x > right || track < 0 || track >= tracks.length ? null : { track, beat: view.from + ((x - left) / width) * long };
  };

  // ---- Changing it ----

  const add = (sample: Sample, track: number, at: number) => {
    const mine = which.current;
    if (clips.length >= MOST_CLIPS) return say("There’s no room for any more.");
    void learn(sample.path).then((sound) => {
      if (which.current !== mine) return;
      if (!sound) return say(`${sample.name} couldn’t be opened.`);
      const { groove, id } = addClip(latest.current.groove, sample.path, sound, track, at);
      change(groove);
      setChosen(id);
    });
  };
  /** On to the end of the first empty track, or of the one with room soonest. */
  const addAnywhere = (sample: Sample) => {
    const ends = tracks.map((_, i) => clips.reduce((most, c) => (c.track === i ? Math.max(most, c.at + c.long) : most), 0));
    const track = ends.indexOf(Math.min(...ends));
    add(sample, track, snapTo(ends[track], step));
  };
  const again = (id: number) => {
    const next = repeat(groove, id);
    if (!next) return say("There’s no room for another one.");
    change(next.groove);
    setChosen(next.id);
  };
  const remove = (id: number) => (change({ ...groove, clips: clips.filter((c) => c.id !== id) }), setChosen(null));

  const drag = useRef<{ what: "move" | "end"; x: number; y: number; pace: number; by: number; first: Clip; moving: boolean; changed: boolean; key: string } | null>(null);
  const down = (e: PointerEvent, clip: Clip, what: "move" | "end") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setChosen(clip.id);
    drag.current = { what, x: e.clientX, y: e.clientY, pace: paceOf(e), by: 0, first: clip, moving: false, changed: false, key: `drag ${Date.now()}` };
  };
  const moving = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return;
    if (!d.moving) setDragging((d.moving = true));
    const now = latest.current.groove;
    const clip = now.clips.find((c) => c.id === d.first.id);
    if (!clip) return;
    const pace = paceOf(e);
    if (pace !== d.pace) Object.assign(d, { pace, by: 0, first: clip });
    d.by += ((e.clientX - d.x) / width) * long * pace;
    d.x = e.clientX;
    // Going slowly, it can go anywhere.
    const snap = (beat: number) => snapTo(beat, pace === 1 ? step : 0);
    const { top } = box.current!.getBoundingClientRect();
    const next =
      d.what === "end"
        ? place(now, clip, { long: Math.max(snap(d.first.at + d.first.long + d.by) - clip.at, step || SHORTEST / 4) })
        : place(now, clip, { at: snap(d.first.at + d.by), track: pace === 1 ? Math.floor((e.clientY - top - RULER) / LANE) : clip.track });
    if (next.at !== clip.at || next.long !== clip.long || next.track !== clip.track) {
      d.changed = true;
      change(changeClip(now, clip.id, () => next), d.key);
    }
  };
  const drop = (undone = false) => {
    if (undone && drag.current?.changed) undo();
    drag.current = null;
    setDragging(false);
  };

  const clip = clips.find((c) => c.id === chosen);
  const keys = useRef((_: KeyboardEvent) => {});
  keys.current = (e) => {
    if (e.key === "Escape" && drag.current) return drop(true);
    const busy = active !== "studio" || (e.target as Element).closest?.("input, textarea, select, dialog, .divider") || document.querySelector("dialog[open], .menu, .player[inert]");
    if (busy || drag.current || e.defaultPrevented || e.altKey || e.metaKey) return;
    const key = e.key.toLowerCase();
    const done = () => (e.preventDefault(), true);
    if (e.ctrlKey && key === "z") return void (done() && undo());
    if (!clip) return;
    if (e.ctrlKey && key === "d") return void (done() && again(clip.id));
    if (key === "delete") return void (done() && remove(clip.id));
    const along = { arrowleft: -1, arrowright: 1 }[key];
    const down = { arrowup: -1, arrowdown: 1 }[key];
    if (!along && !down) return;
    done();
    const small = e.ctrlKey ? 0.01 : e.shiftKey ? 0.0625 : 0;
    // A key goes from line to line, wherever it is between them.
    const at = !along ? clip.at : small || !step ? clip.at + along * (small || 0.0625) : along > 0 ? (Math.floor(clip.at / step + 0.001) + 1) * step : (Math.ceil(clip.at / step - 0.001) - 1) * step;
    const next = place(groove, clip, { at, track: clip.track + (down ?? 0) });
    if (next.at !== clip.at || next.track !== clip.track) change(changeClip(groove, clip.id, () => next), `keys ${clip.id}`);
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const clipMenu = (clip: Clip, x: number, y: number) => {
    setChosen(clip.id);
    const sample = made?.find((m) => m.path === clip.path);
    const sound = sounds[clip.path];
    onMenu({
      x, y,
      items: [
        { name: "Another one after it", keys: "Ctrl+D", act: () => again(clip.id) },
        ...(sound?.bpm
          ? [{ name: "Follow the tempo", on: clip.fit, act: () => change(changeClip(groove, clip.id, (c) => place(groove, { ...c, fit: !c.fit }, { long: fitOf(sound, bpm, !c.fit).every }))) }]
          : []),
        ...(made?.length ? [{ name: "Swap the sample…", act: () => onMenu({ x, y, items: byCategory(made, (s) => change(changeClip(groove, clip.id, (c) => ({ ...c, path: s.path })))) }) }] : []),
        ...(sample ? [{ name: "Open it in the sampler", act: () => onEdit(sample) }] : []),
        "line",
        { name: "Take it off", keys: "Delete", danger: true, act: () => remove(clip.id) },
      ],
    });
  };
  const laneMenu = (track: number, beat: number, x: number, y: number) =>
    made?.length
      ? onMenu({ x, y, items: [{ name: "Put here", heading: true }, ...byCategory(made, (s) => add(s, track, step ? Math.floor(beat / step + 0.001) * step : beat))] })
      : say("There are no samples yet. Grab one first, and save it.");
  const setTrack = (i: number, part: Partial<Groove["tracks"][number]>, what?: string) => change({ ...groove, tracks: tracks.map((t, n) => (n === i ? { ...t, ...part } : t)) }, what);

  /** A sample being dragged in, and where it would go. */
  const [ghost, setGhost] = useState<{ path: string; track: number; at: number } | null>(null);
  const ghostSound = ghost && sounds[ghost.path];

  // ---- Files ----

  const files = (e: { currentTarget: Element }) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    const at = { x: left, y: bottom + 4 };
    engine.grooves().then((all) => {
      if (all.length === 0) return say("None are saved yet.");
      onMenu({
        ...at,
        items: [
          ...byCategory(all, (g) => making.openFile(g, made ?? [])),
          "line",
          {
            name: "Delete one…",
            danger: true,
            act: () =>
              onMenu({
                ...at,
                items: byCategory(all, (g) =>
                  onAsk({
                    title: `Delete ${g.name}?`,
                    text: "It goes to the Recycle Bin. Songs and samples you made from it stay.",
                    yes: "Delete",
                    act: () => engine.deleteGroove(g.path).then(() => making.forget(g.path), fail),
                  }),
                ),
              }),
          },
        ],
      });
    }, fail);
  };
  const askSave = (what: NonNullable<typeof saving>) => engine.grooves().then((all) => (setNames(all), setSaving(what)), fail);
  const save = async (name: string, category: string, _by: string, replace: boolean) => {
    if (saving === "groove") {
      const path = await engine.saveGroove(category, name, write(groove), replace ? (file?.path ?? null) : null);
      making.saved(groove, { path, name, category });
      return say(`Saved ${name}.`);
    }
    const song = saving === "song";
    const old = replace ? groove[song ? "song" : "sample"] : undefined;
    const path = await engine.finishGroove(await planned(), song, category, name, old?.path ?? null);
    making.finished(song ? "song" : "sample", { path, name, category });
    if (!song) {
      asked.current.delete(path); // it may have taken the place of one that's known
      line.current.sent = "";
      void learn(path).then(() => send().catch(fail));
      void engine.samples().then((all) => setMade(all.made), fail);
    }
    say(song ? `${name} is in your library now, ready to be mixed.` : `${name} is in My samples now.`);
  };
  const finish = (e: { currentTarget: Element }) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    onMenu({
      x: left, y: bottom + 4,
      items: [
        { name: "Make it a song in the library…", act: () => askSave("song") },
        { name: "Make it a sample…", act: () => (secondsLong(groove) > MOST_SAMPLE ? say("That’s too long for a sample, which can be up to 2 minutes. You can still make it a song.") : askSave("sample")) },
      ],
    });
  };
  const saveFile = saving === "groove" ? file : saving && (groove[saving] ?? null);

  const end = beatsLong(groove);
  const every = [1, 2, 4, 8, 16, 32].find((n) => n * BAR * wide >= 34) ?? 64;
  // The lighter lines are left out when they'd be too close together.
  const lines = [
    { every: BAR, colour: "color-mix(in srgb,var(--top) 28%,transparent)" },
    { every: 1, colour: "color-mix(in srgb,var(--top) 12%,transparent)" },
    { every: step < 1 ? step : 0, colour: "color-mix(in srgb,var(--top) 6%,transparent)" },
  ].filter((l) => l.every * wide >= 7);
  const gridStyle: CSSProperties = {
    backgroundImage: lines.map((l) => `linear-gradient(90deg,${l.colour} 1px,transparent 1px)`).join(),
    backgroundSize: lines.map((l) => `${l.every * wide}px 100%`).join(),
    backgroundPosition: lines.map(() => `${-view.from * wide}px 0`).join(),
  };
  return (
    <section {...useArea("studio", "songs online studio")}>
      <div className="heading">
        <h2 className="showing">
          <span>{file?.name ?? "Studio"}</span>
          {making.touched && (clips.length > 0 || file) && <small>Not saved</small>}
        </h2>
        <span className="files">
          <button className="box" onClick={making.startNew}>
            New
          </button>
          <button className="box" onClick={files}>
            Open…
          </button>
          <button className="box" disabled={clips.length === 0 && !file} onClick={() => askSave("groove")}>
            Save…
          </button>
          <button className="box main" disabled={clips.length === 0} onClick={finish}>
            Finish…
          </button>
        </span>
        <Grow area="studio" />
      </div>
      <div className="scroll">
        <div className="tools">
          <button className="box main" disabled={clips.length === 0 && !on} onClick={() => (on ? stop() : play(begin))}>
            <Icon name={on ? "stop" : "play"} />
            {on ? "Stop" : "Play"}
            <SpaceKey plays="groove" />
          </button>
          <Switch name="Loop" hint="Go round and round" on={groove.looped} onFlip={() => change({ ...groove, looped: !groove.looped })} />
          <Tempo bpm={bpm} least={slowest(groove)} onChange={(bpm) => change({ ...groove, bpm }, "tempo")} />
          <label className="flip" title="What samples catch on when they’re moved. Hold Shift or Ctrl to move them freely">
            Snap to <GridChoice name="What samples snap to" value={grid} onChange={onGrid} />
          </label>
          <button aria-label="Undo" disabled={!making.canUndo} title="Undo (Ctrl+Z)" onClick={undo}>
            <Icon name="undo" />
          </button>
        </div>
        <div className="timeline">
          <div className="trackHeads" style={{ paddingTop: RULER }}>
            {tracks.map(({ volume, muted }, i) => (
              <div
                key={i}
                style={{ height: LANE }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const used = clips.some((c) => c.track === i);
                  onMenu({ x: e.clientX, y: e.clientY, items: [{ name: used ? "Take this track away, with what’s on it" : "Take this track away", danger: true, act: () => tracks.length > 1 && change(dropTrack(groove, i)) }] });
                }}
              >
                <b>{i + 1}</b>
                <button aria-label={`Mute track ${i + 1}`} title={muted ? "Let it be heard" : "Mute"} aria-pressed={muted} onClick={() => setTrack(i, { muted: !muted })}>
                  <Icon name={muted ? "muted" : "sound"} />
                </button>
                <input
                  type="range"
                  max={1.5}
                  step={0.05}
                  value={volume}
                  aria-label={`Volume of track ${i + 1}`}
                  title={`Volume ${percent(volume)}. A double-click puts it back`}
                  style={{ "--level": `${(volume / 1.5) * 100}%` } as CSSProperties}
                  onChange={(e) => setTrack(i, { volume: Number(e.target.value) }, `volume ${i}`)}
                  onDoubleClick={() => setTrack(i, { volume: 1 })}
                />
              </div>
            ))}
          </div>
          <div className={dragging ? "lanes moving" : "lanes"} ref={box} style={{ height: RULER + LANE * tracks.length }} onPointerMove={moving} onPointerUp={() => drop()} onPointerCancel={() => drop(true)}>
            <div
              className="ruler"
              style={{ height: RULER }}
              title="Click to choose where to play from"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const { left } = e.currentTarget.getBoundingClientRect();
                const beat = Math.max(0, snapTo(view.from + ((e.clientX - left) / width) * long, step));
                setFrom(beat < end ? beat : 0);
                if (on) play(beat < end ? beat : 0);
              }}
            >
              {Array.from({ length: Math.ceil(total / BAR / every) }, (_, i) => i * every)
                .filter((bar) => bar * BAR >= view.from - every * BAR && bar * BAR < view.to)
                .map((bar) => (
                  <span key={bar} style={{ left: `${across(bar * BAR)}%` }}>
                    {bar + 1}
                  </span>
                ))}
            </div>
            {tracks.map(({ muted }, i) => (
              <div
                key={i}
                className={["lane", muted && "hushed", ghost?.track === i && "over"].filter(Boolean).join(" ")}
                style={{ height: LANE, ...gridStyle }}
                onPointerDown={() => setChosen(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const spot = under({ x: e.clientX, y: e.clientY });
                  if (spot) laneMenu(i, spot.beat, e.clientX, e.clientY);
                }}
              />
            ))}
            <div className="after" style={{ left: `${Math.max(0, across(end))}%`, top: RULER }} title="It finishes here" />
            {clips.map((clip) => {
              const [left, right] = [across(clip.at), across(clip.at + clip.long)];
              if (right < 0 || left > 100) return null;
              const sound = sounds[clip.path];
              const name = nameOf(clip.path);
              return (
                <button
                  key={clip.id}
                  className={["clip", clip.id === chosen && "chosen", tracks[clip.track]?.muted && "hushed", sound === null && "lost"].filter(Boolean).join(" ")}
                  style={{ left: `${left}%`, width: `${right - left}%`, top: RULER + clip.track * LANE + 3, height: LANE - 6 }}
                  aria-label={`${name}, track ${clip.track + 1}, bar ${Math.floor(clip.at / BAR) + 1}`}
                  title={sound === null ? "The file isn’t there. Right-click to swap it for another" : `${name}. Drag to move it, or its right edge to make it longer or shorter. Right-click for more`}
                  onPointerDown={(e) => down(e, clip, "move")}
                  onFocus={() => setChosen(clip.id)}
                  onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), clipMenu(clip, e.clientX, e.clientY))}
                >
                  {sound && <Wave clip={clip} picture={sound.picture} {...fitOf(sound, bpm, clip.fit)} />}
                  <span className="name" style={{ marginLeft: `${Math.max(0, (-left / 100) * width)}px` }}>
                    {sound === null ? `${name} isn’t there` : name}
                  </span>
                  <i className="tail" onPointerDown={(e) => down(e, clip, "end")} />
                </button>
              );
            })}
            {ghost && <div className="clip ghost" style={{ left: `${across(ghost.at)}%`, width: `${((ghostSound ? fitOf(ghostSound, clips.length ? bpm : (ghostSound.bpm ?? bpm), true).every : BAR) / long) * 100}%`, top: RULER + ghost.track * LANE + 3, height: LANE - 6 }} />}
            <i className="start" style={{ left: `${across(begin)}%` }} hidden={across(begin) < 0 || across(begin) > 100} />
            <Head bpm={bpm} total={total} zooming={zooming} onPlaying={setPlaying} />
            {clips.length === 0 && !ghost && <p className="tip">Drag a sample here from below. The first one sets the tempo.</p>}
          </div>
          <ZoomButtons zooming={zooming} at={clip && clip.at + clip.long / 2} />
          <div className="along">
            <ZoomBar zooming={zooming} total={total} />
          </div>
        </div>
        {tracks.length < MOST_TRACKS && (
          <button className="addTrack" onClick={() => change({ ...groove, tracks: [...tracks, { volume: 1, muted: false }] })}>
            <Icon name="plus" />
            Add a track
          </button>
        )}
        <div className="padHead">
          <h3>My samples</h3>
        </div>
        {made?.length === 0 && <p className="muted">None yet. Press Grab at the top when you hear something good, then cut it and save it in the sampler. You can also put your own sounds in the My Samples folder.</p>}
        <Shelf
          made={made ?? []}
          hint="Click to hear it, or drag it on to a track"
          onPick={(sample) => (on && stop(), engine.hearSample(sample.path).catch(fail))}
          onCarry={(sample, at) => {
            if (!sample) return setGhost(null);
            void learn(sample.path);
            const spot = under(at);
            setGhost(spot && { path: sample.path, track: spot.track, at: snapTo(spot.beat, step) });
          }}
          onDrop={(sample, at) => {
            const spot = under(at);
            if (spot) add(sample, spot.track, snapTo(spot.beat, step));
          }}
          onMenu={(e, sample) =>
            onMenu({
              x: e.clientX, y: e.clientY,
              items: [
                { name: "Hear it", act: () => engine.hearSample(sample.path).catch(fail) },
                { name: "Put it on a track", act: () => addAnywhere(sample) },
                { name: "Open it in the sampler", act: () => onEdit(sample) },
              ],
            })
          }
        />
      </div>
      {saving && (
        <SaveBox
          title={{ groove: "Save this groove", song: "Make it a song", sample: "Make it a sample" }[saving]}
          file={saveFile}
          categories={(saving === "sample" ? (made ?? []) : names).concat(saveFile ?? []).map((m) => m.category).filter(Boolean)}
          suggested={saving === "sample" ? ["Drums", "Loops", "Voices", "Sounds"] : ["Beats", "Grooves", "Ideas"]}
          remember={saving === "sample" ? "sampleCategory" : "grooveCategory"}
          newName={() => randomName([...names, ...(made ?? [])].map((m) => m.name))}
          onSave={save}
          onClose={() => setSaving(null)}
        />
      )}
    </section>
  );
}

/** The sound in a clip, as many times as it goes round. */
function Wave({ clip, picture, own, every }: { clip: Clip; picture: number[]; own: number; every: number }) {
  const columns = picture.length / 2;
  const path = useMemo(() => Array.from({ length: columns }, (_, i) => `M${i + 0.5} ${255 - picture[2 * i + 1]}V${256 - picture[2 * i]}`).join(""), [picture, columns]);
  const times = Math.min(200, Math.ceil(clip.long / every - 0.001));
  return (
    <svg viewBox={`0 0 ${clip.long} 256`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: times }, (_, i) => (
        <g key={i} transform={`translate(${i * every})`}>
          {i > 0 && <path className="round" d="M0 0V256" />}
          <path d={path} transform={`scale(${Math.min(own, every) / columns} 1)`} />
        </g>
      ))}
    </svg>
  );
}

/** Shows where it has got to, by itself, so the rest needn't be drawn again each time. */
function Head({ bpm, total, zooming, onPlaying }: { bpm: number; total: number; zooming: Zooming; onPlaying: (on: boolean) => void }) {
  const [beat, setBeat] = useState(-1);
  const latest = useRef({ bpm, total, zooming, onPlaying, beat: -1 });
  Object.assign(latest.current, { bpm, total, zooming, onPlaying });
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      engine.studioPlace().then(
        (seconds) => {
          const l = latest.current;
          const now = seconds < 0 ? -1 : (seconds * l.bpm) / 60;
          if (now === l.beat) return;
          if (now < 0 !== l.beat < 0) l.onPlaying(now >= 0);
          const before = l.beat;
          if (now >= 0 && before >= 0) l.zooming.change((view, total) => follow(view, total, before, now));
          l.beat = now;
          setBeat(now);
        },
        () => {},
      );
    }, 50);
    return () => clearInterval(timer);
  }, []);
  const { from, to } = zooming.view;
  return beat >= from && beat <= to ? <div className="head" style={{ left: `${((beat - from) / (to - from)) * 100}%` }} /> : null;
}

/** The tempo can be typed, or stepped up and down. */
function Tempo({ bpm, least, onChange }: { bpm: number; least: number; onChange: (bpm: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const set = (to: number) => onChange(Math.max(least, Math.min(FASTEST, Math.round(to))));
  const keep = () => {
    if (text !== null && Number(text) > 0 && Number(text) !== bpm) set(Number(text));
    setText(null);
  };
  return (
    <span className="tempo" role="group" aria-label="Tempo">
      Tempo
      <button className="box" aria-label="Slower" disabled={bpm <= least} title={bpm <= least && least > SLOWEST ? "Any slower and it would be longer than 5 minutes" : undefined} onClick={() => set(bpm - 1)}>
        <Icon name="minus" />
      </button>
      <input
        className="naming"
        inputMode="numeric"
        aria-label="Beats a minute"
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
      BPM
    </span>
  );
}
