// The sound that's being changed in the sampler, kept while other pages are showing.

import { useCallback, useRef, useState } from "react";
import type { Way } from "./chops";
import { engine, type Edit, type Pad, type Pads, type Rhythm, type Sample, type Taken } from "./engine";
import type { Question } from "./Popups";
import { firstPart } from "./snippet";

const PLAIN: Omit<Edit, "from" | "to"> = { reverse: false, speed: 1, fade: 0 };

/** How things were before a cut, or before the pads were filled. */
export type Before = { cuts: number[]; way: Way; filled: { path: string; pads: (Pad | null)[] } | null };

export type Work = {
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

export function useWork(say: (text: string) => void, onAsk: (question: Question) => void, onShow: (grabbed: boolean) => void) {
  const [work, setWork] = useState<Work | null>(null);
  const latest = useRef(work);
  latest.current = work;
  const asked = useRef(0);
  /** Plays or stops the sample that's open. */
  const playKey = useRef<(() => void) | null>(null);
  /** The bank that the keys 1 to 8 play, and the pad that's being changed. Both count from 0. */
  const [bank, setBank] = useState(0);
  const [chosen, setChosen] = useState(0);
  /** What the pads are, or will be once the changes that are waiting have got there. */
  const queue = useRef<{ now: Pads | null; waiting: ((pads: Pads) => Pads)[]; last: Promise<unknown> }>({ now: null, waiting: [], last: Promise.resolve() });

  const start = (taking: Promise<Taken>, file: Sample | null, looped: boolean, cuts: number[]) => {
    const turn = ++asked.current;
    void taking.then(
      ({ id, seconds }) => {
        if (turn !== asked.current) return; // another was opened while this one loaded
        void engine.stopSample();
        const edit = { ...PLAIN, ...(file ? { from: 0, to: seconds } : firstPart(seconds, null)) };
        setWork({ id, seconds, file, edit, gain: 1, looped, rhythm: undefined, touched: false, cuts, way: cuts.length > 0 ? "mine" : "hits", undo: [], loose: false, baked: file && { edit, gain: 1 } });
        onShow(!file);
        const found = (rhythm: Rhythm | null) =>
          setWork((w) => {
            if (w?.id !== id) return w;
            // What the user has marked already is left alone.
            const better = rhythm && !w.touched && !w.file && w.cuts.length === 0 ? { edit: { ...w.edit, ...firstPart(seconds, rhythm) } } : {};
            return { ...w, rhythm, ...better };
          });
        engine.sampleRhythm(id).then(found, () => found(null));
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
    grab: (seconds: number) => careful(() => start(engine.grab(seconds), null, false, [])),
    open: (file: Sample, looped = false, cuts: number[] = []) => careful(() => start(engine.openSample(file.path), file, looped, cuts)),
    close: () => {
      asked.current++;
      void engine.stopSample();
      setWork(null);
    },
  };
}
