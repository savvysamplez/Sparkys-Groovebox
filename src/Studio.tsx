// The studio: laying samples out on tracks to make something new.

import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { ActionId } from "./actions";
import { randomName } from "./create";
import { engine, type Cut, type Sample } from "./engine";
import { colourNow, paint, useColours } from "./coloured";
import { Catching, Grow, SpaceKey, useArea } from "./Area";
import { saveFirst, useCarried, type Carried, type Point, type Spot } from "./Drag";
import {
  addClip, BAR, beatsLong, beatsShown, catchOn, changeClip, coveredBy, dropTrack, edgesOf, EMPTY, FASTEST, fitOf, freeSpot, insideOf, linesBetween, loopOf, loopPart, MOST_CLIPS, MOST_TRACKS, moveAll, NAME, nextStep, paste, place, placeName, planOf, read, refit, repeat, secondsLong,
  SHORTEST, split, slowest, SLOWEST, snapTo, soundKey, stepOf, STEPS, trimStart, withTrack, write,
  type Catch, type Clip, type Groove, type Sounds, type Step,
} from "./groove";
import { Icon } from "./icons";
import { goBack, goOn, noPast, remember } from "./past";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { paceOf, percent, Switch } from "./Controls";
import { byCategory, Shelf } from "./Shelf";
import { useDoes } from "./shortcuts";
import { follow } from "./span";
import { tip } from "./Tip";
import { useZoom, ZoomBar, ZoomButtons, type Zooming } from "./Zoom";

type Open = {
  groove: Groove;
  file: Sample | null;
  /** There are changes that haven't been saved. */
  touched: boolean;
};

const UNDOS = 60;
export type Making = ReturnType<typeof useGroove>;

/** Keeps what's being made while other pages are showing, and until next time. Only the window that has
 * the studio may, which is what `mine` says, or one would undo what the other did. */
export function useGroove(mine: boolean, say: (text: string) => void, onAsk: (question: Question) => void) {
  const [open, setOpen] = useState<Open>({ groove: EMPTY, file: null, touched: false });
  const latest = useRef(open);
  latest.current = open;
  const [ready, setReady] = useState(false);
  const past = useRef(noPast<Groove>());
  /** The clips that were copied, and the groove they came from. */
  const copied = useRef<{ clips: Clip[]; bpm: number; of: number } | null>(null);
  /** Plays or stops it. */
  const playKey = useRef<(() => void) | null>(null);
  /** Counts the grooves that were started or opened, so what was slow to load doesn't go in the wrong one. */
  const which = useRef(0);

  useEffect(() => {
    if (!mine) return;
    let over = false;
    engine
      .studioLast()
      .then((last) => {
        if (over) return;
        const { groove, file, touched } = (last ?? {}) as Partial<Open>;
        const kept = read(groove);
        if (kept) setOpen({ groove: { ...kept, song: groove!.song, sample: groove!.sample }, file: file ?? null, touched: !!touched });
      })
      .catch(() => {})
      .finally(() => over || setReady(true));
    return () => {
      over = true;
      which.current++;
      past.current = noPast();
      setReady(false);
    };
  }, [mine]);
  useEffect(() => {
    if (!mine || !ready) return;
    const timer = setTimeout(() => engine.keepStudio(open).catch((e) => say(String(e))), 100);
    return () => clearTimeout(timer);
  }, [open, mine, ready, say]);

  const start = (groove: Groove, file: Sample | null) => {
    which.current++;
    past.current = noPast();
    void engine.playStudio(null);
    setOpen({ groove, file, touched: false });
  };
  /** Asks first if there are changes that would be lost. */
  const careful = (act: () => void) => {
    if (!latest.current.touched || (latest.current.groove.clips.length === 0 && !latest.current.file)) return act();
    onAsk({ title: "Leave this groove without saving?", text: "Your changes to it will be lost.", yes: "Leave it", act });
  };
  const step = (to: ReturnType<typeof goBack<Groove>>) => {
    if (!to) return;
    past.current = to.past;
    latest.current = { ...latest.current, groove: to.now, touched: true };
    setOpen(latest.current);
  };
  /** Changes with the same `what` are undone together. */
  const change = useCallback((groove: Groove, what = "") => {
    past.current = remember(past.current, latest.current.groove, what, UNDOS);
    latest.current = { ...latest.current, groove, touched: true };
    setOpen(latest.current);
  }, []);
  /** Adds a sample, or a piece of one, whether or not the studio is showing. With no spot it goes at the end
   * of a track. Gives back the clip it's in. */
  const put = async ({ name, sample, cut, note }: Carried, spot: Spot | null, step: number, learning?: Promise<Sounds[string]>) => {
    const { path } = sample!;
    const mine = which.current;
    const sound = await (learning ?? engine.studioSound(path, cut).catch(() => null));
    if (which.current !== mine) return null;
    const now = latest.current.groove;
    if (!sound) return (say(`${name} couldn’t be opened.`), null);
    if (now.clips.length >= MOST_CLIPS) return (say("There’s no room for any more."), null);
    const { track, at } = spot ?? freeSpot(now, step);
    const added = addClip(now, path, sound, track, at, cut);
    change(added.groove);
    if (note) say(note);
    return added.groove.clips.at(-1)!;
  };
  return {
    ...open,
    change,
    put,
    copied,
    /** Saves it now, before another window takes over. */
    keep: async () => void (mine && ready && (await engine.keepStudio(latest.current))),
    latest,
    playKey,
    which,
    canUndo: past.current.all.length > 0,
    canRedo: past.current.ahead.length > 0,
    undo: () => step(goBack(past.current, latest.current.groove)),
    redo: () => step(goOn(past.current, latest.current.groove)),
    /** Undoes what was never finished, so it can't be brought back. */
    letGo: () => step(goBack(past.current, latest.current.groove, false)),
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
  grid: Step;
  onGrid: (grid: Step) => void;
  /** Whether samples catch on each other's edges as well. */
  edges: boolean;
  onEdges: (edges: boolean) => void;
  onEdit: (sample: Sample) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  say: (text: string) => void;
};

/** The height of the bar numbers, and of each track. */
const RULER = 36;
const LANE = 74;
/** The space for a new track, under them all. */
const FRESH = 40;
/** The gap around a sample, and how much of what's under one shows below it. */
const GAP = 3;
const UNDER = 13;
const TALL = LANE - 2 * GAP;
/** How close a sample has to come to the edge of another to catch on it, in pixels. */
const NEAR = 8;
/** The longest a sample can be, in seconds. */
const MOST_SAMPLE = 120;

export function Studio({ making, grid, onGrid, edges, onEdges, onEdit, onMenu, onAsk, say }: Props) {
  const { groove, file, change, undo, redo, latest, which, copied } = making;
  const { bpm, tracks, clips } = groove;
  const step = stepOf(grid);
  const [made, setMade] = useState<Sample[] | null>(null);
  const [sounds, setSounds] = useState<Sounds>({});
  /** The samples that are picked. The last one is what works on one at a time. */
  const [picked, setPicked] = useState<number[]>([]);
  /** Where it starts from, in beats. */
  const [from, setFrom] = useState(0);
  /** The line where a click on the tracks was, which is where to split or paste. `of` is the groove it's in. */
  const [clicked, setClicked] = useState<{ track: number; beat: number; of: number } | null>(null);
  const here = clicked && clicked.of === which.current && clicked.track < tracks.length ? clicked : null;
  const pointTo = (track: number, beat: number) => setClicked({ track, beat, of: which.current });
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState<"groove" | "song" | "sample" | null>(null);
  const [names, setNames] = useState<Sample[]>([]);
  const opened = which.current;
  useEffect(() => setPicked([]), [opened]); // the numbers mean others in another groove
  const fail = useCallback((e: unknown) => say(`${e}.`), [say]);
  const nameOf = (path: string) => path.split(/[\\/]/).at(-1)!.replace(/\.\w+$/, "");

  // ---- The samples ----

  const asked = useRef(new Map<string, { path: string; cut?: Cut; asking: Promise<Sounds[string]> }>());
  const learn = useCallback(({ path, cut }: { path: string; cut?: Cut }) => {
    const key = soundKey({ path, cut });
    const known = asked.current.get(key);
    if (known) return known.asking;
    const asking = engine.studioSound(path, cut).catch(() => null);
    asked.current.set(key, { path, cut, asking });
    void asking.then((sound) => asked.current.get(key)?.asking === asking && setSounds((all) => ({ ...all, [key]: sound })));
    return asking;
  }, []);
  useEffect(() => clips.forEach((c) => void learn(c)), [clips, learn]);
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
    const { groove } = latest.current; // all from the same one, as it can change while they load
    const { clips } = groove;
    const found = await Promise.all(clips.map(learn));
    return planOf(groove, Object.fromEntries(clips.map((c, i) => [soundKey(c), found[i]])));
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
  // The sampler may be in another window, and save one or take one away while this is showing.
  useEffect(() => {
    const stop = listen<string>("samples", ({ payload: path }) => {
      engine.samples().then((all) => setMade(all.made), fail);
      // The pieces of it are different now too.
      const old = [...asked.current].filter(([, sound]) => sound.path === path);
      if (old.length === 0) return;
      old.forEach(([key]) => asked.current.delete(key));
      line.current.sent = "";
      void Promise.all(old.map(([, sound]) => learn(sound))).then(() => send().catch(fail));
    });
    return () => void stop.then((off) => off());
  }, [learn, send, fail]);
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
  const [dragging, setDragging] = useState<"move" | "start" | "end" | null>(null);
  const shown = useRef(0);
  if (!dragging) shown.current = beatsShown(groove);
  const total = shown.current;
  const zooming = useZoom(box, total, 2, !!dragging);
  const { view } = zooming;
  const long = view.to - view.from;
  const across = (beat: number) => ((beat - view.from) / long) * 100;
  const wide = width / long; // pixels to a beat
  const beatAt = (x: number) => view.from + ((x - box.current!.getBoundingClientRect().left) / width) * long;
  const room = tracks.length < MOST_TRACKS;
  /** The track and beat under the mouse. Below the last track it's a new one, if there's room for that. */
  const under = ({ x, y }: Point) => {
    const { left, top, right, bottom } = box.current!.getBoundingClientRect();
    const track = Math.min(Math.floor((y - top - RULER) / LANE), tracks.length);
    return x < left || x > right || y >= bottom || track < 0 || (track === tracks.length && !room) ? null : { track, beat: beatAt(x) };
  };
  /** What things land on. `moving` are those that are being moved, and with `free` they go anywhere. */
  const catches = (free: boolean, moving: number[] = [], all = clips): Catch => (free ? { step: 0 } : { step, ...(edges && { edges: edgesOf(all, moving), near: NEAR / wide }) });

  // ---- Changing it ----

  /** With no spot, it goes at the end of a track. */
  const add = (what: Carried, spot: Spot | null) => void making.put(what, spot, step, learn({ path: what.sample!.path, cut: what.cut })).then((clip) => clip && setPicked([clip.id]));
  const carriedOf = (sample: Sample): Carried => ({ name: sample.name, sample });
  const again = () => {
    const next = repeat(groove, picked);
    if (!next) return say("There’s no room for another one.");
    change(next.groove);
    setPicked(next.ids);
  };
  const splitAt = (clip: Clip, beat: number) => {
    if (clips.length >= MOST_CLIPS) return say("There’s no room for any more.");
    const next = split(groove, clip.id, beat);
    if (!next) return say("Click on a sample where you want to split it first.");
    change(next.groove);
    setPicked([next.id]);
    pointTo(clip.track, beat);
  };
  /** Copies them, and gets ready to paste them straight after. */
  const copy = () => {
    copied.current = { clips: mine, bpm, of: which.current };
    pointTo(Math.min(...mine.map((c) => c.track)), Math.max(...mine.map((c) => c.at + c.long)));
  };
  const cutOut = () => {
    copy();
    pointTo(Math.min(...mine.map((c) => c.track)), Math.min(...mine.map((c) => c.at)));
    remove();
  };
  const pasteAt = (track: number, at: number) => {
    const from = copied.current;
    if (!from) return say("Copy a sample on a track first.");
    // The first one in a new groove brings its tempo along.
    const into = clips.length === 0 && from.of !== which.current ? { ...groove, bpm: from.bpm } : groove;
    const next = paste(into, from.clips, track, at);
    if (!next) return say("There’s no room for it.");
    change(next.groove);
    setPicked(next.ids);
    const put = next.groove.clips.filter((c) => next.ids.includes(c.id));
    pointTo(Math.min(...put.map((c) => c.track)), Math.max(...put.map((c) => c.at + c.long)));
  };
  const remove = () => (change({ ...groove, clips: clips.filter((c) => !picked.includes(c.id)) }), setPicked([]));

  /** `base` is how it all was when this began, and each move is worked out from that. */
  type Dragged = { pointer: number; what: "move" | "start" | "end"; x: number; y: number; pace: number; by: number; base: Groove; first: Clip; ids: number[]; moving: boolean; /** What it last made of the groove. */ made?: Groove; key: string };
  const drag = useRef<Dragged | null>(null);
  const down = (e: PointerEvent, clip: Clip, what: Dragged["what"]) => {
    if (e.button !== 0 || (drag.current && drag.current.pointer !== e.pointerId)) return; // a second finger
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const together = what === "move" && picked.includes(clip.id);
    // With Shift it may be to pick one more, which is only known once it's let go of.
    if (!together && !e.shiftKey) setPicked([clip.id]);
    drag.current = { pointer: e.pointerId, what, x: e.clientX, y: e.clientY, pace: paceOf(e), by: 0, base: groove, first: clip, ids: together ? picked : [clip.id], moving: false, key: `drag ${Date.now()}` };
  };
  const moving = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return;
    if (!d.moving) {
      d.moving = true;
      setDragging(d.what);
      setPicked(d.ids);
    }
    const now = latest.current.groove;
    const clip = now.clips.find((c) => c.id === d.first.id);
    if (!clip) return;
    const pace = paceOf(e);
    // It goes on from here at another pace, or when something else has changed, such as a sample that was slow to come.
    if (pace !== d.pace || now !== (d.made ?? d.base)) Object.assign(d, { pace, by: 0, base: now, first: clip, made: now === d.made ? now : undefined });
    d.by += ((e.clientX - d.x) / width) * long * pace;
    d.x = e.clientX;
    const { base, first, ids } = d;
    // Going slowly, it can go anywhere.
    const on = catches(pace !== 1, ids, base.clips);
    const last = first.at + first.long;
    let next: Groove;
    if (d.what === "move") {
      const lane = Math.floor((e.clientY - box.current!.getBoundingClientRect().top - RULER) / LANE);
      const track = pace === 1 ? Math.max(0, Math.min(lane, base.tracks.length - (base.tracks.length < MOST_TRACKS ? 0 : 1))) : clip.track;
      next = moveAll(withTrack(base, track), ids, catchOn(first.at + d.by, { ...on, long: first.long }) - first.at, track - first.track);
    } else {
      const least = on.step || SHORTEST / 4;
      const to = catchOn((d.what === "end" ? last : first.at) + d.by, on);
      next = changeClip(base, first.id, () => (d.what === "end" ? place(base, first, { long: to > first.at + 0.001 ? to - first.at : least }) : trimStart(first, to < last - 0.001 ? to : Math.max(first.at, on.step ? (Math.ceil(last / on.step - 0.001) - 1) * on.step : last - least))));
    }
    const after = next.clips.find((c) => c.id === clip.id)!;
    if (after.at !== clip.at || after.long !== clip.long || after.track !== clip.track) {
      d.made = next;
      change(next, d.key);
    }
  };
  const drop = (undone = false, shift = false) => {
    const d = drag.current;
    if (undone && d?.made && d.made === latest.current.groove) making.letGo();
    if (d && !undone && !d.moving && d.what === "move") {
      const { id } = d.first;
      if (shift) setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
      else {
        // It was only clicked, so the line goes there.
        setPicked([id]);
        const beat = beatAt(d.x);
        pointTo(d.first.track, insideOf(d.first, beat, d.pace === 1 ? step : 0) ?? beat);
      }
    }
    drag.current = null;
    setDragging(null);
  };

  // ---- The part that goes round ----

  const end = beatsLong(groove);
  const part = loopOf(groove);
  const [loopFrom, loopTo] = part ?? [0, end];
  type Looping = { what: "from" | "to" | "all" | "new"; x: number; at: number; part: [number, number]; moving: boolean; made?: Groove; key: string };
  const looping = useRef<Looping | null>(null);
  const [loopMoving, setLoopMoving] = useState(false);
  const loopDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const on = (e.target as HTMLElement).dataset.loop as Looping["what"] | undefined;
    // While all of it goes round there's nowhere to move it to, so a new part can be drawn there.
    looping.current = { what: on === "all" && !part ? "new" : (on ?? "new"), x: e.clientX, at: beatAt(e.clientX), part: [loopFrom, loopTo], moving: false, key: `loop ${Date.now()}` };
  };
  const loopMove = (e: PointerEvent) => {
    const l = looping.current;
    if (!l || (!l.moving && Math.abs(e.clientX - l.x) < 4)) return;
    if (!l.moving) setLoopMoving((l.moving = true));
    const on = catches(paceOf(e) !== 1);
    const least = Math.max(on.step, SHORTEST);
    const by = beatAt(e.clientX) - l.at;
    const [a, b] = l.part;
    let to: [number, number] = [catchOn(l.at, on), catchOn(l.at + by, on)];
    if (l.what === "from") to = [Math.min(catchOn(a + by, on), b - least), b];
    if (l.what === "to") to = [a, Math.max(catchOn(b + by, on), a + least)];
    if (l.what === "all") {
      const at = Math.max(0, Math.min(end - (b - a), catchOn(a + by, { ...on, long: b - a })));
      to = [at, at + b - a];
    }
    const now = latest.current.groove;
    if (l.what === "new" && Math.abs(to[1] - to[0]) < SHORTEST) {
      // Back where it began, so there's no new part after all.
      if (l.made === now) making.letGo();
      l.made = undefined;
      return;
    }
    const next = loopPart(now, ...to);
    if (next.looped === now.looped && loopOf(next)?.join() === loopOf(now)?.join()) return;
    l.made = next;
    change(next, l.key);
  };
  const loopUp = (undone = false) => {
    const l = looping.current;
    looping.current = null;
    setLoopMoving(false);
    if (!l) return;
    if (undone) return void (l.made && l.made === latest.current.groove && making.letGo());
    if (!l.moving) return playFrom(l.x);
    // It plays from the start of the part, unless the user chose somewhere in it.
    const now = loopOf(latest.current.groove);
    if (now && (begin < now[0] || begin >= now[1])) setFrom(now[0]);
  };
  const loopAll = () => {
    const { loop, ...rest } = groove;
    if (loop) change(rest);
  };
  /** The numbers along the top were clicked. */
  const playFrom = (x: number) => {
    const beat = Math.max(0, snapTo(beatAt(x), step));
    setFrom(beat < end ? beat : 0);
    if (here) pointTo(here.track, beat); // so that pasting goes there too
    if (on) play(beat < end ? beat : 0);
  };

  const soundOf = (clip: Clip) => sounds[soundKey(clip)];
  const mine = clips.filter((c) => picked.includes(c.id));
  const clip = clips.find((c) => c.id === picked.at(-1)) ?? mine.at(-1);
  /** Moves what's picked along by `small` beats or to the next line, or to another track. */
  const shift = (along: number, small = 0, down = 0) => {
    if (!clip) return;
    // A key goes from line to line, wherever it is between them.
    const at = !along ? clip.at : small || !step ? clip.at + along * (small || 0.0625) : along > 0 ? (Math.floor(clip.at / step + 0.001) + 1) * step : (Math.ceil(clip.at / step - 0.001) - 1) * step;
    const next = moveAll(groove, picked, at - clip.at, down);
    if (next !== groove) change(next, `keys ${picked.join()}`);
  };
  const setFit = (clip: Clip, sound: NonNullable<Sounds[string]>) => change(changeClip(groove, clip.id, (c) => refit(groove, c, sound)));
  const addTrack = () => room && change(withTrack(groove, tracks.length));
  /** What it snapped to before that was turned off. */
  const lastGrid = useRef<Step>("beats");
  if (grid !== "off") lastGrid.current = grid;
  const buttons = { open: useRef<HTMLButtonElement>(null), finish: useRef<HTMLButtonElement>(null) };
  const does: Partial<Record<ActionId, () => void>> = {
    undo,
    redo,
    cutOut: () => clip && cutOut(),
    copy: () => clip && copy(),
    pickAll: () => setPicked(clips.map((c) => c.id)),
    paste: () => pasteAt(here?.track ?? copied.current?.clips[0].track ?? 0, here?.beat ?? begin),
    split: () => {
      // At the line, or where it plays from if that's in the chosen one instead.
      const at = [here?.track === clip?.track ? here?.beat : undefined, begin].find((beat) => clip && beat !== undefined && beat > clip.at && beat < clip.at + clip.long);
      if (clip && at !== undefined) splitAt(clip, at);
      else say("Click on a sample where you want to split it first.");
    },
    save: () => (clips.length > 0 || file) && askSave("groove"),
    loop: () => change({ ...groove, looped: !groove.looped }),
    snap: () => onGrid(grid === "off" ? lastGrid.current : "off"),
    finer: () => onGrid(nextStep(grid, 1)),
    wider: () => onGrid(nextStep(grid, -1)),
    left: () => shift(-1),
    right: () => shift(1),
    leftSlow: () => shift(-1, 0.0625),
    rightSlow: () => shift(1, 0.0625),
    leftSlower: () => shift(-1, 0.01),
    rightSlower: () => shift(1, 0.01),
    up: () => shift(0, 0, -1),
    down: () => shift(0, 0, 1),
    zoomIn: () => zooming.zoom(2, clip && clip.at + clip.long / 2),
    zoomOut: () => zooming.zoom(0.5, clip && clip.at + clip.long / 2),
    zoomAll: zooming.all,
    again: () => clip && again(),
    remove: () => clip && remove(),
    follow: () => clip && soundOf(clip)?.bpm && setFit(clip, soundOf(clip)!),
    edit: () => {
      const sample = clip && made?.find((m) => m.path === clip.path);
      if (sample) onEdit(sample);
      else say("Choose a sample on a track first.");
    },
    muteTrack: () => (clip ? setTrack(clip.track, { muted: !tracks[clip.track].muted }) : say("Choose a sample first, and this mutes the track it’s on.")),
    addTrack,
    begin: () => (setFrom(0), on && play(0)),
    fresh: making.startNew,
    open: () => buttons.open.current && files(buttons.open.current),
    finish: () => clips.length > 0 && buttons.finish.current && finish(buttons.finish.current),
  };
  /** For a menu, which is still open once what was picked has changed. */
  const latestDoes = useRef(does);
  latestDoes.current = does;
  useDoes("studio", drag.current || looping.current ? {} : does);
  // Esc puts back what's being dragged.
  const letGo = useRef(() => {});
  letGo.current = () => (drag.current ? drop(true) : loopUp(true));
  useEffect(() => {
    const listen = (e: KeyboardEvent) => void (e.key === "Escape" && letGo.current());
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const clipMenu = (clip: Clip, x: number, y: number) => {
    const several = picked.length > 1 && picked.includes(clip.id);
    if (!several) setPicked([clip.id]); // what's in the menu is for this one
    const sample = made?.find((m) => m.path === clip.path);
    const sound = soundOf(clip);
    const at = insideOf(clip, under({ x, y })?.beat ?? clip.at, step);
    onMenu({
      x, y,
      items: [
        { name: "Split here", does: "split", off: at === null, act: () => at !== null && splitAt(clip, at) },
        { name: "Cut", does: "cutOut", act: () => latestDoes.current.cutOut?.() },
        { name: "Copy", does: "copy", act: () => latestDoes.current.copy?.() },
        { name: several ? "The same again after them" : "Another one after it", does: "again", act: () => latestDoes.current.again?.() },
        ...(sound?.bpm
          ? [{ name: "Follow the tempo", on: clip.fit, does: "follow" as const, act: () => setFit(clip, sound) }]
          : []),
        ...(made?.length ? [{ name: "Swap the sample…", act: () => onMenu({ x, y, items: byCategory(made, (s) => change(changeClip(groove, clip.id, (c) => ({ ...c, path: s.path, cut: undefined })))) }) }] : []),
        ...(sample ? [{ name: "Open it in the sampler", does: "edit" as const, act: () => onEdit(sample) }] : []),
        "line",
        { name: "Colour", tones: { on: colourNow(clip.path), pick: (tone) => paint(clip.path, tone) } },
        "line",
        { name: several ? "Take them off" : "Take it off", does: "remove", danger: true, act: () => latestDoes.current.remove?.() },
      ],
    });
  };
  const laneMenu = (track: number, beat: number, x: number, y: number) => {
    const at = step ? Math.floor(beat / step + 0.001) * step : beat;
    const items: MenuAt["items"] = [
      ...(copied.current ? [{ name: "Paste here", does: "paste" as const, act: () => pasteAt(track, at) }] : []),
      ...(made?.length ? [{ name: "Put here", heading: true }, ...byCategory(made, (s) => add(carriedOf(s), { track, at }))] : []),
    ];
    if (items.length > 0) onMenu({ x, y, items });
    else say("There are no samples yet. Grab one first, and save it.");
  };
  const setTrack = (i: number, part: Partial<Groove["tracks"][number]>, what?: string) => change({ ...groove, tracks: tracks.map((t, n) => (n === i ? { ...t, ...part } : t)) }, what);

  /** A sample being dragged in, and where it would go. */
  const [ghost, setGhost] = useState<(Spot & { path?: string; cut?: Cut }) | null>(null);
  /** What a sample will be once it's here. The first one brings its own tempo. */
  const fitIn = ({ path, cut }: { path?: string; cut?: Cut }, { track, at }: Spot) => {
    const sound = path && sounds[soundKey({ path, cut })];
    if (!sound) return null;
    const then = addClip(groove, path, sound, track, at, cut).groove;
    return { sound, clip: then.clips.at(-1)!, ...fitOf(sound, then.bpm, true) };
  };
  const ghostFit = ghost && fitIn(ghost, ghost);
  const ghostAt = ghostFit?.clip.at ?? ghost?.at ?? 0;
  const spotAt = (point: Point, what: Carried): Spot | null => {
    const spot = under(point);
    return spot && { track: spot.track, at: Math.max(0, catchOn(spot.beat, { ...catches(!!what.free), long: fitIn({ path: what.sample?.path, cut: what.cut }, { track: 0, at: 0 })?.every })) };
  };
  const carry = (what: Carried | null, at: Point) => {
    const spot = what && spotAt(at, what);
    const sound = what?.sample && { path: what.sample.path, cut: what.cut };
    if (sound) void learn(sound);
    setGhost(spot && { ...spot, ...sound });
  };
  const dropAt = (what: Carried, at: Point) => {
    const spot = spotAt(at, what);
    if (!spot) return;
    if (what.unsaved) saveFirst(spot);
    else add(what, spot);
  };
  const carried = useCarried({ takes: (what) => !!(what.sample || what.unsaved), onCarry: carry, onDrop: dropAt });

  // ---- Files ----

  const files = (button: Element) => {
    const { left, bottom } = button.getBoundingClientRect();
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
    say(song ? `${name} is in your library now, ready to be mixed.` : `${name} is in My samples now.`);
  };
  const finish = (button: Element) => {
    const { left, bottom } = button.getBoundingClientRect();
    onMenu({
      x: left, y: bottom + 4,
      items: [
        { name: "Make it a song in the library…", act: () => askSave("song") },
        { name: "Make it a sample…", act: () => (secondsLong(groove) > MOST_SAMPLE ? say("That’s too long for a sample, which can be up to 2 minutes. You can still make it a song.") : askSave("sample")) },
      ],
    });
  };
  const saveFile = saving === "groove" ? file : saving && (groove[saving] ?? null);

  const every = [1, 2, 4, 8, 16, 32].find((n) => n * BAR * wide >= 34) ?? 64;
  // The lighter lines are left out when they'd be too close together.
  const lines = [
    { every: BAR, colour: "color-mix(in srgb,var(--top) 28%,transparent)" },
    { every: 1, colour: "color-mix(in srgb,var(--top) 12%,transparent)" },
    { every: linesBetween(step, wide, 7), colour: "color-mix(in srgb,var(--top) 6%,transparent)" },
  ].filter((l) => l.every * wide >= 6.99);
  const gridStyle: CSSProperties = {
    backgroundImage: lines.map((l) => `linear-gradient(90deg,${l.colour} 1px,transparent 1px)`).join(),
    backgroundSize: lines.map((l) => `${l.every * wide}px 100%`).join(),
    backgroundPosition: lines.map(() => `${-view.from * wide}px 0`).join(),
  };
  const colour = useColours([...(made ?? []), ...clips].map((s) => s.path));
  /** What each one lies over, with the number it has in `clips`. */
  const covers = useMemo(() => clips.map((_, i) => coveredBy(clips, i)), [clips]);
  /** They're drawn in the order they were made, as moving one about on the page would let go of it. */
  const drawn = useMemo(() => clips.map((clip, i) => ({ clip, i })).sort((a, b) => a.clip.id - b.clip.id), [clips]);
  const topOf = (track: number) => RULER + track * LANE + GAP;
  const spanOf = (from: number, to: number) => ({ left: `${across(from)}%`, width: `${((to - from) / long) * 100}%` });
  const showing = (from: number, to: number) => to >= view.from && from <= view.to;
  /** Where what's being dragged is, to see it on the numbers before letting go. */
  const mark = (ghost && { track: ghost.track, at: ghostAt }) ?? (dragging && clip ? { track: clip.track, at: dragging === "end" ? clip.at + clip.long : clip.at } : null);
  const held = dragging && dragging !== "move" ? clip : undefined;
  const heldFit = held && soundOf(held) && fitOf(soundOf(held)!, bpm, held.fit);
  const heldLong = held && heldFit ? Math.ceil(((held.skip ?? 0) + held.long) / heldFit.every - 0.001) * heldFit.every : 0;
  const snapMenu = (button: Element) => {
    const { left, bottom } = button.getBoundingClientRect();
    onMenu({ x: left, y: bottom + 4, items: [...STEPS.map(([s, , name]) => ({ name, on: grid === s, act: () => onGrid(s) })), "line", { name: "Sample edges too", on: edges, act: () => onEdges(!edges) }] });
  };
  return (
    <section {...useArea("studio", "songs online studio")}>
      <div className="heading">
        <h2 className="showing">
          <span>{file?.name ?? "Studio"}</span>
          {making.touched && (clips.length > 0 || file) && <small>Not saved</small>}
        </h2>
        <Catching />
        <span className="files">
          <button className="box" onClick={making.startNew}>
            New
          </button>
          <button className="box" ref={buttons.open} onClick={(e) => files(e.currentTarget)}>
            Open…
          </button>
          <button className="box" disabled={clips.length === 0 && !file} onClick={() => askSave("groove")}>
            Save…
          </button>
          <button className="box main" ref={buttons.finish} disabled={clips.length === 0} onClick={(e) => finish(e.currentTarget)}>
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
          <Switch name="Loop" hint="Go round and round. Drag the bar over the numbers to choose just a part" on={groove.looped} onFlip={() => change({ ...groove, looped: !groove.looped })} />
          <Tempo bpm={bpm} least={slowest(groove)} onChange={(bpm) => change({ ...groove, bpm }, "tempo")} />
          <span className="flip" title="Where samples can land when they’re dropped or moved. Hold Shift or Ctrl to put them anywhere">
            Snap to
            <button className="box drops" aria-haspopup="menu" aria-label={`Samples snap to: ${STEPS.find(([s]) => s === grid)?.[2]}`} onClick={(e) => snapMenu(e.currentTarget)}>
              {STEPS.find(([s]) => s === grid)?.[2]}
              <Icon name="more" />
            </button>
          </span>
          <button aria-label="Undo" disabled={!making.canUndo} {...tip("Undo", undefined, "undo")} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button className="flipped" aria-label="Redo" disabled={!making.canRedo} {...tip("Redo", "Brings back what was undone", "redo")} onClick={redo}>
            <Icon name="undo" />
          </button>
        </div>
        <div className="timeline">
          <div className="trackHeads" style={{ paddingTop: RULER }}>
            {tracks.map(({ volume, muted, name }, i) => {
              const on = clips.filter((c) => c.track === i);
              const first = on.length > 0 ? on.reduce((a, b) => (b.at < a.at ? b : a)) : null;
              return (
                <div
                  key={i}
                  style={{ height: LANE - 4, ...(first && colour(first.path)) }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onMenu({ x: e.clientX, y: e.clientY, items: [{ name: first ? "Take this track away, with what’s on it" : "Take this track away", danger: true, off: tracks.length === 1, act: () => change(dropTrack(groove, i)) }] });
                  }}
                >
                  <input
                    className="trackName"
                    value={name ?? ""}
                    placeholder={`Track ${i + 1}`}
                    maxLength={NAME}
                    aria-label={`Name of track ${i + 1}`}
                    title="Click to change its name"
                    onChange={(e) => setTrack(i, { name: e.target.value || undefined }, `name ${i}`)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
                  />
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
              );
            })}
            {room && (
              <button className="newTrack" style={{ height: FRESH - 4 }} {...tip("New track", "Or drop a sample beside this", "addTrack")} onClick={addTrack}>
                <Icon name="plus" />
                New track
              </button>
            )}
          </div>
          <div className={dragging || loopMoving ? "lanes moving" : "lanes"} ref={box} style={{ height: RULER + LANE * tracks.length + (room ? FRESH : 0) }} onPointerMove={moving} onPointerUp={(e) => drag.current?.pointer === e.pointerId && drop(false, e.shiftKey)} onPointerCancel={(e) => drag.current?.pointer === e.pointerId && drop(true)}>
            <div className="ruler" style={{ height: RULER }} title="Click to choose where to play from" onPointerDown={(e) => e.button === 0 && playFrom(e.clientX)}>
              <div
                className={["looper", groove.looped && "on", part && "part"].filter(Boolean).join(" ")}
                title={part ? "Only this part goes round. Drag its ends or its middle. Double-click for all of it" : "Drag along here to go round just a part"}
                onPointerDown={loopDown}
                onPointerMove={loopMove}
                onPointerUp={() => loopUp()}
                onPointerCancel={() => loopUp(true)}
                onDoubleClick={loopAll}
              >
                <div data-loop="all" style={spanOf(loopFrom, loopTo)}>
                  <i data-loop="from" />
                  <i data-loop="to" />
                </div>
              </div>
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
                onPointerDown={(e) => {
                  if (!e.shiftKey) setPicked([]);
                  const spot = e.button === 0 && under({ x: e.clientX, y: e.clientY });
                  if (spot) pointTo(i, Math.max(0, snapTo(spot.beat, paceOf(e) === 1 ? step : 0)));
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const spot = under({ x: e.clientX, y: e.clientY });
                  if (spot) laneMenu(i, spot.beat, e.clientX, e.clientY);
                }}
              />
            ))}
            {room && (
              <div
                className={ghost?.track === tracks.length ? "lane fresh over" : "lane fresh"}
                style={{ height: FRESH }}
                onPointerDown={() => setPicked([])}
                onContextMenu={(e) => {
                  e.preventDefault();
                  laneMenu(tracks.length, Math.max(0, beatAt(e.clientX)), e.clientX, e.clientY);
                }}
              >
                {ghost?.track !== tracks.length && <small>Drop a sample here for a new track</small>}
              </div>
            )}
            {part && groove.looped && <div className="looped" style={{ ...spanOf(loopFrom, loopTo), top: RULER }} />}
            <div className="after" style={{ left: `${Math.max(0, across(end))}%`, top: RULER }} title="It finishes here" />
            <div className="clips">
              {covers.flatMap((all, i) => all.filter((c) => showing(c.from, c.to)).map((c) => <i key={`${clips[i].id} ${c.under.id}`} className="covered" style={{ ...colour(c.under.path), ...spanOf(c.from, c.to), top: topOf(clips[i].track) + TALL - UNDER, height: UNDER, zIndex: i + 1 }} />))}
              {drawn.map(({ clip, i }) => {
                // The one being dragged stays, or the mouse would let go of it.
                if (!showing(clip.at, clip.at + clip.long) && drag.current?.first.id !== clip.id) return null;
                const sound = soundOf(clip);
                const name = nameOf(clip.path);
                return (
                  <button
                    key={clip.id}
                    className={["clip", picked.includes(clip.id) && "chosen", tracks[clip.track]?.muted && "hushed", sound === null && "lost", covers[i].length > 0 && "above"].filter(Boolean).join(" ")}
                    style={{ ...colour(clip.path), ...spanOf(clip.at, clip.at + clip.long), top: topOf(clip.track), height: covers[i].length > 0 ? TALL - UNDER : TALL, zIndex: i + 1 }}
                    aria-label={`${name}, track ${clip.track + 1}, bar ${Math.floor(clip.at / BAR) + 1}`}
                    title={sound === null ? "The file isn’t there. Right-click to swap it for another" : `${name}. Drag to move it, or either edge to trim it. Past its end, it goes round again. Shift and a click picks several. Right-click for more`}
                    onPointerDown={(e) => down(e, clip, "move")}
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && !picked.includes(clip.id) && setPicked([clip.id])}
                    onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), clipMenu(clip, e.clientX, e.clientY))}
                  >
                    {sound && <Wave clip={clip} picture={sound.picture} {...fitOf(sound, bpm, clip.fit)} />}
                    <span className="name" style={{ marginLeft: `${Math.max(0, (-across(clip.at) / 100) * width)}px` }}>
                      {sound === null ? `${name} isn’t there` : name}
                    </span>
                    <i className="tail front" onPointerDown={(e) => down(e, clip, "start")} />
                    <i className="tail" onPointerDown={(e) => down(e, clip, "end")} />
                  </button>
                );
              })}
              {held && heldFit && (
                <div className="clip whole" style={{ ...colour(held.path), ...spanOf(held.at - (held.skip ?? 0), held.at - (held.skip ?? 0) + heldLong), top: topOf(held.track), height: TALL }}>
                  <Wave clip={{ ...held, skip: 0, long: heldLong }} picture={soundOf(held)!.picture} {...heldFit} />
                </div>
              )}
            </div>
            {here && across(here.beat) >= 0 && across(here.beat) <= 100 && <i className="here" style={{ left: `${across(here.beat)}%`, top: RULER + here.track * LANE, height: LANE }} />}
            {ghost && (
              <div className="clip ghost" style={{ ...(ghost.path && colour(ghost.path)), ...spanOf(ghostAt, ghostAt + (ghostFit?.clip.long ?? BAR)), top: topOf(ghost.track), height: ghost.track === tracks.length ? FRESH - 2 * GAP : TALL }}>
                {ghostFit && <Wave clip={ghostFit.clip} picture={ghostFit.sound.picture} own={ghostFit.own} every={ghostFit.every} />}
              </div>
            )}
            {mark && showing(mark.at, mark.at) && (
              <>
                <i className="guide" style={{ left: `${across(mark.at)}%` }} />
                <span className={across(mark.at) > 75 ? "says left" : "says"} style={{ left: `${across(mark.at)}%`, top: topOf(mark.track) - 25 }}>
                  {placeName(mark.at)}
                  {ghost?.track === tracks.length && ", on a new track"}
                </span>
              </>
            )}
            <i className="start" style={{ left: `${across(begin)}%` }} hidden={across(begin) < 0 || across(begin) > 100} />
            <Head bpm={bpm} total={total} zooming={zooming} onPlaying={setPlaying} />
            {clips.length === 0 && !ghost && <p className="tip">Drag a sample here from below. The first one sets the tempo.</p>}
          </div>
          <ZoomButtons zooming={zooming} at={clip && clip.at + clip.long / 2} />
          <div className="along">
            <ZoomBar zooming={zooming} total={total} />
          </div>
        </div>
        <div className="padHead">
          <h3>My samples</h3>
        </div>
        {made?.length === 0 && <p className="muted">None yet. Press Grab at the top when you hear something good, then cut it and save it in the sampler. You can also put your own sounds in the My Samples folder.</p>}
        <Shelf
          made={made ?? []}
          hint="Click to hear it, or drag it on to a track"
          onPick={(sample) => (on && stop(), engine.hearSample(sample.path).catch(fail))}
          onMenu={(e, sample) =>
            onMenu({
              x: e.clientX, y: e.clientY,
              items: [
                { name: "Hear it", act: () => engine.hearSample(sample.path).catch(fail) },
                { name: "Put it on a track", act: () => add(carriedOf(sample), null) },
                { name: "Open it in the sampler", act: () => onEdit(sample) },
                { name: "Colour", tones: { on: colourNow(sample.path), pick: (tone) => paint(sample.path, tone) } },
              ],
            })
          }
        />
      </div>
      {carried}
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
  const skip = clip.skip ?? 0;
  const first = Math.floor(skip / every + 0.001);
  const times = Math.min(200, Math.ceil((skip + clip.long) / every - 0.001) - first);
  return (
    <svg viewBox={`${skip} 0 ${clip.long} 256`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: times }, (_, i) => first + i).map((i) => (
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
