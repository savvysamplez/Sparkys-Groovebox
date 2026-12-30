// The sound that's being changed in the sampler, kept while other pages are showing.

import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState } from "react";
import { BANK, type Way } from "./chops";
import { engine, type Edit, type Pad, type Pads, type Rhythm, type Sample, type Taken } from "./engine";
import type { Question } from "./Popups";
import { firstPart } from "./snippet";
import { settingsNow } from "./using";

/** What to mark in a new grab, the way they like it. */
const picked = (seconds: number, rhythm: Rhythm | null) => {
  const { partBars, partSnap, cutLead } = settingsNow();
  return firstPart(seconds, rhythm, partBars, partSnap, cutLead / 1000);
};
const wayToCut = (): Way => {
  const { cutWay } = settingsNow();
  return cutWay === "hits" ? "hits" : (Number(cutWay) as Way);
};

const PLAIN: Omit<Edit, "from" | "to"> = { reverse: false, speed: 1, fade: 0 };

/** How things were before a cut, or before the pads were filled. */
export type Before = { cuts: number[]; way: Way; filled: { path: string; pads: (Pad | null)[] } | null };

export type Work = {
  id: number;
  seconds: number;
  file: Sample | null;
  /** The song it's a copy of. */
  song?: string;
  /** The song that was playing when it was grabbed, and when that was. */
  from?: string;
  at?: number;
  edit: Edit;
  gain: number;
  looped: boolean;
  /** `undefined` while it's being found, and `null` if there's no steady beat. */
  rhythm: Rhythm | null | undefined;
  /** There are changes that haven't been saved. */
  touched: boolean;
  /** Where it's cut, in seconds of this sound. */
  cuts: number[];
  way: Way;
  undo: Before[];
  /** It has been cut by hand since the pads were last filled. */
  loose: boolean;
  /** What had been done to it in the file, which is what the pads play. */
  baked: { edit: Edit; gain: number } | null;
};

export type Working = ReturnType<typeof useWork>;

/** Whether the file sounds different from how it is now. */
export const needsSaving = ({ file, baked, edit, gain }: Work) => !file || !baked || baked.gain !== gain || JSON.stringify(baked.edit) !== JSON.stringify(edit);

/** What goes along when the sampler moves to another window. */
type Shelved = { work: Work | null; bank: number; chosen: number };

/** `mine` is whether this window has the sampler. The others only know which bank the keys play. */
export function useWork(mine: boolean, say: (text: string) => void, onAsk: (question: Question) => void, onShow: (grabbed: boolean) => void) {
  const [work, setWork] = useState<Work | null>(null);
  const latest = useRef(work);
  latest.current = work;
  const asked = useRef(0);
  /** Plays or stops the sample that's open. */
  const playKey = useRef<(() => void) | null>(null);
  /** The bank that the keys 1 to 8 play, and the pad that's being changed. Both count from 0. */
  const [{ bank, chosen }, setKeys] = useState({ bank: 0, chosen: 0 });
  const keys = useRef({ bank, chosen });
  /** The keys play pads in every window, so they all have to know. */
  const share = useCallback((part: Partial<typeof keys.current>) => {
    const now = { ...keys.current, ...part };
    if (now.bank === keys.current.bank && now.chosen === keys.current.chosen) return;
    setKeys((keys.current = now));
    void emit("pad-keys", { from: getCurrentWindow().label, ...now });
  }, []);
  const setBank = useCallback((bank: number) => share({ bank }), [share]);
  const setChosen = useCallback((chosen: number) => share({ chosen }), [share]);
  useEffect(() => {
    const stop = listen<{ from: string; bank: number; chosen: number }>("pad-keys", ({ payload: { from, bank, chosen } }) => {
      if (from !== getCurrentWindow().label) setKeys((keys.current = { bank, chosen }));
    });
    return () => void stop.then((off) => off());
  }, []);
  /** What the pads are, or will be once the changes that are waiting have got there. */
  const queue = useRef<{ now: Pads | null; waiting: ((pads: Pads) => Pads)[]; last: Promise<unknown> }>({ now: null, waiting: [], last: Promise.resolve() });

  const findBeats = (id: number, seconds: number) => {
    const found = (rhythm: Rhythm | null) =>
      setWork((w) => {
        if (w?.id !== id) return w;
        // What the user has marked already is left alone.
        const better = rhythm && !w.touched && !w.file && !w.song && w.cuts.length === 0 ? { edit: { ...w.edit, ...picked(seconds, rhythm) } } : {};
        return { ...w, rhythm, ...better };
      });
    engine.sampleRhythm(id).then(found, () => found(null));
  };

  // Whichever window has the sampler keeps a copy on the shelf, for the next one that does.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let over = false;
    const turn = asked.current;
    engine
      .shelved("sampler")
      .then((last) => {
        if (over) return;
        // It's the first time since the Groovebox opened.
        if (!last) return setKeys((keys.current = { bank: settingsNow().padBank, chosen: settingsNow().padBank * BANK }));
        const { work, bank, chosen } = last as Shelved;
        setKeys((keys.current = { bank, chosen }));
        // One that was opened meanwhile goes before it.
        if (!mine || !work || turn !== asked.current) return;
        setWork(work);
        if (work.rhythm === undefined) findBeats(work.id, work.seconds);
      })
      .catch(() => {})
      .finally(() => over || setReady(mine));
    return () => {
      over = true;
      if (!mine) return;
      asked.current++;
      queue.current.now = null;
      setReady(false);
      setWork(null);
    };
  }, [mine]);
  const keep = async () => void (mine && ready && (await engine.shelve("sampler", { work: latest.current, ...keys.current } satisfies Shelved)));
  const keeping = useRef(keep);
  keeping.current = keep;
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void keeping.current().catch(() => {}), 100);
    return () => clearTimeout(timer);
  }, [work, bank, chosen, ready]);

  const start = (taking: Promise<Taken>, file: Sample | null, looped: boolean, cuts: number[], { song, from }: { song?: string; from?: string } = {}) => {
    const grabbed = !file && !song;
    const at = grabbed ? Date.now() : undefined;
    const turn = ++asked.current;
    void taking.then(
      ({ id, seconds }) => {
        if (turn !== asked.current) return; // another was opened while this one loaded
        void engine.stopSample();
        const edit = { ...PLAIN, ...(file || song ? { from: 0, to: seconds } : picked(seconds, null)) };
        const { openLoops, grabPlays } = settingsNow();
        const round = looped || (!file && openLoops);
        // It may be put on the shelf for another window before this one has drawn it.
        latest.current = { id, seconds, file, song, from, at, edit, gain: 1, looped: round, rhythm: undefined, touched: false, cuts, way: cuts.length > 0 ? "mine" : wayToCut(), undo: [], loose: false, baked: file && { edit, gain: 1 } };
        setWork(latest.current);
        onShow(grabbed);
        if (grabbed && grabPlays) void engine.listenToSample(id, edit, 1, round, 0).catch((e) => say(`${e}.`));
        findBeats(id, seconds);
      },
      (e) => say(`${e}.`),
    );
  };
  /** Asks first if there are changes that would be lost. */
  const careful = (act: () => void) => {
    const { touched, loose } = latest.current ?? {};
    if (!touched && !loose) return act();
    const text = touched ? "Your changes to it will be lost." : "The cuts you’ve made since you last pressed Fill pads will be lost.";
    onAsk({ title: "Leave this sample without saving?", text, yes: "Leave it", act });
  };
  /** One was saved, maybe in place of its old file. By now another may be open, or this one may have been changed again. */
  const saved = (was: Work, file: Sample, replaced: boolean) =>
    setWork((w) => {
      if (w?.id !== was.id) return w;
      const old = was.file?.path;
      const moved = JSON.stringify(was.edit) !== JSON.stringify(was.baked?.edit);
      const undo = !replaced ? w.undo : w.undo.map((u) => {
        // Pads with the old file have the new one now. Its old pieces may not be in the same places.
        const pads = u.filled?.pads.map((p) => (p?.path !== old ? p : p!.part && moved ? null : { ...p!, path: file.path }));
        return pads ? { ...u, filled: { path: u.filled!.path === old ? file.path : u.filled!.path, pads } } : u;
      });
      return { ...w, file, undo, baked: { edit: was.edit, gain: was.gain }, touched: w.edit !== was.edit || w.gain !== was.gain || w.looped !== was.looped };
    });
  return {
    work,
    /** There are changes that opening another would lose, so it'll ask. */
    unsaved: !!work && (work.touched || work.loose),
    /** Puts it on the shelf now, before another window takes over. */
    keep,
    saved,
    playKey,
    queue,
    bank, setBank,
    chosen, setChosen,
    /** Changes how it sounds. */
    change: useCallback((part: Partial<Work>) => setWork((w) => w && { ...w, touched: true, ...part }), []),
    /** Changes where it's cut, which doesn't need saving in the file. */
    cut: useCallback((id: number, to: (work: Work) => Partial<Work>) => setWork((w) => (w?.id === id ? { ...w, ...to(w) } : w)), []),
    /** A file was deleted, so undoing mustn't put it back on a pad. */
    forget: (path: string) =>
      setWork((w) => w && { ...w, undo: w.undo.map((u) => (u.filled ? { ...u, filled: { ...u.filled, pads: u.filled.pads.map((p) => (p?.path === path ? null : p)) } } : u)) }),
    grab: (seconds: number, from?: string) => careful(() => start(engine.grab(seconds), null, false, [], { from })),
    open: (file: Sample, looped = false, cuts: number[] = []) => careful(() => start(engine.openSample(file.path), file, looped, cuts)),
    /** Opens a copy of a song, which is saved as a new sample. */
    openSong: (song: number, title: string) => careful(() => start(engine.sampleSong(song), null, false, [], { song: title })),
    close: () => {
      asked.current++;
      void engine.stopSample();
      setWork(null);
    },
  };
}
