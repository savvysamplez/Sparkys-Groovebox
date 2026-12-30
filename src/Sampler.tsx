// The sampler: cutting up what was just playing, and playing the pieces on pads.

import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState } from "react";
import { Catching, useArea } from "./Area";
import { addCut, cutOfWork, cutsOnPads, evenCuts, fillPads, freePads, isFree, padOf, numberPads, piecesOf, plainPad, unfillPads } from "./chops";
import { Choice, ControlsContext, GrabLength } from "./Controls";
import { randomName } from "./create";
import { overStudio, useCarried, type Carried, type Point, type Spot } from "./Drag";
import { engine, plural, type Pad, type Pads, type Sample, type Samples } from "./engine";
import { Icon } from "./icons";
import { COLOURS, controlsOf, withControls, type Colours, type Look } from "./look";
import { AllPads, Banks, carriedPad, ChosenPad, nameOf, Panel } from "./Pads";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { colourNow, keepColour, paint } from "./coloured";
import { notTaken, songName, withBpm } from "./named";
import { padStart } from "./settings";
import { settingsNow, useSettings } from "./using";
import { byCategory, Shelf } from "./Shelf";
import type { Grid } from "./snippet";
import { Wave } from "./Wave";
import { needsSaving, type Before, type Work, type Working } from "./work";

const FULL = "Every pad is set to Keep. Turn that off on the ones you want to fill.";
const NONE = {
  empty: "There are no empty pads. Take a sound off one, or let Fill pads use every pad in Options.",
  bank: "Every pad in this bank is set to Keep. Turn that off on the ones you want to fill, or press the other bank’s name.",
};

type Props = {
  working: Working;
  /** The song that's playing, and its tempo. */
  tune: string;
  look: Look;
  onLook: (look: Look) => void;
  /** Whether the letters on the keyboard play the pads. */
  letters: boolean;
  onLetters: (on: boolean) => void;
  grid: Grid;
  onGrid: (grid: Grid) => void;
  grab: number;
  onGrab: (seconds: number) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  /** Puts a sample in the studio, at the end of a track if it isn't said where. */
  onStudio: (what: Carried, spot?: Spot | null) => void;
  say: (text: string) => void;
};

/** Whether the window is too short for every panel at once. */
function useShort() {
  const [short, setShort] = useState(() => window.innerHeight <= 860);
  useEffect(() => {
    const check = () => setShort(window.innerHeight <= 860);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return short;
}

export function Sampler({ working, tune, look, onLook, letters, onLetters, grid, onGrid, grab, onGrab, onMenu, onAsk, onStudio, say }: Props) {
  const settings = useSettings();
  const { work, open, close, change, cut, saved, forget, queue, bank, setBank, chosen, setChosen } = working;
  const [samples, setSamples] = useState<Samples | null>(null);
  const [places, setPlaces] = useState<number[]>([]);
  /** Saving, and whether that's so the pads can be filled, or so it can go to the studio. */
  const [saving, setSaving] = useState<"save" | "fill" | "studio" | null>(null);
  /** Where in the studio it goes once it's saved. */
  const spot = useRef<Spot | null>(null);
  const [filling, setFilling] = useState(false);
  /** The pad that a sample is being held over. */
  const [over, setOver] = useState<number | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const fail = useCallback((e: unknown) => say(`${e}.`), [say]);

  // ---- The pads ----

  const take = useCallback((all: Samples) => {
    const pads = (queue.current.now = queue.current.waiting.reduce((now, to) => to(now), all.pads));
    setSamples({ ...all, pads });
  }, [queue]);
  /** Whatever changes the pads goes in turn, or an earlier change could finish last and undo a later one. */
  const inTurn = useCallback(<T,>(act: () => Promise<T>) => {
    const done = queue.current.last.then(act);
    queue.current.last = done.catch(() => {});
    return done;
  }, [queue]);
  const changePads = (to: (pads: Pads) => Pads) => {
    const q = queue.current;
    if (!q.now) return;
    const pads = (q.now = to(q.now));
    q.waiting.push(to);
    setSamples((old) => old && { ...old, pads }); // the pictures come after
    void inTurn(async () => {
      if (q.waiting.length === 0) return; // the one before took this with it
      q.waiting = [];
      await engine.setPads(q.now!).then(take, fail);
    });
  };
  const setPad = (slot: number, to: (pad: Pad | null) => Pad | null) => changePads((pads) => ({ ...pads, pads: pads.pads.map((p, i) => (i === slot ? to(p) : p)) }));

  useEffect(() => {
    inTurn(engine.samples).then(take).catch(fail);
    // One may be saved or deleted in another window.
    const stop = listen("samples", () => void inTurn(engine.samples).then(take).catch(fail));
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
      void stop.then((off) => off());
      clearInterval(timer);
      void engine.samplerReady(false);
    };
  }, [fail, take, inTurn]);
  // Only when it goes, or a grab that plays straight away would be cut off as this opens.
  useEffect(() => () => void engine.stopSample(), []);

  const pads = samples?.pads;
  const made = samples?.made ?? [];
  const put = (slot: number, sample: Sample) => (setChosen(slot), setPad(slot, () => plainPad(sample.path, padStart(settings))));
  const dropAt = (sample: Sample, at: Point) => {
    const slot = padAt(at);
    if (slot !== null) put(slot, sample);
  };
  const carried = useCarried({ takes: (what) => !!what.sample && !what.pad && !what.cut, onCarry: (what, at) => setOver(what && padAt(at)), onDrop: (what, at) => dropAt(what.sample!, at) });
  const openIt = (sample: Sample) => {
    const on = pads?.pads ?? [];
    open(sample, on.some((p) => p?.path === sample.path && !p.part && p.repeat !== "off"), cutsOnPads(on, sample.path));
  };
  const erase = (sample: Sample) =>
    onAsk({
      title: `Delete ${sample.name}?`,
      text: "It goes to the Recycle Bin, and comes off the pads.",
      yes: "Delete",
      act: () => {
        if (work?.file?.path === sample.path) close();
        inTurn(() => engine.deleteSample(sample.path).then(engine.samples).then(take))
          .then(() => forget(sample.path))
          .catch(fail);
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
        ...(sample ? [{ name: pad.piece ? "Edit the sample it’s from" : "Edit", act: () => openIt(sample) }] : []),
        { name: "Put it in the studio", act: () => onStudio(carriedPad(pad, made)) },
        { name: "Keep it when the pads are filled", on: pad.keep, act: () => setPad(slot, (p) => p && { ...p, keep: !p.keep }) },
        { name: "Put its settings back", act: () => setPad(slot, (p) => p && { ...plainPad(p.path, padStart(settings)), part: p.part, piece: p.piece, keep: p.keep }) },
        { name: "Put another here…", act: () => onMenu({ x, y, items: byCategory(made, (s) => put(slot, s)) }) },
        { name: "Take it off", act: () => setPad(slot, () => null) },
      ],
    });
  };

  // ---- Cutting it up ----

  const remember = (w: Work, filled: Before["filled"]) => [...w.undo, { cuts: w.cuts, way: w.way, filled }];
  const latest = useRef(work);
  latest.current = work;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useEffect(() => {
    const stop = listen<Spot | null>("save-first", ({ payload }) => {
      if (!latest.current) return;
      spot.current = payload;
      setSaving("studio");
      void getCurrentWindow().setFocus().catch(() => {}); // it may have been let go of in another window
    });
    return () => void stop.then((off) => off());
  }, []);
  /** What's open, ready to go to the studio. It plays from the file it came from if it can. */
  const carriedWork = ({ file, song, baked, edit, gain }: Work): Carried => {
    const cut = file ? cutOfWork(baked, edit, gain) : null;
    return file && cut !== null ? { name: file.name, sample: file, cut } : { name: file?.name ?? song ?? "New sample", unsaved: true };
  };
  const cutAt = (at: number) => {
    const cuts = addCut(work!.edit, work!.cuts, at);
    if (typeof cuts === "string") return say(cuts);
    cut(work!.id, (w) => ({ cuts, way: "mine", loose: true, undo: remember(w, null) }));
  };
  const undoCut = () => {
    const last = work!.undo.at(-1);
    if (!last) return;
    cut(work!.id, (w) => ({ cuts: last.cuts, way: last.way, undo: w.undo.slice(0, -1), loose: last.way === "mine" && last.cuts.length > 0 && !last.filled }));
    const { filled } = last;
    if (filled) changePads((all) => ({ ...all, pads: unfillPads(all.pads, filled.pads, filled.path) }));
  };
  /** Puts the pieces on the pads. `clear` is a pad that's to be emptied first. */
  const fill = async (w: Work, path: string, clear = -1) => {
    const base = () => queue.current.now!.pads.map((p, i) => (i === clear && !p?.part ? null : p));
    const { fillOn: on, hitMost, ...others } = settingsNow();
    const filling = { on, bank, start: padStart(others as typeof settings) };
    let [cuts, note] = [w.cuts, ""];
    if (w.way === "hits") {
      const free = Math.min(hitMost, freePads(base(), on, bank, path));
      cuts = free > 1 ? await engine.sampleHits(w.id, w.edit.from, w.edit.to, free - 1) : [];
      // That can take a moment, and things may have moved on.
      if (!here.current) return;
      const now = latest.current;
      if (now?.id !== w.id || now.edit !== w.edit || now.cuts !== w.cuts || now.way !== w.way) return say("It was changed while it was being cut up. Press Fill pads again.");
      if (cuts.length === 0 && free > 1) {
        cuts = evenCuts(w.edit, Math.min(8, free));
        note = "No clear drum hits were found, so it’s in even parts. ";
      }
    } else if (w.way !== "mine") cuts = evenCuts(w.edit, w.way);
    const pieces = piecesOf(w.edit, cuts);
    const before = base();
    const { first, used } = fillPads(before, path, pieces, filling);
    if (used === 0) return say(on === "all" ? FULL : NONE[on]);
    if (note === "" && w.way !== "mine" && w.way !== "hits" && pieces.length < w.way) note = `It’s only ${(w.edit.to - w.edit.from).toFixed(2)} seconds long. `;
    changePads((all) => ({ ...all, pads: fillPads(all.pads.map((p, i) => (i === clear && !p?.part ? null : p)), path, pieces, filling).pads }));
    cut(w.id, (now) => ({ cuts, loose: false, undo: remember(now, { path, pads: before }) }));
    setChosen(first);
    setBank(first < 8 ? 0 : 1);
    const missed = pieces.length - used;
    say(`${note}${plural(used, "piece")} on the pads.${missed > 0 ? ` There wasn’t room for the last ${missed}.` : ""}`);
  };
  const askToFill = () => {
    const all = queue.current.now;
    if (!work || !all || filling) return;
    const { fillOn: on, fillAsk } = settingsNow();
    const file = work.file?.path;
    if (freePads(all.pads, on, bank, file) === 0) return say(on === "all" ? FULL : NONE[on]);
    if (work.way === "mine" && piecesOf(work.edit, work.cuts).length < 2) return say("Press Cut here where you want each piece to start, and then Fill pads.");
    const go = () => {
      if (needsSaving(work)) return setSaving("fill"); // the pads play files
      setFilling(true);
      fill(work, work.file!.path).catch(fail).finally(() => setFilling(false));
    };
    const others = all.pads.filter((p, i) => p && isFree(p, i, on, bank, file) && !(p.part && p.path === file)).length;
    if (!fillAsk || others === 0) return go();
    onAsk({
      title: "Replace what’s on the pads?",
      text: `${others === 1 ? "There’s a sound on one of them" : `There are sounds on ${others} of them`} already. Undo cuts brings back what was there.`,
      yes: "Fill them",
      act: go,
    });
  };

  const save = async (name: string, category: string, _by: string, replace: boolean) => {
    const was = work!;
    const { id, edit, gain, looped, file, rhythm } = was;
    let empty: boolean[] = [];
    const { path, all } = await inTurn(async () => {
      empty = queue.current.now?.pads.map((p) => !p) ?? [];
      const path = await engine.saveSample({ id, edit, beats: rhythm?.times ?? [], gain, looped, category, name, old: replace ? (file?.path ?? null) : null });
      const all = await engine.samples();
      take(all);
      return { path, all };
    });
    if (replace && file) keepColour(file.path, path);
    // Only a WAV is ever replaced.
    saved(was, all.made.find((m) => m.path === path) ?? { path, name, category }, replace && /\.wav$/i.test(file?.path ?? ""));
    if (saving === "fill") {
      // All of it went on an empty pad by itself, which isn't wanted as well as the pieces.
      return fill(was, path, all.pads.pads.findIndex((p, i) => empty[i] && p?.path === path && !p.part)).catch(fail); // it's saved by now, whatever happens
    }
    changePads((all) => ({ ...all, pads: numberPads(all.pads, path, piecesOf(edit, was.cuts)) }));
    if (saving === "studio") return onStudio({ name, sample: { path, name, category } }, spot.current);
    const slot = all.pads.pads.findIndex((p) => p?.path === path);
    say(slot < 0 ? `Saved ${name}. All the pads are taken, so drag it on to the one you want.` : `Saved ${name}. It’s on pad ${slot + 1}.`);
  };

  // ---- What to call it ----

  const names = made.map((m) => m.name);
  const finish = ({ rhythm, edit }: Work, name: string) => (settings.saveBpm && rhythm ? withBpm(name, rhythm.bpm * edit.speed) : name);
  /** A name to begin with, or nothing for one that's made up. */
  const called = (w: Work) => {
    const from = w.song ? w.song.slice(0, 60) : settings.saveName === "song" ? songName(w.from, w.at) : "";
    return from ? notTaken(finish(w, from), names) : undefined;
  };

  // ---- How it looks ----

  const short = useShort();
  const folds = look.plan === "soundFirst";
  const isOpen = (panel: "shelf" | "pad") => !folds || (look[panel] ?? !short);
  const onOpen = (panel: "shelf" | "pad") => (folds ? (open: boolean) => onLook({ ...look, [panel]: open }) : undefined);
  const categories = [...new Set(made.map((m) => m.category))];
  const showing = category !== null && categories.includes(category) ? category : null;
  const pad = pads?.pads[chosen];

  return (
    <ControlsContext.Provider value={controlsOf(look)}>
      <section {...useArea("sampler", "songs online sampler")}>
        <div className="heading">
          <h2 className="showing">Sampler</h2>
          <small className="tune name">{tune}</small>
          <label className="grabs">
            Grab takes the last <GrabLength value={grab} onChange={onGrab} />
          </label>
          <Catching always />
          <Choice name="Knobs or sliders" value={controlsOf(look)} all={[["knobs", "Knobs"], ["sliders", "Sliders"]]} onChange={(to) => onLook(withControls(look, to))} />
          <label>
            <span>Colours</span>
            <select className="box" value={look.colours} onChange={(e) => onLook({ ...look, colours: e.target.value as Colours })}>
              {COLOURS.map(([colours, name]) => (
                <option key={colours} value={colours}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="scroll">
          <div className={`kit ${look.plan}`}>
            {work ? (
              <Wave
                key={work.id}
                work={work}
                playKey={working.playKey}
                grid={grid}
                onGrid={onGrid}
                place={places[0] ?? -1}
                colours={look.colours}
                padOf={(piece) => padOf(pads?.pads ?? [], work.file?.path, piece)}
                onChange={change}
                onWay={(way) => cut(work.id, () => ({ way }))}
                onFill={askToFill}
                filling={filling || !pads}
                onCut={cutAt}
                onUndo={undoCut}
                carried={carriedWork(work)}
                onStudio={() => onStudio(carriedWork(work))}
                onSave={() => filling || setSaving("save")}
                onDelete={() => (work.file ? erase(work.file) : onAsk({ title: "Throw this away?", text: work.song ? "The song it came from stays as it is." : "It hasn’t been saved, so it can’t be brought back.", yes: "Throw it away", act: close }))}
                fail={fail}
              />
            ) : (
              <div className="nothing">
                <Icon name="cut" />
                <p>
                  <b>Heard something good?</b>
                  Press Grab now, just above, and the last part of what was playing comes here to be cut up. Your songs are caught by themselves. For your web browser or another app, first switch on “Other apps” beside it, or “Listen to Windows” on the Online page. Grab only has what played after that.
                </p>
              </div>
            )}
            {samples && pads && (
              <>
                <Banks samples={samples} places={places} over={over} colours={look.colours} bank={bank} letters={letters} chosen={chosen} onBank={setBank} onChoose={setChosen} onMenu={padMenu} />
                <AllPads pads={pads} letters={letters} onLetters={onLetters} onChange={(part) => changePads((all) => ({ ...all, ...part }))} />
                <Panel className="chosenPad" name={pad ? `Pad ${chosen + 1}, ${nameOf(pad, made)}` : `Pad ${chosen + 1}`} open={isOpen("pad")} onOpen={onOpen("pad")}>
                  <ChosenPad number={chosen} samples={samples} colours={look.colours} onChange={(part) => setPad(chosen, (p) => p && { ...p, ...part })} onMenu={(x, y) => padMenu(chosen, x, y)} />
                </Panel>
              </>
            )}
            <Panel
              className="mySamples"
              name="My samples"
              open={isOpen("shelf")}
              onOpen={onOpen("shelf")}
              tools={
                <button className="box" onClick={() => engine.openMySamples().catch(fail)}>
                  <Icon name="open" />
                  Open folder
                </button>
              }
            >
              {samples && made.length === 0 && <p className="muted">None yet. They’re kept in the My Samples folder, beside the Groovebox. You can put your own sounds in there too.</p>}
              {made.length > 0 && (
                <div className="shelves">
                  <div className="folders" role="group" aria-label="Categories">
                    {[null, ...categories].map((c) => (
                      <button key={c ?? "*"} aria-pressed={showing === c} onClick={() => setCategory(c)}>
                        <Icon name="folder" />
                        <span className="name">{c === null ? "All" : c || "No category"}</span>
                      </button>
                    ))}
                  </div>
                  <div className="sounds">
                    <Shelf
                      made={showing === null ? made : made.filter((m) => m.category === showing)}
                      chosen={work?.file?.path}
                      hint="Click to change it, or drag it on to a pad or to the studio"
                      onPick={openIt}
                      onMenu={(e, sample) =>
                        onMenu({
                          x: e.clientX, y: e.clientY,
                          items: [
                            { name: "Edit", act: () => openIt(sample) },
                            { name: "Put it in the studio", act: () => onStudio({ name: sample.name, sample }) },
                            { name: "Put on pad", heading: true },
                            ...(pads?.pads.map((p, i) => ({ name: `${i + 1}${p ? "" : " (empty)"}`, act: () => put(i, sample) })) ?? []),
                            { name: "Colour", tones: { on: colourNow(sample.path), pick: (tone) => paint(sample.path, tone) } },
                            "line",
                            { name: "Delete…", danger: true, act: () => erase(sample) },
                          ],
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </Panel>
          </div>
        </div>
        {carried}
        {saving && work && (
          <SaveBox
            title={{ fill: "Save it first, for the pads to play", studio: "Save it first, for the studio to play", save: "Save this sample" }[saving]}
            file={work.file}
            categories={made.map((m) => m.category).filter(Boolean)}
            suggested={["Drums", "Loops", "Voices", "Sounds"]}
            remember="sampleCategory"
            into={settings.saveShelf === "last" ? undefined : settings.saveShelf}
            called={called(work)}
            newName={() => finish(work, randomName(names))}
            onSave={save}
            onClose={() => setSaving(null)}
          />
        )}
      </section>
    </ControlsContext.Provider>
  );
}

const padAt = ({ x, y }: Point) => {
  if (overStudio({ x, y })) return null; // that's on top
  const pad = document.elementsFromPoint(x, y).find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.pad !== undefined);
  return pad ? Number(pad.dataset.pad) : null;
};
