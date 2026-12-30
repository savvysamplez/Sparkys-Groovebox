// The studio: laying samples out on tracks to make something new.

import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import type { ActionId } from "./actions";
import { randomName } from "./create";
import { engine, type Cut, type Sample } from "./engine";
import { colourNow, paint, useColours } from "./coloured";
import { Catching, useArea, useAreas } from "./Area";
import { Meter, MuteSolo, Pan, PANEL_NAMES } from "./MixerPanels";
import { deskOf, freshDesk, isEffectOp, nameOfOp, onTrack, silentOf, turn, type Board, type Listening, type Op, type PanelArea } from "./desk";
import { Docks, PANELS, PANEL_SETS, useFarPanels } from "./Docks";
import { saveFirst, useCarried, type Carried, type Point, type Spot } from "./Drag";
import {
  addClip, barOf, BARS, beatsLong, beatsShown, catchOn, changeClip, clock, coveredBy, edgesOf, EMPTY, FASTEST, freeSpot, freshGroove, goRound, insideOf, keepHeights, keepLevels, linesBetween, loopOf, loopPart, MOST_CLIPS, moveAll, NAME, nextStep, paste, place, placeName, planOf, playOf, read, refit, repeat, SAFE, secondsLong,
  SHORTEST, split, slowest, snapTo, soundKey, stepOf, STEPS, trimStart, trimUnder, withBar, withTrack, worthKeeping, write,
  type Catch, type Clip, type Fresh, type Groove, type How, type Sounds, type Step,
} from "./groove";
import { deepOf, dropTracks, endOf, groupUp, isGroup, landing, moveTracks, newTrack, outermost, parentOf, resize, ROOMY, rowAt, rowsOf, SLIM, standsFor, takeApart, takeNext, toneOf, topsOf, colouredBy, type Landing } from "./nest";
import { Icon } from "./icons";
import { asOne, bare, findItem, insertsOf, itemsOf, keepSettings, putItems, readRack, rehoused, runOf, sameWanted, wantedOf, writeRack, type Setting, type Wanted } from "./inserts";
import { EffectNames, EffectsButton, useShown } from "./TrackEffects";
import { finishedOf, movesOf } from "./movers";
import { goBack, goOn, noPast, remember } from "./past";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { ControlsContext, paceOf, percent } from "./Controls";
import type { SettingId, Settings } from "./settings";
import { byCategory, Shelf } from "./Shelf";
import { useDoes } from "./shortcuts";
import { follow, glide } from "./span";
import { shifted, synthPlaces } from "./notes";
import { SynthKeys, useSynthKeys } from "./SynthKeys";
import { tip } from "./Tip";
import { settingsNow, useSettings } from "./using";
import { useZoom, ZoomBar, ZoomButtons, type Zooming } from "./Zoom";

type Open = {
  groove: Groove;
  file: Sample | null;
  /** There are changes that haven't been saved. */
  touched: boolean;
};

/** Such as "2026-12-30 14-58-00", which can be in a file's name. */
const stamp = (now = new Date()) => {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
};
/** A new one, with nothing on it, as it's set in Options. */
const plainGroove = (s: Settings) => freshGroove({ bpm: s.stBpm, tracks: s.stTracks, looped: s.stLoop, bar: s.stBar, desk: freshDesk(s.stA, s.stB) });
/** How samples are when they're added. */
const freshOf = (s: Settings): Fresh => ({ fit: s.stFit, leads: s.stLeads, once: s.stPast === "silence" });
const howOf = (s: Settings, listening?: Listening): How => ({
  rules: { steady: s.stPan === "steady", early: s.stSendsAt === "before", listening },
  both: s.stOver === "both",
  ease: s.stEase,
  ...((s.stClick || s.stCount > 0) && { clicks: { level: s.stClickLevel, always: s.stClick, count: s.stCount } }),
});
/** Moving the studio to another window takes a moment, and what's in it goes along however it's set to open. */
const MOVING = 60_000;

export type Making = ReturnType<typeof useGroove>;

/** Keeps what's being made while other pages are showing, and until next time. Only the window that has
 * the studio may, which is what `mine` says, or one would undo what the other did. New ones start from `base`,
 * if there is one. */
export function useGroove(mine: boolean, base: Sample | null, say: (text: string) => void, onAsk: (question: Question) => void) {
  const [open, setOpen] = useState<Open>({ groove: EMPTY, file: null, touched: false });
  const latest = useRef(open);
  latest.current = open;
  const [ready, setReady] = useState(false);
  const past = useRef(noPast<Groove>());
  /** The clips that were copied, and the groove they came from. */
  const copied = useRef<{ clips: Clip[]; bpm: number; of: number } | null>(null);
  /** Plays or stops it. */
  const playKey = useRef<(() => void) | null>(null);
  const { stBpm, stTracks, stLoop, stBar, stSafe, stA, stB } = useSettings();
  /** What the last safe copy was of, or what was opened or saved since. */
  const safe = useRef<Groove | null>(null);
  const basis = useRef(base);
  basis.current = base;
  /** Counts the grooves that were started or opened, so what was slow to load doesn't go in the wrong one. */
  const which = useRef(0);

  useEffect(() => {
    if (!mine) return;
    let over = false;
    engine
      .studioLast()
      .then((last) => {
        if (over) return;
        const { groove, file, touched, moving = 0 } = (last ?? {}) as Partial<Open> & { moving?: number };
        const kept = read(groove);
        const again = settingsNow().stLast || (touched && kept && worthKeeping(kept)) || Date.now() - moving < MOVING;
        if (!again || !kept) return void beginNew.current();
        safe.current = { ...kept, song: groove!.song, sample: groove!.sample };
        setOpen({ groove: safe.current, file: file ?? null, touched: !!touched });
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

  // One that hasn't been touched goes along when what new ones are like is changed.
  useEffect(() => {
    if (!mine || !ready || base) return;
    setOpen((o) => (o.touched || o.file || worthKeeping(o.groove) ? o : { ...o, groove: plainGroove(settingsNow()) }));
  }, [mine, ready, base, stBpm, stTracks, stLoop, stBar, stA, stB]);
  // Safe copies, for as long as it's being changed.
  useEffect(() => {
    if (!mine || !ready || !stSafe) return;
    let failed = false;
    const timer = setInterval(() => {
      const { groove, file, touched } = latest.current;
      if (!touched || groove === safe.current || !worthKeeping(groove)) return;
      engine.safeGroove(file?.name ?? "New groove", stamp(), write(groove), settingsNow().stSafeMost).then(
        () => ((safe.current = groove), (failed = false)),
        (e) => failed || ((failed = true), say(`A safe copy couldn’t be made. ${e}.`)),
      );
    }, stSafe * 60_000);
    return () => clearInterval(timer);
  }, [mine, ready, stSafe, say]);

  const start = (groove: Groove, file: Sample | null, touched = false) => {
    which.current++;
    past.current = noPast();
    safe.current = groove;
    void engine.playStudio(null);
    setOpen({ groove, file, touched });
  };
  /** Starts a new one, from the user's own if they've chosen one. */
  const beginNew = useRef((_made?: Sample[]) => {});
  beginNew.current = (made = []) => {
    const from = basis.current;
    start(plainGroove(settingsNow()), null);
    if (!from) return;
    const mine = which.current;
    engine.openGroove(from.path).then(
      (text) => {
        if (which.current !== mine || latest.current.touched) return;
        let groove: Groove | null = null;
        try {
          groove = read(JSON.parse(text), made);
        } catch {
          // said below
        }
        if (groove) start(groove, null);
        else say(`${from.name} couldn’t be read, so this one starts empty.`);
      },
      () => say(`${from.name} isn’t there any more, so this one starts empty.`),
    );
  };
  /** Asks first if there are changes that would be lost. */
  const careful = (act: () => void) => {
    const { groove, file, touched } = latest.current;
    if (!touched || (!file && !worthKeeping(groove))) return act();
    onAsk({ title: "Leave this groove without saving?", text: "Your changes to it will be lost.", yes: "Leave it", act });
  };
  const step = (to: ReturnType<typeof goBack<Groove>>) => {
    if (!to) return;
    past.current = to.past;
    const was = keepHeights(to.now, latest.current.groove);
    const groove = settingsNow().stUndoLevels ? was : keepLevels(was, latest.current.groove);
    latest.current = { ...latest.current, groove, touched: true };
    setOpen(latest.current);
  };
  /** Changes with the same `what` are undone together. `level` is one to how loud a track is, which may
   * not be for undoing, and `look` is only to what shows, which never is. */
  const change = useCallback((groove: Groove, what = "", kind: "sound" | "level" | "look" = "sound") => {
    const { stUndos, stUndoLevels } = settingsNow();
    if (kind === "sound" || (kind === "level" && stUndoLevels)) past.current = remember(past.current, latest.current.groove, what, stUndos);
    latest.current = { ...latest.current, groove, touched: true };
    setOpen(latest.current);
  }, []);
  /** What the plugins on the tracks are set to now. What the user did in their windows can be undone, but not what
   * they only say about themselves, which isn't a change to save either. */
  const heard = useCallback((settings: Setting[]) => {
    const { groove } = latest.current;
    const quiet = keepSettings(groove, settings.filter((s) => !s.touched));
    if (quiet !== groove) setOpen((latest.current = { ...latest.current, groove: quiet }));
    const next = keepSettings(quiet, settings.filter((s) => s.touched));
    if (next !== quiet) change(next);
  }, [change]);
  /** Asks them, as what was only just changed may not have been said yet. */
  const settled = useCallback(async () => {
    if (latest.current.groove.tracks.some((t) => t.effects)) heard(await engine.keepInserts().catch(() => []));
    return latest.current.groove;
  }, [heard]);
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
    const settings = settingsNow();
    const added = addClip(now, path, sound, track, at, cut, freshOf(settings));
    const next = settings.stOver === "trim" ? trimUnder(added.groove, [added.id]) : added.groove;
    change(next);
    if (note) say(note);
    return next.clips.find((c) => c.id === added.id)!;
  };
  return {
    ...open,
    change,
    put,
    heard,
    settled,
    copied,
    /** Saves it now, before another window takes over. */
    keep: async () => {
      if (!mine || !ready) return;
      await settled();
      await engine.keepStudio({ ...latest.current, moving: Date.now() });
    },
    latest,
    playKey,
    which,
    canUndo: past.current.all.length > 0,
    canRedo: past.current.ahead.length > 0,
    undo: () => step(goBack(past.current, latest.current.groove)),
    redo: () => step(goOn(past.current, latest.current.groove)),
    /** Undoes what was never finished, so it can't be brought back. */
    letGo: () => step(goBack(past.current, latest.current.groove, false)),
    startNew: (made: Sample[]) => careful(() => beginNew.current(made)),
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
            if (groove && file.category === SAFE) {
              // It's only a copy, so saving asks where it's to go.
              start(groove, null, true);
              say("That’s a safe copy. Save it to keep it.");
            } else if (groove) start(groove, file);
            else say(`${file.name} couldn’t be read.`);
          },
          (e) => say(`${e}.`),
        );
      }),
    /** It was saved. By now it may have been changed again. */
    saved: (was: Groove, file: Sample) => ((safe.current = was), setOpen((o) => ({ ...o, file, touched: o.groove !== was }))),
    /** It was made into a song or a sample. */
    finished: (what: "song" | "sample", file: Sample) => setOpen((o) => ({ ...o, groove: { ...o.groove, [what]: file } })),
    forget: (path: string) => setOpen((o) => (o.file?.path === path ? { ...o, file: null, touched: true } : o)),
  };
}

type Props = {
  making: Making;
  grid: Step;
  onGrid: (grid: Step) => void;
  /** The panels that are in windows of their own. */
  out: PanelArea[];
  /** Whether samples catch on each other's edges as well. */
  edges: boolean;
  onEdges: (edges: boolean) => void;
  /** Changes one of the settings that are on the Options page as well. */
  onSet: <K extends SettingId>(id: K, value: Settings[K]) => void;
  /** The list that finished songs go in as well. */
  list: { id: number; name: string } | null;
  onEdit: (sample: Sample) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  say: (text: string) => void;
};

/** The height of the bar numbers. */
const RULER = 36;
/** What there is to use on a track's name, which can't be dragged by those. */
const HANDS = "button,input,.knob";
/** The space for a new track, under them all. */
const FRESH = 40;
/** The gap around a sample, and how much of what's under one shows below it. */
const GAP = 3;
const UNDER = 13;
/** The longest a sample can be, in seconds. */
const MOST_SAMPLE = 120;

export function Studio({ making, out, grid, onGrid, edges, onEdges, onSet, list, onEdit, onMenu, onAsk, say }: Props) {
  const { groove, file, change, undo, redo, latest, which, copied, heard, settled } = making;
  const { bpm, tracks, clips } = groove;
  const settings = useSettings();
  const { onPop } = useAreas();
  const { stHeight: USUAL, stClick, stClickLevel, stCount, stEase, stOver, stPan, stSendsAt, stDim } = settings;
  const BAR = barOf(groove);
  const step = stepOf(grid, BAR);
  const [made, setMade] = useState<Sample[] | null>(null);
  const [sounds, setSounds] = useState<Sounds>({});
  /** The samples that are picked. The last one is what works on one at a time. */
  const [picked, setClips] = useState<number[]>([]);
  /** The tracks that are picked, by their ids, as they can move. It's either tracks or samples, never both. */
  const [heads, setHeads] = useState<number[]>([]);
  const setPicked = (ids: number[]) => (setClips(ids), setHeads([]));
  const pickTracks = (ids: number[]) => (setClips([]), setHeads(ids));
  /** The ones that show, as those in a folded group don't, and which one each is drawn on. */
  const rows = useMemo(() => rowsOf(tracks), [tracks]);
  const stands = useMemo(() => standsFor(tracks), [tracks]);
  const tops = useMemo(() => topsOf(tracks, rows, USUAL), [tracks, rows, USUAL]);
  const heightOf = (track: number) => tracks[track]?.tall ?? USUAL;
  /** How tall a sample is on its track. */
  const tallOn = (track: number) => heightOf(track) - 2 * GAP;
  const hushed = useMemo(() => silentOf(tracks), [tracks]);
  const rowOf = (track: number) => (track < tracks.length ? rows.indexOf(stands[track]) : rows.length);
  const trackName = (i: number) => tracks[i].name ?? `Track ${i + 1}`;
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

  /** Mono and Dim are only for whoever is listening, so they aren't in the groove. */
  const [listening, setListening] = useState({ mono: false, dim: false });
  const listeningNow = useRef<Listening>({ mono: false, dim: 1 });
  listeningNow.current = { mono: listening.mono, dim: listening.dim ? stDim : 1 };
  /** What to play, once every sample in it is known. */
  const planned = useCallback(async (toHear = true) => {
    const { groove } = latest.current; // all from the same one, as it can change while they load
    const { clips } = groove;
    const found = await Promise.all(clips.map(learn));
    return planOf(groove, Object.fromEntries(clips.map((c, i) => [soundKey(c), found[i]])), howOf(settingsNow(), toHear ? listeningNow.current : undefined));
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
  const before = useRef(groove);
  const soon = useRef(0);
  useEffect(() => {
    const was = before.current;
    before.current = groove;
    const mixing = was.clips === clips && was.bpm === bpm && was.loop === groove.loop && was.looped === groove.looped;
    if (mixing) {
      // The mixer is heard while it's still being turned.
      soon.current ||= window.setTimeout(() => {
        soon.current = 0;
        send().catch(fail);
      }, 40);
      return;
    }
    const timer = setTimeout(() => send().catch(fail), 150);
    return () => clearTimeout(timer);
  }, [groove, clips, bpm, send, fail, stClick, stClickLevel, stCount, stEase, stOver, stPan, stSendsAt, stDim, listening]);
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
  // ---- The user's own plugins on the tracks ----

  const shownOf = useShown();
  const told = useRef<{ sent: Wanted[] | null; last: Promise<unknown> }>({ sent: null, last: Promise.resolve() });
  /** Has the plugins be the ones that are on the tracks now, one time after another. `then` is for once it's been told. */
  const fit = useCallback((then?: () => Promise<unknown>) => {
    const w = told.current;
    const now = wantedOf(latest.current.groove.tracks);
    if (!w.sent || !sameWanted(w.sent, now)) {
      w.sent = now;
      w.last = w.last.catch(() => {}).then(() => engine.setInserts(now));
    }
    if (then) w.last = w.last.catch(() => {}).then(then);
    w.last.catch(fail);
  }, [latest, fail]);
  useEffect(() => fit(), [tracks, fit]);
  // What moves their knobs is told by itself, as it changes with every bit that something is turned.
  const moved = useRef<string | null>(null);
  useEffect(() => {
    const now = movesOf(tracks);
    const text = JSON.stringify(now);
    if (text === moved.current) return;
    moved.current = text;
    engine.setMoves(now).catch(fail);
  }, [tracks, fail]);
  useEffect(() => {
    const stop = listen<Setting>("insert-set", ({ payload }) => heard([payload]));
    return () => {
      told.current.sent = null;
      moved.current = null;
      void stop.then((off) => off());
    };
  }, [heard]);
  /** Turns it off and on again, which has it opened again if it was left out. */
  const tryAgain = (key: number) => {
    const now = wantedOf(latest.current.groove.tracks);
    const id = runOf(latest.current.groove.tracks, key);
    const without = now.map((w) => (w.id === id ? { ...w, effects: w.effects.map((e) => (e.key === key ? { ...e, on: !e.on } : e)) } : w));
    fit(() => engine.setInserts(without).then(() => engine.setInserts(now)));
  };
  const openInsert = (id: number, key: number) => fit(() => engine.openInsert(runOf(latest.current.groove.tracks, key) ?? id, key));
  /** Keeps a track's rack in a file, or one thing in it. */
  const saveRack = async (id: number, key: number | undefined, name: string, old: string | null) => {
    const items = itemsOf((await settled()).tracks.find((t) => t.id === id));
    const one = key === undefined ? undefined : findItem(items, key);
    if (key === undefined ? items.length === 0 : !one) return;
    await engine.saveRack(name, writeRack(one ? [one] : items), old);
    say(`Saved ${name}. It’s under “Saved racks…”.`);
  };
  /** Puts a saved one on a track. If there's something there already, it's a rack inside that one. */
  const useRack = async (id: number, path: string) => {
    const saved = readRack(await engine.openRack(path));
    const name = path.replace(/^.*[\\/]|\.[^.]*$/g, "");
    if (!saved) return say(`${name} couldn’t be read.`);
    const now = latest.current.groove;
    const next = onTrack(now, id, (all) => putItems(all, all.length === 0 ? saved : [asOne(saved, name)]));
    if (next !== now) change(next);
  };
  const [finding, setFinding] = useState(false);
  /** Whether the computer's keys play notes, and the lowest of them. It's always off to start with, as they're shortcuts too. */
  const [keysOn, setKeysOn] = useState(false);
  const [low, setLow] = useState(() => settingsNow().stKeyOctave);
  /** The track whose effects showed last, for when none is picked. */
  const lastShown = useRef(0);

  const goes = useRef(0);
  const play = (at: number) => {
    const mine = ++goes.current;
    setStarting(true);
    void engine.stopSample();
    send()
      .then(() => (goes.current === mine ? engine.playStudio((at * 60) / latest.current.groove.bpm) : undefined))
      .catch(fail)
      .finally(() => setTimeout(() => goes.current === mine && setStarting(false), 150));
  };
  /** The beat it has got to, or -1 while it's stopped. */
  const got = useRef(-1);
  const stop = (stay = settings.stStop === "stay") => {
    goes.current++;
    setStarting(false);
    void engine.playStudio(null);
    if (stay && got.current >= 0) startAt(got.current);
  };
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true; // one that's still loading mustn't play now
      goes.current++;
    };
  }, []);
  const on = playing || starting;
  const wanted = settings.stFrom === "line" && here ? here.beat : from;
  const begin = wanted < beatsLong(groove) ? wanted : 0;
  /** Where it plays from next. The line goes there too if that's what says so. */
  const startAt = (beat: number) => {
    setFrom(beat);
    if (settings.stFrom === "line" && here) pointTo(here.track, beat);
  };
  useEffect(() => {
    const press = () => (on ? stop(settings.stSpace === "pause" || settings.stStop === "stay") : play(begin));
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
  const zooming = useZoom(box, total, 2, !!dragging, settings.stWheel === "scroll");
  const { view } = zooming;
  const long = view.to - view.from;
  const across = (beat: number) => ((beat - view.from) / long) * 100;
  const wide = width / long; // pixels to a beat
  const beatAt = (x: number) => view.from + ((x - box.current!.getBoundingClientRect().left) / width) * long;
  /** The track and beat under the mouse. Below the last track it's a new one. */
  const under = ({ x, y }: Point) => {
    const { left, top, right, bottom } = box.current!.getBoundingClientRect();
    const row = Math.floor(rowAt(tops, y - top - RULER, FRESH));
    const track = rows[row] ?? tracks.length;
    return x < left || x > right || y >= bottom || row < 0 ? null : { track, beat: beatAt(x) };
  };
  /** What things land on. `moving` are those that are being moved, and with `free` they go anywhere. */
  const catches = (free: boolean, moving: number[] = [], all = clips): Catch => (free && settings.stShift ? { step: 0 } : { step, ...(edges && { edges: edgesOf(all, moving), near: settings.stNear / wide }) });
  /** What a click lands on. */
  const lands = (pace: number) => (pace === 1 || !settings.stShift ? step : 0);
  /** Tidies away what these cover, if the user likes that. */
  const tidy = (groove: Groove, ids: number[]) => (stOver === "trim" ? trimUnder(groove, ids) : groove);

  // ---- Changing it ----

  /** With no spot, it goes at the end of a track. */
  const add = (what: Carried, spot: Spot | null) => void making.put(what, spot, step, learn({ path: what.sample!.path, cut: what.cut })).then((clip) => clip && setPicked([clip.id]));
  const carriedOf = (sample: Sample): Carried => ({ name: sample.name, sample });
  const again = () => {
    const next = repeat(groove, picked);
    if (!next) return say("There’s no room for another one.");
    change(tidy(next.groove, next.ids));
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
    change(tidy(next.groove, next.ids));
    setPicked(next.ids);
    if (settings.stPaste === "stay") return pointTo(track, at);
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
      const lane = Math.floor(rowAt(tops, e.clientY - box.current!.getBoundingClientRect().top - RULER, FRESH));
      const shown = rowsOf(base.tracks);
      const track = pace === 1 ? (shown[Math.max(0, lane)] ?? base.tracks.length) : clip.track;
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
    if (d?.moving && !undone && d.made && d.made === latest.current.groove) {
      const next = tidy(d.made, d.ids);
      if (next !== d.made) change(next, d.key);
    }
    if (d && !undone && !d.moving && d.what === "move") {
      const { id } = d.first;
      if (shift) setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
      else {
        // It was only clicked, so the line goes there.
        setPicked([id]);
        const beat = beatAt(d.x);
        pointTo(d.first.track, insideOf(d.first, beat, lands(d.pace)) ?? beat);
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
    if (now && (begin < now[0] || begin >= now[1])) startAt(now[0]);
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
    const next = moveAll(groove, picked, at - clip.at, down && (rows[rowOf(clip.track) + down] ?? clip.track) - clip.track);
    if (next !== groove) change(next, `keys ${picked.join()}`);
  };
  const setFit = (clip: Clip, sound: NonNullable<Sounds[string]>) => change(changeClip(groove, clip.id, (c) => refit(groove, c, sound)));

  // ---- Tracks and groups ----

  const headsNow = tracks.flatMap((t, i) => (heads.includes(t.id!) ? [i] : []));
  /** The tracks that are picked, or those that the picked samples are on. */
  const chosen = headsNow.length > 0 ? headsNow : [...new Set(mine.map((c) => c.track))].sort((a, b) => a - b);
  /** For when tracks move, as the dashed line is on one by its number. */
  const arranged = (next: Groove, pick?: number) => {
    setClicked(null);
    change(next);
    if (pick !== undefined) pickTracks([next.tracks[pick].id!]);
  };
  const addTrack = () => {
    const by = settings.stNew === "next" ? chosen.at(-1) : undefined;
    if (by === undefined) return change(withTrack(groove, tracks.length));
    const to = endOf(tracks, by);
    arranged(newTrack(groove, to, deepOf(tracks[by])), to);
  };
  const groupThem = (which = chosen) => {
    if (which.length === 0) return say("Click on a track’s name first. Ctrl and a click picks several.");
    const next = groupUp(groove, which);
    if (next) arranged(next.groove, next.group);
  };
  const partThem = (which = chosen) => {
    const group = which.find((i) => isGroup(tracks, i)) ?? (which.length > 0 ? parentOf(tracks, which[0]) : null);
    if (group === null) return say("Choose a group first, or something in one.");
    const next = takeApart(groove, group, settings.stApart);
    const lost = insertsOf(tracks[group]).length > 0 && !next.tracks.some((t) => t.id === tracks[group].id);
    arranged(next);
    if (lost) say(`${trackName(group)}’s effects went with it. Undo brings them back.`);
  };
  /** The folder button on a track. With several picked it's for all of them. */
  const folder = (i: number) => {
    if (isGroup(tracks, i)) partThem([i]);
    else if (headsNow.length > 1 && headsNow.includes(i)) groupThem(headsNow);
    else arranged(takeNext(groove, i, settings.stFolder === "empty"), i);
  };
  const fold = (which: number[], folded: boolean) => {
    const next = tracks.map((t, i) => (which.includes(i) && isGroup(tracks, i) && !!t.folded !== folded ? { ...t, folded: folded || undefined } : t));
    if (next.some((t, i) => t !== tracks[i])) change({ ...groove, tracks: next }, "", "look");
  };
  const everyGroup = tracks.flatMap((_, i) => (isGroup(tracks, i) ? [i] : []));
  const takeAway = (which: number[]) => {
    const act = () => (arranged(dropTracks(latest.current.groove, which)), pickTracks([]));
    const tops = outermost(tracks, which);
    const inside = tops.reduce((sum, i) => sum + endOf(tracks, i) - i - 1, 0);
    if (inside === 0 || !settings.stAskGroup) return act();
    onAsk({
      title: tops.length === 1 ? `Take ${trackName(tops[0])} away?` : `Take these ${tops.length} away?`,
      text: `${inside === 1 ? "The track" : `The ${inside} tracks`} inside will go too, with everything on ${inside === 1 ? "it" : "them"}. To keep ${inside === 1 ? "it" : "them"}, take the group apart instead.`,
      yes: "Take it all away", act,
    });
  };
  const muteThem = (which: number[]) => {
    const muted = !tracks[which[0]].muted;
    change({ ...groove, tracks: tracks.map((t, i) => (which.includes(i) ? { ...t, muted } : t)) }, "", "level");
  };
  const soloThem = (which: number[]) => {
    const solo = !tracks[which[0]].solo;
    change(which.reduce((now, i) => turn(now, { do: "strip", id: tracks[i].id!, set: { solo }, ...(solo && settings.stSolo === "one" && i === which[0] && { only: true }) }), groove), "", "level");
  };
  /** Shows the effects on a track, wherever the panel for them is. With `toggle`, it's put away if they're showing already. */
  const showEffects = (id: number, { find = false, toggle = false } = {}) => {
    if (toggle && settings.stInserts && !out.includes("inserts") && shownId === id) return onSet("stInserts", false);
    pickTracks([id]);
    setFinding(find);
    if (out.includes("inserts")) onPop("inserts");
    else if (!settings.stInserts) onSet("stInserts", true);
  };
  const there = (id: number | undefined) => tracks.some((t) => t.id === id);
  /** The track whose effects show: the last one that was picked, or the one that the picked sample is on. */
  const shownId = heads.findLast(there) ?? (clip && tracks[clip.track]?.id) ?? (there(lastShown.current) ? lastShown.current : tracks[0].id!);
  lastShown.current = shownId;
  // The engine makes the most haste for the track they play.
  useEffect(() => {
    if (!keysOn) return;
    engine.playKeys(shownId).catch(fail);
    return () => void engine.playKeys(null);
  }, [keysOn, shownId, fail]);
  /** Shows a panel, or puts it away. One that's in another window comes forward. */
  const panel = (area: PanelArea) => (out.includes(area) ? onPop(area) : onSet(PANEL_SETS[area].show, !settings[PANEL_SETS[area].show]));
  /** Goes from track to track with the keys. */
  const stepTrack = (by: number) => {
    const to = rows[Math.max(0, Math.min(rows.length - 1, rowOf(by < 0 ? headsNow[0] : headsNow.at(-1)!) + by))];
    pickTracks([tracks[to].id!]);
  };
  const [renaming, setRenaming] = useState<number | null>(null);
  const [land, setLand] = useState<Landing | null>(null);
  const headDrag = useRef<{ pointer: number; track: number; x: number; y: number; moving: boolean; again: boolean } | null>(null);
  const headDown = (e: PointerEvent, i: number) => {
    if (e.button !== 0 || headDrag.current || (e.target as Element).closest(HANDS)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = tracks[i].id!;
    const was = heads.includes(id);
    if (e.ctrlKey || e.metaKey) return pickTracks(was ? heads.filter((h) => h !== id) : [...heads, id]);
    if (e.shiftKey && headsNow.length > 0) {
      const from = rowOf(tracks.findIndex((t) => t.id === heads[0]));
      const [a, b] = [Math.min(from, rowOf(i)), Math.max(from, rowOf(i))];
      const others = rows.slice(a, b + 1).map((r) => tracks[r].id!).filter((r) => r !== heads[0]);
      return pickTracks([heads[0], ...others]);
    }
    if (!was) pickTracks([id]);
    headDrag.current = { pointer: e.pointerId, track: i, x: e.clientX, y: e.clientY, moving: false, again: was };
  };
  const headMove = (e: PointerEvent) => {
    const d = headDrag.current;
    if (!d || d.pointer !== e.pointerId || (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return;
    d.moving = true;
    const down = rowAt(tops, e.clientY - box.current!.getBoundingClientRect().top - RULER, FRESH);
    // Going right goes into the group above, and left comes out of it. Under them all is outside every group.
    const deep = down > rows.length + 0.3 ? 0 : deepOf(tracks[d.track]) + 0.5 + (e.clientX - d.x) / 24;
    setLand(landing(tracks, headsNow, down, deep));
  };
  const headUp = (undone = false) => {
    const d = headDrag.current;
    headDrag.current = null;
    setLand(null);
    if (!d || undone) return;
    if (!d.moving) return void (d.again && heads.length > 1 && pickTracks([tracks[d.track].id!]));
    if (!land) return;
    const next = moveTracks(groove, headsNow, land.to, land.deep);
    if (next === groove) return;
    setClicked(null);
    change(next);
  };
  /** The bottom edge of one, being dragged. */
  const edge = useRef<{ pointer: number; y: number; from: number; which: number[]; before: Groove["tracks"] } | null>(null);
  const setHeights = (next: Groove["tracks"]) => change({ ...latest.current.groove, tracks: next }, "", "look");
  /** Which ones go along with the one whose edge it is: them all, or just the ones that are picked with it. */
  const sizes = (e: { ctrlKey: boolean; metaKey: boolean }, i: number) =>
    (settings.stEdge === "all") !== (e.ctrlKey || e.metaKey) ? tracks.map((_, n) => n) : headsNow.includes(i) ? headsNow : [i];
  const edgeDown = (e: PointerEvent, i: number) => {
    e.stopPropagation();
    if (e.button !== 0 || edge.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    edge.current = { pointer: e.pointerId, y: e.clientY, from: heightOf(i), which: sizes(e, i), before: tracks };
  };
  const edgeMove = (e: PointerEvent) => {
    const d = edge.current;
    if (d?.pointer !== e.pointerId || e.clientY === d.y) return;
    setHeights(resize(d.before, d.which, () => d.from + e.clientY - d.y, settings.stEdgeIn));
  };
  const edgeUp = (undone = false) => {
    if (undone && edge.current) setHeights(edge.current.before);
    edge.current = null;
  };
  /** The picked ones, or them all if none are. */
  const grow = (by: number) => setHeights(resize(tracks, headsNow.length > 0 ? headsNow : tracks.map((_, i) => i), (was) => (was ?? USUAL) + by, settings.stEdgeIn));
  const headMenu = (e: { clientX: number; clientY: number }, i: number) => {
    const several = headsNow.length > 1 && headsNow.includes(i);
    if (!headsNow.includes(i)) pickTracks([tracks[i].id!]);
    const which = several ? headsNow : [i];
    const group = isGroup(tracks, i);
    const parent = parentOf(tracks, i);
    onMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { name: several ? "Put these in a group" : "Put it in a group", does: "group", act: () => groupThem(which) },
        ...(group ? [{ name: "Take the group apart", does: "ungroup" as const, act: () => partThem([i]) }] : []),
        ...(parent !== null ? [{ name: `Move out of ${trackName(parent)}`, act: () => arranged(moveTracks(groove, which, endOf(tracks, parent), deepOf(tracks[parent]))) }] : []),
        ...(group ? [{ name: "New track in it", act: () => arranged(newTrack(groove, endOf(tracks, i), deepOf(tracks[i]) + 1)) }] : []),
        ...(everyGroup.length > 0
          ? ["line" as const, ...(group ? [{ name: tracks[i].folded ? "Unfold" : "Fold", act: () => fold([i], !tracks[i].folded) }] : []), { name: "Fold every group", act: () => fold(everyGroup, true) }, { name: "Unfold every group", act: () => fold(everyGroup, false) }]
          : []),
        "line",
        ...(which.some((n) => tracks[n].tall) ? [{ name: "Back to the usual height", act: () => setHeights(resize(tracks, which, () => undefined, settings.stEdgeIn)) }] : []),
        { name: "Effects…", act: () => showEffects(tracks[i].id!) },
        { name: "Change its name", act: () => setRenaming(tracks[i].id!) },
        { name: "Colour", tones: { on: tracks[i].own ? tracks[i].tone : undefined, pick: (tone: number) => change({ ...groove, tracks: tracks.map((t, n) => (which.includes(n) ? { ...t, tone, own: true } : t)) }) } },
        ...(tracks[i].own ? [{ name: parent !== null && settings.stTogether ? "Match its group’s colour" : "Back to its usual colour", act: () => change({ ...groove, tracks: tracks.map(({ own, ...t }, n) => (which.includes(n) || !own ? t : { ...t, own })) }) }] : []),
        "line",
        {
          name: several ? "Take these tracks away" : group ? "Take this group away" : clips.some((c) => c.track === i) ? "Take this track away, with what’s on it" : "Take this track away",
          danger: true, off: tracks.length === 1, act: () => takeAway(which),
        },
      ],
    });
  };
  /** What it snapped to before that was turned off. */
  const lastGrid = useRef<Step>("beats");
  if (grid !== "off") lastGrid.current = grid;
  const buttons = { open: useRef<HTMLButtonElement>(null), finish: useRef<HTMLButtonElement>(null) };
  const does: Partial<Record<ActionId, () => void>> = {
    undo,
    redo,
    cutOut: () => clip && cutOut(),
    copy: () => clip && copy(),
    taller: () => grow(12),
    shorter: () => grow(-12),
    group: () => groupThem(),
    ungroup: () => partThem(),
    pickAll: () => setPicked(clips.map((c) => c.id)),
    paste: () => pasteAt(here?.track ?? copied.current?.clips[0].track ?? 0, here?.beat ?? begin),
    split: () => {
      // At the line, or where it plays from if that's in the chosen one instead.
      const at = [here?.track === clip?.track ? here?.beat : undefined, begin].find((beat) => clip && beat !== undefined && beat > clip.at && beat < clip.at + clip.long);
      if (clip && at !== undefined) splitAt(clip, at);
      else say("Click on a sample where you want to split it first.");
    },
    save: () => (worthKeeping(groove) || file) && askSave("groove"),
    loop: () => change({ ...groove, looped: !groove.looped }),
    snap: () => onGrid(grid === "off" ? lastGrid.current : "off"),
    finer: () => onGrid(nextStep(grid, 1)),
    wider: () => onGrid(nextStep(grid, -1)),
    left: () => (headsNow.length > 0 ? fold(headsNow, true) : shift(-1)),
    right: () => (headsNow.length > 0 ? fold(headsNow, false) : shift(1)),
    leftSlow: () => shift(-1, 0.0625),
    rightSlow: () => shift(1, 0.0625),
    leftSlower: () => shift(-1, 0.01),
    rightSlower: () => shift(1, 0.01),
    up: () => (headsNow.length > 0 ? stepTrack(-1) : shift(0, 0, -1)),
    down: () => (headsNow.length > 0 ? stepTrack(1) : shift(0, 0, 1)),
    zoomIn: () => zooming.zoom(2, clip && clip.at + clip.long / 2),
    zoomOut: () => zooming.zoom(0.5, clip && clip.at + clip.long / 2),
    zoomAll: zooming.all,
    again: () => clip && again(),
    remove: () => (headsNow.length > 0 ? takeAway(headsNow) : clip && remove()),
    follow: () => clip && soundOf(clip)?.bpm && setFit(clip, soundOf(clip)!),
    edit: () => {
      const sample = clip && made?.find((m) => m.path === clip.path);
      if (sample) onEdit(sample);
      else say("Choose a sample on a track first.");
    },
    muteTrack: () => (chosen.length > 0 ? muteThem(chosen) : say("Choose a track first, or a sample that’s on it.")),
    soloTrack: () => (chosen.length > 0 ? soloThem(chosen) : say("Choose a track first, or a sample that’s on it.")),
    mixer: () => panel("mixer"),
    transport: () => panel("transport"),
    master: () => panel("master"),
    inserts: () => panel("inserts"),
    addTrack,
    metronome: () => onSet("stClick", !stClick),
    synthKeys: () => setKeysOn(!keysOn),
    begin: () => (startAt(0), on && play(0)),
    fresh: () => making.startNew(made ?? []),
    open: () => buttons.open.current && files(buttons.open.current),
    finish: () => clips.length > 0 && buttons.finish.current && finish(buttons.finish.current),
  };
  /** For a menu, which is still open once what was picked has changed. */
  const latestDoes = useRef(does);
  latestDoes.current = does;
  useDoes("studio", drag.current || looping.current || land ? {} : does);
  // Esc puts back what's being dragged.
  const letGo = useRef(() => {});
  letGo.current = () => (edge.current ? edgeUp(true) : headDrag.current ? headUp(true) : drag.current ? drop(true) : loopUp(true));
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
        ...(sound ? [{ name: "Go round again past its end", on: !clip.once, act: () => change(changeClip(groove, clip.id, (c) => goRound(groove, c, sound, !!c.once))) }] : []),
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
  const setTrack = (i: number, part: Partial<Groove["tracks"][number]>, what?: string) => change({ ...groove, tracks: tracks.map((t, n) => (n === i ? { ...t, ...part } : t)) }, what, "name" in part ? "sound" : "level");
  const openIt = (path: string) => {
    const sample = made?.find((m) => m.path === path);
    if (sample) onEdit(sample);
    else say("That sample’s file isn’t in My samples.");
  };
  const doubled = (clip: Clip, x: number) => {
    if (settings.stDouble === "sampler") return openIt(clip.path);
    const at = settings.stDouble === "split" ? insideOf(clip, beatAt(x), step) : null;
    if (at !== null) splitAt(clip, at);
  };
  const barMenu = (x: number, y: number) =>
    onMenu({ x, y, items: [{ name: "Beats in a bar", heading: true }, ...BARS.map((n) => ({ name: String(n), on: n === BAR, act: () => n !== BAR && change(withBar(groove, n)) }))] });

  /** A sample being dragged in, and where it would go. */
  const [ghost, setGhost] = useState<(Spot & { path?: string; cut?: Cut }) | null>(null);
  /** What a sample will be once it's here. The first one brings its own tempo. */
  const fitIn = ({ path, cut }: { path?: string; cut?: Cut }, { track, at }: Spot) => {
    const sound = path && sounds[soundKey({ path, cut })];
    if (!sound) return null;
    const then = addClip(groove, path, sound, track, at, cut, freshOf(settings)).groove;
    const clip = then.clips.at(-1)!;
    return { sound, clip, ...playOf(clip, sound, then.bpm) };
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
      const copies = all.filter((g) => g.category === SAFE).reverse();
      onMenu({
        ...at,
        items: [
          ...byCategory(all.filter((g) => g.category !== SAFE), (g) => making.openFile(g, made ?? [])),
          "line",
          ...(copies.length > 0 ? [{ name: "Safe copies…", act: () => onMenu({ ...at, items: byCategory(copies, (g) => making.openFile(g, made ?? [])) }) }] : []),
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
    const groove = await settled();
    if (saving === "groove") {
      const path = await engine.saveGroove(category, name, write(groove), replace ? (file?.path ?? null) : null);
      making.saved(groove, { path, name, category });
      return say(`Saved ${name}.`);
    }
    const song = saving === "song";
    const old = replace ? groove[song ? "song" : "sample"] : undefined;
    const path = await engine.finishGroove(await planned(false), finishedOf(groove.tracks.filter((_, i) => !silentOf(groove.tracks)[i])), song, category, name, old?.path ?? null, { deep: settings.stBits === 24, level: settings.stLevel, ring: settings.stRing }, list?.id ?? null);
    making.finished(song ? "song" : "sample", { path, name, category });
    say(song ? `${name} is in your library${list ? ` and in ${list.name}` : ""} now, ready to be mixed.` : `${name} is in My samples now.`);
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
  const timed = settings.stRuler === "time";
  /** What the numbers along the top say, and where. */
  const second = bpm / 60;
  const apart = timed ? second * ([0.5, 1, 2, 5, 10, 15, 30, 60].find((n) => n * second * wide >= 46) ?? 120) : every * BAR;
  const numbers = Array.from({ length: Math.ceil(total / apart) }, (_, i) => i * apart).filter((at) => at >= view.from - apart && at < view.to);
  const placeOf = (at: number) => (timed ? clock(at / second, true) : placeName(at, BAR));
  // The lighter lines are left out when they'd be too close together.
  const lines = [
    { every: BAR, colour: "color-mix(in srgb,var(--top) 28%,transparent)" },
    { every: 1, colour: "color-mix(in srgb,var(--top) 12%,transparent)" },
    { every: settings.stFiner ? linesBetween(step, wide, 7) : 0, colour: "color-mix(in srgb,var(--top) 6%,transparent)" },
  ].filter((l) => l.every * wide >= 6.99);
  const gridStyle: CSSProperties = {
    backgroundImage: lines.map((l) => `linear-gradient(90deg,${l.colour} 1px,transparent 1px)`).join(),
    backgroundSize: lines.map((l) => `${l.every * wide}px 100%`).join(),
    backgroundPosition: lines.map(() => `${-view.from * wide}px 0`).join(),
  };
  const own = useColours([...(made ?? []), ...clips].map((s) => s.path));
  /** The colour of a track, which is its own if it was given one, or its group's. */
  const trackColour = (track: number): CSSProperties | undefined => {
    const from = colouredBy(tracks, track, settings.stTogether);
    if (tracks[from]?.own || settings.stColour === "track") return { "--mine": `var(--pad${toneOf(tracks, from)})` } as CSSProperties;
    const end = tracks[from] ? endOf(tracks, from) : from + 1;
    const first = clips.filter((c) => c.track >= from && c.track < end).sort((a, b) => a.track - b.track || a.at - b.at)[0];
    return first && own(first.path);
  };
  /** The colour of a sample, or of the track it's on. */
  const colour = (path: string | undefined, track: number): CSSProperties | undefined =>
    settings.stColour === "track" ? trackColour(track) : path === undefined ? undefined : own(path);
  /** What each one lies over, with the number it has in `clips`. */
  const covers = useMemo(() => clips.map((_, i) => coveredBy(clips, i)), [clips]);
  /** They're drawn in the order they were made, as moving one about on the page would let go of it. */
  const drawn = useMemo(() => clips.map((clip, i) => ({ clip, i })).sort((a, b) => a.clip.id - b.clip.id), [clips]);
  const topOf = (track: number) => RULER + tops[rowOf(track)] + GAP;
  const hidden = (track: number) => track < tracks.length && stands[track] !== track;
  const setIn = (deep: number) => Math.min(deep, 6) * settings.stIndent;
  const spanOf = (from: number, to: number) => ({ left: `${across(from)}%`, width: `${((to - from) / long) * 100}%` });
  const showing = (from: number, to: number) => to >= view.from && from <= view.to;
  /** Where what's being dragged is, to see it on the numbers before letting go. */
  const mark = (ghost && { track: ghost.track, at: ghostAt }) ?? (dragging && clip ? { track: clip.track, at: dragging === "end" ? clip.at + clip.long : clip.at } : null);
  const held = dragging && dragging !== "move" ? clip : undefined;
  const heldFit = held && soundOf(held) && playOf(held, soundOf(held)!, bpm);
  const heldLong = held && heldFit ? (held.once ? Math.max(heldFit.own, (held.skip ?? 0) + held.long) : Math.ceil(((held.skip ?? 0) + held.long) / heldFit.every - 0.001) * heldFit.every) : 0;
  const snapMenu = (button: Element) => {
    const { left, bottom } = button.getBoundingClientRect();
    onMenu({ x: left, y: bottom + 4, items: [...STEPS.map(([s, , name]) => ({ name, on: grid === s, act: () => onGrid(s) })), "line", { name: "Sample edges too", on: edges, act: () => onEdges(!edges) }] });
  };

  // ---- The mixer, the transport and the master ----

  /** The last thing that was done for each of the other windows. */
  const [seen, setSeen] = useState<Record<string, number>>({});
  const act = (op: Op, asked = false) => {
    const now = latest.current.groove; // there may be several before this is drawn again
    if (op.do === "mono" || op.do === "dim") return setListening((l) => ({ ...l, [op.do]: !l[op.do] }));
    if (op.do === "show") return onSet(PANEL_SETS[op.area].show, true);
    if (op.do === "finding") return setFinding(op.on);
    if (op.do === "octave") return setLow((low) => shifted(low, op.by));
    if (op.do === "effects") return showEffects(op.id);
    if (op.do === "openEffect") return openInsert(op.id, op.key);
    if (op.do === "tryEffect") return tryAgain(op.key);
    if (op.do === "saveRack") return void saveRack(op.id, op.key, op.name, op.old).catch(fail);
    if (op.do === "useRack") return void useRack(op.id, op.path).catch(fail);
    if (op.do === "bar") return void (op.bar !== barOf(now) && change(withBar(now, op.bar)));
    if (op.do === "pick") return now.tracks.some((t) => t.id === op.id) ? pickTracks(!op.more ? [op.id] : heads.includes(op.id) ? heads.filter((id) => id !== op.id) : [...heads, op.id]) : undefined;
    if (op.do === "key") {
      if (op.id === "go") return play(begin);
      if (op.id === "pause") return stop(true);
      if (op.id === "halt") return on ? stop() : startAt(0);
      if (op.id === "play") return making.playKey.current?.();
      return does[op.id as ActionId]?.();
    }
    const next = turn(now, op.do === "tempo" ? { ...op, bpm: Math.max(slowest(now), Math.min(FASTEST, op.bpm)) } : op);
    if (next === now) return;
    // One that goes somewhere else is closed and opened again there, so it has to say what it's set to first.
    if (!asked && rehoused(now.tracks, next.tracks)) return void settled().then(() => latestAct.current(op, true));
    change(next, nameOfOp(op), ["foldEffect", "page", "chainShown"].includes(op.do) ? "look" : op.do === "tempo" || op.do === "loop" || isEffectOp(op) ? "sound" : "level");
    if (op.do !== "addEffect" && op.do !== "addSynth") return;
    setFinding(false);
    if (settings.stFxOpen) openInsert(op.id, op.effect.key);
  };
  const latestAct = useRef(act);
  latestAct.current = act;
  const doOp = useCallback((op: Op) => latestAct.current(op), []);
  const board: Board = {
    tracks: tracks.map(bare), desk: deskOf(groove), bpm, looped: groove.looped, bar: BAR, least: slowest(groove),
    names: tracks.map((_, i) => trackName(i)),
    colours: tracks.map((_, i) => (trackColour(i) as Record<string, string> | undefined)?.["--mine"] ?? "var(--mark)"),
    picked: heads, shown: shownId, finding, keys: keysOn ? low : null, on, empty: clips.length === 0, begin, click: stClick, ...listening, seen,
  };
  useSynthKeys(board, doOp, true);
  useFarPanels(board, doOp, out.length > 0, (from, n) => setSeen((all) => ({ ...all, [from]: Math.max(n, all[from] ?? 0) })));

  return (
    <section {...useArea("studio", "songs online studio")}>
      <div className="heading">
        <h2 className="showing">
          <span>{file?.name ?? "Studio"}</span>
          {making.touched && (worthKeeping(groove) || file) && <small>Not saved</small>}
        </h2>
        <Catching />
        <span className="files">
          <button className="box" onClick={() => making.startNew(made ?? [])}>
            New
          </button>
          <button className="box" ref={buttons.open} onClick={(e) => files(e.currentTarget)}>
            Open…
          </button>
          <button className="box" disabled={!worthKeeping(groove) && !file} onClick={() => askSave("groove")}>
            Save…
          </button>
          <button className="box main" ref={buttons.finish} disabled={clips.length === 0} onClick={(e) => finish(e.currentTarget)}>
            Finish…
          </button>
        </span>
      </div>
      <Docks board={board} act={doOp} out={out} onSet={onSet} onMenu={onMenu}>
      <div className="scroll">
        <div className="tools">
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
          <SynthKeys low={board.keys} of={trackName(tracks.findIndex((t) => t.id === shownId))} any={synthPlaces(tracks.find((t) => t.id === shownId)).length > 0} onSwitch={() => setKeysOn(!keysOn)} act={doOp} />
          <span className="panelButtons" role="group" aria-label="Panels">
            {PANELS.map((area) => {
              const shows = out.includes(area) || settings[PANEL_SETS[area].show];
              return (
                <button key={area} className="box" aria-pressed={shows} {...tip(PANEL_NAMES[area], out.includes(area) ? "It’s in its own window. Click to bring that forward" : shows ? "Put it away" : "Show it", area)} onClick={() => panel(area)}>
                  {PANEL_NAMES[area]}
                </button>
              );
            })}
          </span>
        </div>
        <div className="timeline">
          <div className="trackHeads" style={{ paddingTop: RULER }}>
            {rows.map((i) => {
              const { volume, muted, solo, pan = 0, folded, id, deep = 0 } = tracks[i];
              const group = isGroup(tracks, i);
              const name = trackName(i);
              const several = !group && headsNow.length > 1 && headsNow.includes(i);
              const tall = heightOf(i);
              const effects = insertsOf(tracks[i]);
              const openEffect = (key: number) => doOp({ do: "openEffect", id: id!, key });
              const hear = (<>
                <MuteSolo of={name} muted={muted} solo={solo} onMute={() => doOp({ do: "strip", id: id!, set: { muted: !muted } })} onSolo={(only) => doOp({ do: "strip", id: id!, set: { solo: !solo }, ...(only && !solo && { only }) })} />
                <EffectsButton of={name} effects={effects} shown={shownOf(tracks[i])} open={(settings.stInserts || out.includes("inserts")) && shownId === id} onClick={() => showEffects(id!, { find: effects.length === 0, toggle: true })} />
              </>);
              return (
                <div
                  key={id}
                  className={["trackHead", tall <= SLIM && "slim", tall >= ROOMY && (settings.stHeadPan || settings.stHeadFx) && "roomy", settings.stHeadMeters && "metered", group && "group", heads.includes(id!) && "chosen", hushed[i] && !muted && "hushed", land && headsNow.includes(i) && "lifted", land?.into === i && "into"].filter(Boolean).join(" ")}
                  style={{ height: tall - 4, marginLeft: setIn(deep), ...trackColour(i) }}
                  role="group"
                  data-rack={id}
                  tabIndex={0}
                  aria-label={group ? `${name}, a group of ${endOf(tracks, i) - i - 1}` : name}
                  onPointerDown={(e) => headDown(e, i)}
                  onPointerMove={headMove}
                  onPointerUp={() => headUp()}
                  onPointerCancel={() => headUp(true)}
                  onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && !heads.includes(id!) && pickTracks([id!])}
                  onKeyDown={(e) => e.target === e.currentTarget && (e.key === "F2" || e.key === "Enter") && (e.preventDefault(), setRenaming(id!))}
                  onDoubleClick={(e) => !(e.target as Element).closest(HANDS) && setRenaming(id!)}
                  onContextMenu={(e) => (e.preventDefault(), headMenu(e, i))}
                >
                  <div>
                    {group && (
                      <button className={folded ? "fold" : "fold open"} aria-label={`${folded ? "Unfold" : "Fold"} ${name}`} aria-expanded={!folded} title={folded ? "Unfold" : "Fold"} onClick={() => fold([i], !folded)}>
                        <Icon name="more" />
                      </button>
                    )}
                    {renaming === id ? (
                      <input
                        className="trackName"
                        autoFocus
                        value={tracks[i].name ?? ""}
                        placeholder={`Track ${i + 1}`}
                        maxLength={NAME}
                        aria-label={`Name of ${name}`}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => setTrack(i, { name: e.target.value || undefined }, `name ${id}`)}
                        onBlur={() => setRenaming(null)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.stopPropagation(), e.currentTarget.blur())}
                      />
                    ) : (
                      <span className={tracks[i].name ? "trackName" : "trackName plain"} title={`${name}. Drag it to move it, or on to another to group them. Double-click to change its name`}>{name}</span>
                    )}
                    {tall <= SLIM && hear}
                    <button
                      aria-label={group ? `Take ${name} apart` : several ? "Group the picked tracks" : `Make ${name} a group`}
                      aria-pressed={group}
                      title={group ? "Take the group apart" : several ? "Put the picked tracks in a group" : settings.stFolder === "empty" ? "Make this a group, with an empty track in it" : "Make this a group, with the track below in it"}
                      onClick={() => folder(i)}
                    >
                      <Icon name={group ? "open" : "folder"} />
                    </button>
                  </div>
                  {tall > SLIM && <div className="hears">{hear}<input
                    type="range"
                    max={Math.max(settings.stMost, volume)}
                    step={0.05}
                    value={volume}
                    aria-label={`Volume of ${name}`}
                    title={`${group ? "Volume of the whole group" : "Volume"} ${percent(volume)}. A double-click puts it back`}
                    style={{ "--level": `${(volume / Math.max(settings.stMost, volume)) * 100}%` } as CSSProperties}
                    onChange={(e) => setTrack(i, { volume: Number(e.target.value) }, `volume ${id}`)}
                    onDoubleClick={() => setTrack(i, { volume: 1 })}
                  /></div>}
                  {tall >= ROOMY && (settings.stHeadPan || settings.stHeadFx) && (
                    <div className="headPan">
                      {settings.stHeadFx && <EffectNames of={name} effects={effects} shown={shownOf(tracks[i])} onOpen={openEffect} onAdd={() => showEffects(id!, { find: true })} />}
                      {settings.stHeadPan && (
                        <ControlsContext.Provider value="knobs">
                          <Pan of={name} value={pan} onChange={(pan) => doOp({ do: "strip", id: id!, set: { pan } })} />
                        </ControlsContext.Provider>
                      )}
                    </div>
                  )}
                  <Meter n={i} on={settings.stHeadMeters} />
                  <i
                    className="lip"
                    title={`Drag to make it taller or shorter${headsNow.length > 1 && headsNow.includes(i) ? ", with the others you’ve picked" : ""}. Hold Ctrl for ${settings.stEdge === "all" ? "just this one" : "every track"}. Double-click for the usual height`}
                    onPointerDown={(e) => edgeDown(e, i)}
                    onPointerMove={edgeMove}
                    onPointerUp={() => edgeUp()}
                    onPointerCancel={() => edgeUp(true)}
                    onDoubleClick={(e) => (e.stopPropagation(), setHeights(resize(tracks, sizes(e, i), () => undefined, settings.stEdgeIn)))}
                  />
                </div>
              );
            })}
            {land && (
              <div className={land.onto === null ? "landing" : "landing on"} style={{ top: RULER + (land.onto === null ? tops[land.gap] : tops[rowOf(land.onto)] + heightOf(land.onto) / 2), left: setIn(land.deep) }}>
                <span>{land.into === null ? "Not in a group" : isGroup(tracks, land.into) ? `In ${trackName(land.into)}` : `Group with ${trackName(land.into)}`}</span>
              </div>
            )}
            <button className="newTrack" style={{ height: FRESH - 4 }} {...tip("New track", "Or drop a sample beside this", "addTrack")} onClick={addTrack}>
              <Icon name="plus" />
              New track
            </button>
          </div>
          <div className={dragging || loopMoving ? "lanes moving" : "lanes"} ref={box} style={{ height: RULER + tops[rows.length] + FRESH }} onPointerMove={moving} onPointerUp={(e) => drag.current?.pointer === e.pointerId && drop(false, e.shiftKey)} onPointerCancel={(e) => drag.current?.pointer === e.pointerId && drop(true)}>
            <div className="ruler" style={{ height: RULER }} title="Click to choose where to play from. Right-click for the beats in a bar" onPointerDown={(e) => e.button === 0 && playFrom(e.clientX)} onContextMenu={(e) => (e.preventDefault(), barMenu(e.clientX, e.clientY))}>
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
              {numbers.map((at) => (
                <span key={at} style={{ left: `${across(at)}%` }}>
                  {timed ? clock(at / second) : Math.round(at / BAR) + 1}
                </span>
              ))}
            </div>
            {rows.map((i) => (
              <div
                key={tracks[i].id}
                className={["lane", hushed[i] && "hushed", isGroup(tracks, i) && "group", heads.includes(tracks[i].id!) && "chosen", land?.onto === i && "over", ghost?.track === i && "over"].filter(Boolean).join(" ")}
                style={{ height: heightOf(i), ...gridStyle }}
                onPointerDown={(e) => {
                  if (!e.shiftKey) setPicked([]);
                  const spot = e.button === 0 && under({ x: e.clientX, y: e.clientY });
                  if (spot && settings.stEmpty === "line") pointTo(i, Math.max(0, snapTo(spot.beat, lands(paceOf(e)))));
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const spot = under({ x: e.clientX, y: e.clientY });
                  if (spot) laneMenu(i, spot.beat, e.clientX, e.clientY);
                }}
              />
            ))}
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
            {part && groove.looped && <div className="looped" style={{ ...spanOf(loopFrom, loopTo), top: RULER }} />}
            <div className="after" style={{ left: `${Math.max(0, across(end))}%`, top: RULER }} title="It finishes here" />
            <div className="clips">
              {settings.stInside &&
                rows.filter((i) => isGroup(tracks, i)).flatMap((i) => {
                  const end = endOf(tracks, i);
                  const thin = Math.min(16, tallOn(i) / (end - i - 1));
                  const first = topOf(i) + (tallOn(i) - thin * (end - i - 1)) / 2;
                  return clips
                    .filter((c) => c.track > i && c.track < end && showing(c.at, c.at + c.long))
                    .map((c) => <i key={`${i} ${c.id}`} className={hushed[c.track] ? "within hushed" : "within"} style={{ ...colour(c.path, c.track), ...spanOf(c.at, c.at + c.long), top: first + (c.track - i - 1) * thin, height: Math.max(2, thin - 1) }} />);
                })}
              {covers.flatMap((all, i) => hidden(clips[i].track) ? [] : all.filter((c) => showing(c.from, c.to)).map((c) => <i key={`${clips[i].id} ${c.under.id}`} className="covered" style={{ ...colour(c.under.path, c.under.track), ...spanOf(c.from, c.to), top: topOf(clips[i].track) + tallOn(clips[i].track) - UNDER, height: UNDER, zIndex: i + 1 }} />))}
              {drawn.map(({ clip, i }) => {
                if (hidden(clip.track)) return null;
                // The one being dragged stays, or the mouse would let go of it.
                if (!showing(clip.at, clip.at + clip.long) && drag.current?.first.id !== clip.id) return null;
                const sound = soundOf(clip);
                const name = nameOf(clip.path);
                return (
                  <button
                    key={clip.id}
                    className={["clip", picked.includes(clip.id) && "chosen", hushed[clip.track] && "hushed", sound === null && "lost", covers[i].length > 0 && "above"].filter(Boolean).join(" ")}
                    style={{ ...colour(clip.path, clip.track), ...spanOf(clip.at, clip.at + clip.long), top: topOf(clip.track), height: tallOn(clip.track) - (covers[i].length > 0 ? UNDER : 0), zIndex: i + 1 }}
                    aria-label={`${name}, ${tracks[clip.track] ? trackName(clip.track) : "no track"}, bar ${Math.floor(clip.at / BAR) + 1}`}
                    title={sound === null ? "The file isn’t there. Right-click to swap it for another" : `${name}. Drag to move it, or either edge to trim it. ${clip.once ? "" : "Past its end, it goes round again. "}Shift and a click picks several. Right-click for more`}
                    onPointerDown={(e) => down(e, clip, "move")}
                    onDoubleClick={(e) => e.shiftKey || doubled(clip, e.clientX)}
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && !picked.includes(clip.id) && setPicked([clip.id])}
                    onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), clipMenu(clip, e.clientX, e.clientY))}
                  >
                    {sound && settings.stWaves && <Wave clip={clip} picture={sound.picture} {...playOf(clip, sound, bpm)} />}
                    {(settings.stNames || sound === null) && <span className="name" style={{ marginLeft: `${Math.max(0, (-across(clip.at) / 100) * width)}px` }}>
                      {sound === null ? `${name} isn’t there` : name}
                    </span>}
                    <i className="tail front" onPointerDown={(e) => down(e, clip, "start")} />
                    <i className="tail" onPointerDown={(e) => down(e, clip, "end")} />
                  </button>
                );
              })}
              {held && heldFit && (
                <div className="clip whole" style={{ ...colour(held.path, held.track), ...spanOf(held.at - (held.skip ?? 0), held.at - (held.skip ?? 0) + heldLong), top: topOf(held.track), height: tallOn(held.track) }}>
                  <Wave clip={{ ...held, skip: 0, long: heldLong }} picture={soundOf(held)!.picture} {...heldFit} />
                </div>
              )}
            </div>
            {here && !hidden(here.track) && across(here.beat) >= 0 && across(here.beat) <= 100 && <i className="here" style={{ left: `${across(here.beat)}%`, top: RULER + tops[rowOf(here.track)], height: heightOf(here.track) }} />}
            {ghost && (
              <div className="clip ghost" style={{ ...colour(ghost.path, ghost.track), ...spanOf(ghostAt, ghostAt + (ghostFit?.clip.long ?? BAR)), top: topOf(ghost.track), height: ghost.track === tracks.length ? FRESH - 2 * GAP : tallOn(ghost.track) }}>
                {ghostFit && <Wave clip={ghostFit.clip} picture={ghostFit.sound.picture} own={ghostFit.own} every={ghostFit.every} />}
              </div>
            )}
            {mark && showing(mark.at, mark.at) && (
              <>
                <i className="guide" style={{ left: `${across(mark.at)}%` }} />
                <span className={across(mark.at) > 75 ? "says left" : "says"} style={{ left: `${across(mark.at)}%`, top: topOf(mark.track) - 25 }}>
                  {placeOf(mark.at)}
                  {ghost?.track === tracks.length && ", on a new track"}
                </span>
              </>
            )}
            <i className="start" style={{ left: `${across(begin)}%` }} hidden={across(begin) < 0 || across(begin) > 100} />
            <Head bpm={bpm} total={total} zooming={zooming} onPlaying={setPlaying} got={got} />
            {clips.length === 0 && !ghost && <p className="tip">Drag a sample here from below.{settings.stLeads && " The first one sets the tempo."}</p>}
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
      </Docks>
      {carried}
      {saving && (
        <SaveBox
          title={{ groove: "Save this groove", song: "Make it a song", sample: "Make it a sample" }[saving]}
          file={saveFile}
          categories={(saving === "sample" ? (made ?? []) : names).concat(saveFile ?? []).map((m) => m.category).filter((c) => c && c !== SAFE)}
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
function Head({ bpm, total, zooming, onPlaying, got }: { bpm: number; total: number; zooming: Zooming; onPlaying: (on: boolean) => void; got: RefObject<number> }) {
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
          const { stFollow } = settingsNow();
          if (now >= 0 && before >= 0 && stFollow !== "still") l.zooming.change((view, total) => (stFollow === "slide" ? glide : follow)(view, total, before, now));
          l.beat = got.current = now;
          setBeat(now);
        },
        () => {},
      );
    }, 50);
    return () => clearInterval(timer);
  }, [got]);
  const { from, to } = zooming.view;
  return beat >= from && beat <= to ? <div className="head" style={{ left: `${((beat - from) / (to - from)) * 100}%` }} /> : null;
}
