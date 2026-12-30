import { BUILT_IN } from "./builtIn";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { availableMonitors, getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { PanelArea } from "./desk";
import { FarPanel, sendBack, useFarBoard } from "./Docks";
import { PluginsContext } from "./TrackEffects";
import { checkedKeys, isHeld, keyName, worksIn, type ActionId, type Place } from "./actions";
import { Creator } from "./Creator";
import { extras, stillHere, swaps, type Copy } from "./copies";
import { AutoDecks } from "./AutoDecks";
import { seat, type Seats } from "./turntable";
import { SampleDrag, saveFirst, SongDrag, useCarried, type Carried, type Spot, zoneAt, Zones, type Grabbed, type Point, type Zone } from "./Drag";
import {
  clock, engine, plural,
  type Cable, type EffectsNow, type Everything, type Layout, type List, type ListId, type MyVisuals, type Now, type Outside, type Progress, type Sample, type Shared, type Site, type Song, type Sort, type Sound, type Switches, type View, type Watch,
} from "./engine";
import { Ask, FixBeat, Menu, Naming, type MenuAt, type MenuItem, type Question } from "./Popups";
import { LOOK } from "./look";
import { checked, GROOVEBOX } from "./theme";
import { wear } from "./themed";
import { useWork } from "./work";
import { WindowBar } from "./WindowBar";
import { useWriting } from "./writing";
import { AREAS, areaFor, areaOf, fold, isTaken, keepNamed, pageOf, PLAIN, SAMPLERS, saveAs, settle, SUGGESTIONS, windowsOf, type Area, type Page, type SavedLayout } from "./layouts";
import { Listening, Online } from "./Online";
import { Options, type Opened } from "./Options";
import { everythingBack, PLAIN_SWITCHES } from "./optionList";
import { fromText as optionsFrom, toText as optionsText } from "./backup";
import { valueOf } from "./columns";
import { keep as keepSetting, rulesOf, samplerRules } from "./settings";
import { Queue } from "./Queue";
import { AreasContext, Folded } from "./Area";
import { Bands } from "./Bands";
import { AskContext, Booth, FxContext, PointsContext, useDj } from "./Booth";
import { freshMixer } from "./mixer";
import { marked, NO_POINTS, type Points } from "./points";
import { Edge, sizeOf } from "./Edge";
import { Effects } from "./Effects";
import { GRAB, GRID } from "./Controls";
import { Sampler } from "./Sampler";
import { barOf, stepOf } from "./groove";
import { hands } from "./Pads";
import { padOfKey } from "./press";
import { settingsNow, startWith, useKept, useSettings } from "./using";
import { doneBy, find, isBrowsers, useKeys } from "./shortcuts";
import { passes, sameSift, sifts, under, type SavedSift, type Sift } from "./sift";
import { Side } from "./Side";
import { isUsing, presetOf, STANDARD, standard, use } from "./shaping";
import { whatsOn } from "./sites";
import { Songs } from "./Songs";
import { Studio, useGroove } from "./Studio";
import { Tips } from "./Tip";
import { Catch, Top } from "./Top";
import { Turntables } from "./Turntables";
import type { Source } from "./show";
import { isPicture } from "./pictures";
import type { FromVisuals, Showing } from "./VisualsWindow";

const collator = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });
/** Lower case with no accents, so "beyonce" finds "Beyoncé". */
/** The most that the sampler can open, in seconds. It's the same in the engine's grab.rs. */
const LONGEST_SAMPLE = 120;

const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function sorted(songs: Song[], sort: Sort) {
  if (!sort) return songs;
  const { column, down } = sort;
  const way = down ? -1 : 1;
  const { keysAs } = settingsNow();
  const values = new Map(songs.map((s) => [s, valueOf(s, column, keysAs)]));
  return songs.toSorted((a, b) => {
    const [x, y] = [values.get(a)!, values.get(b)!];
    // Songs without a value go last, whichever way it's sorted.
    if (x === null || y === null) return x !== null ? -1 : y !== null ? 1 : 0;
    return way * (typeof x === "string" ? collator.compare(x, y as string) : x - (y as number));
  });
}

type Notice = { id: number; text: string };

/** The one area this window is for. The main window has the rest, and only that one looks after what
 * there must be one of: the order songs play in, the visuals, and news from the engine. */
const only = areaFor(getCurrentWindow().label);
const NONE: string[] = [];
const forward = () => getCurrentWindow().unminimize().then(() => getCurrentWindow().setFocus());

/** Asks whichever window has the sampler to open something in it. */
type ForSampler = { do: "grab"; seconds: number; /** The song that was playing. */ from?: string } | { do: "open"; file: Sample } | { do: "song"; id: number; title: string };
/** Asks the main window to take an area back, to work the DJ deck that was used last, to change who does the mixing, or to do what a key was pressed for. */
type ForMain = { do: "show"; area: Area } | { do: "deck" } | { do: "dj"; on: boolean } | { do: "key"; id: ActionId; from: Area } | { do: "quiet" };

/** Everything there is to show. It opens as a DJ's two decks, unless Auto mix was on last or the options say otherwise. */
async function begin(): Promise<Everything> {
  const all = await engine.everything();
  const settings = startWith(all.view?.set);
  if (!only && all.view) all.view = { ...all.view, ...(settings.opensOn !== "left" && { auto: settings.opensOn === "auto" }), ...(!settings.lastList && { list: null }) };
  if (!only && !all.view && settings.opensOn === "auto") all.view = { list: null, source: null, sort: null, auto: true };
  if (only || all.view?.auto || all.now.hands || all.now.playing || all.outside.on) return all;
  // The decks take a moment to open, and waiting for them saves showing something else first.
  let opened = (_: Now | null) => {};
  const decks = new Promise<Now | null>((done) => (opened = done));
  const stop = await listen<Now>("now", (e) => e.payload.hands && opened(e.payload));
  setTimeout(() => opened(null), 1000);
  await engine.booth({ do: "rules", rules: rulesOf(settings) });
  await engine.booth({ do: "open", mixer: freshMixer(false, settings.curve === "sharp") });
  const now = await decks;
  stop();
  return now ? { ...all, now } : all;
}

/** What each deck's keys do in any window. A cue is held down for as long as its key is. */
function deckKeys(n: 1 | 2): Partial<Record<ActionId, () => void>> {
  const side = (n - 1) as 0 | 1;
  const whileDown = (act: (down: boolean) => void) => () => {
    const code = (window.event as KeyboardEvent | undefined)?.code;
    const up = (e: Event) => {
      if (e instanceof KeyboardEvent && e.code !== code) return;
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", up);
      act(false);
    };
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", up);
    act(true);
  };
  const hot = ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((i) => [`hot${n}${i}`, whileDown((down) => void engine.booth({ do: "hot", side, slot: i - 1, down }))]);
  return {
    [`play${n}`]: () => void engine.booth({ do: "play", side }),
    [`cue${n}`]: whileDown((down) => void engine.booth({ do: "cue", side, down })),
    ...Object.fromEntries(hot),
  };
}

export function App() {
  const [start, setStart] = useState<Everything | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    begin().then(setStart, (e) => setProblem(String(e)));
  }, []);
  return (
    <>
      <WindowBar />
      {problem ? <p className="empty">The song library couldn’t be opened. {problem}</p> : start && <Player start={start} />}
    </>
  );
}

function Player({ start }: { start: Everything }) {
  const [songs, setSongs] = useState(() => new Map(start.songs.map((s) => [s.id, s])));
  const [lists, setLists] = useState(start.lists);
  const [now, setNow] = useState<Now>(start.now);
  const [outside, setOutside] = useState(start.outside);
  const [cable, setCable] = useState(start.cable);
  const [effects, setEffects] = useState(start.effects);
  /** What's playing isn't the Groovebox's to change. */
  const notOurs = outside.on && !cable.on;
  /** What has a window of its own now. */
  const [windows, setWindows] = useState(start.open);
  const out = useMemo(() => windows.flatMap((label) => areaFor(label) ?? []), [windows]);
  const outNow = useRef(out);
  outNow.current = out;
  /** What's showing in place of the songs. An area that's in another window isn't showing in this one. */
  const [wantsPage, setPage] = useState<Page>(null);
  const page = only ? pageOf(only) : wantsPage && out.includes(areaOf(wantsPage)) ? null : wantsPage;
  /** The area that takes up all of the window, below the buttons at the top. */
  const [wantsBig, setBig] = useState<Area | null>(null);
  /** The area that was touched last. */
  const [touched, setTouched] = useState<Area>(only ?? "decks");
  const [switches, setSwitches] = useState(start.switches);
  const [sound, setSound] = useState(start.sound);
  const [view, setView] = useState<View>(start.view ?? { list: null, source: null, sort: null });
  const zoomed = useWriting(view.writing);
  useKeys(view.keys);
  useKept(view.set);
  const settings = useSettings();
  useEffect(() => void document.documentElement.toggleAttribute("data-still", !settings.smooth), [settings.smooth]);
  const forNew = JSON.stringify(samplerRules(settings));
  useEffect(() => void (only || engine.samplerRules(samplerRules(settingsNow()))), [forNew]);
  const [progress, setProgress] = useState<Progress>(start.progress);
  const [finding, setFinding] = useState<number | null>(null);
  /** Where the music has got to, on the timeline with this number. */
  const [{ seconds: position, number: placed }, setPosition] = useState({ seconds: 0, number: -1 });
  const [search, setSearch] = useState("");
  /** The filter over the songs, while it's open. */
  const [sift, setSift] = useState<Sift | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  /** Files are being dragged in from outside, and where they are if they could be songs. */
  const [dropping, setDropping] = useState<{ at: Point | null } | null>(null);
  const [grabbed, setGrabbed] = useState<Grabbed | null>(null);
  /** Whether a visual is being made, which covers the player. */
  const [making, setMaking] = useState(false);
  /** The user's own visuals. They're looked for each time the visuals open. */
  const [visuals, setVisuals] = useState<MyVisuals>({ added: [], made: [] });

  const say = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setNotices((all) => [...all.filter((n) => n.text !== text), { id, text }].slice(-3));
    setTimeout(() => setNotices((all) => all.filter((n) => n.id !== id)), settingsNow().noteStays * 1000);
  }, []);
  /** Runs something in the engine, and says so if it goes wrong. */
  const attempt = useCallback(<T,>(work: Promise<T>) => void work.catch((e) => say(String(e))), [say]);

  /** Puts what this window is in the middle of where the next one can get it. */
  const keep = useRef<() => Promise<unknown>>(() => Promise.resolve());
  /** The windows on their way, so that asking twice doesn't open two. */
  const opening = useRef(new Set<Area>());
  /** Gives an area a window of its own, or brings that forward. */
  const openArea = useCallback(
    (area: Area) => {
      if (opening.current.has(area)) return;
      opening.current.add(area);
      const ready = outNow.current.includes(area) ? Promise.resolve() : keep.current();
      attempt(ready.then(() => engine.openArea(area, false, area === "effects" && settingsNow().fxFront)).finally(() => opening.current.delete(area)));
    },
    [attempt],
  );
  const goTo = useCallback(
    (page: Page) => {
      if (only) return;
      const area = areaOf(page);
      if (AREAS[area].apart || outNow.current.includes(area)) return openArea(area);
      setPage(page);
      setBig((big) => (big === area ? big : null));
    },
    [openArea],
  );
  /** Goes there to work in it, so the keys go along. */
  const openPage = (page: Page) => (goTo(page), AREAS[areaOf(page)].apart || out.includes(areaOf(page)) || setTouched(areaOf(page)));

  /** One of the studio's panels, if that's what this window is for. */
  const panel = only && AREAS[only].within === "studio" ? (only as PanelArea) : null;
  const far = useFarBoard(panel);
  /** Whether an area is this window's to look after. What isn't in a window of its own is the main one's. */
  const isHere = (area: Area) => (only ? only === area : !out.includes(area));
  const samplerHere = isHere("sampler");
  const working = useWork(samplerHere, say, setQuestion, (grabbed) => {
    const { grabGoes, grabPauses } = settingsNow();
    if (grabbed && grabPauses) only ? void emitTo("main", "main-do", { do: "quiet" } satisfies ForMain) : forMain.current({ do: "quiet" });
    if (grabbed && !grabGoes && !only) return say("Got it. It’s waiting in the sampler.");
    goTo("sampler");
    if (grabbed) setTouched("decks"); // so the space bar stops the tune it came from
    else if (only) setTouched(only);
  });
  const toSampler = (what: ForSampler) => {
    if (!samplerHere) return void emit("sampler-do", what);
    if (what.do === "grab") working.grab(what.seconds, what.from);
    else if (what.do === "song") working.openSong(what.id, what.title);
    else working.open(what.file);
  };
  const forSampler = useRef<(what: ForSampler) => void>(() => {});
  forSampler.current = (what) => {
    if (!samplerHere) return;
    // The main window only does it because the sampler isn't open yet, so it's no use looking at unless it has a question.
    if (only || working.unsaved) attempt(forward());
    toSampler(what);
  };
  useEffect(() => {
    const stop = listen<ForSampler>("sampler-do", (e) => forSampler.current(e.payload));
    return () => void stop.then((off) => off());
  }, []);

  const groove = useGroove(isHere("studio"), view.base ?? null, say, setQuestion);
  /** Puts a sample in the studio, and opens that if it wasn't. */
  const toStudio = (what: Carried, spot: Spot | null = null) => {
    if (what.unsaved) return saveFirst(spot);
    if (!isHere("studio")) return void emit("studio-put", { what, spot });
    void groove.put(what, spot, stepOf(view.snap ?? "beats", barOf(groove.groove))).then((clip) => clip && goTo("studio"));
  };
  const forStudio = useRef<(what: Carried, spot: Spot | null) => void>(() => {});
  forStudio.current = (what, spot) => isHere("studio") && toStudio(what, spot);
  useEffect(() => {
    const stop = listen<{ what: Carried; spot: Spot | null }>("studio-put", ({ payload: { what, spot } }) => forStudio.current(what, spot));
    return () => void stop.then((off) => off());
  }, []);

  const dj = useDj(now, !only);
  /** Which deck has the song that's playing. A song stays on the one it started on, and one from the DJ's decks stays there too. */
  const seated = useRef<Seats>({ on: 0, current: null, next: null });
  const inHands = now.hands?.decks.findIndex((d) => d?.id === now.current?.id);
  const seats = (seated.current = inHands === undefined ? seat(seated.current, now.current?.id ?? null, now.next?.id ?? null) : { on: inHands === 1 ? 1 : 0, current: now.current?.id ?? null, next: null });
  /** They're being worked by hand. */
  const inBooth = dj.on && !outside.on;
  /** Only the decks' waves are showing. The other pages need the room, unless there's something playing to be mixed. */
  const [slim, setSlim] = useState(false);
  const decksPlaying = useRef(false);
  decksPlaying.current = inBooth && now.playing;
  useLayoutEffect(() => setSlim(page !== null && !decksPlaying.current && settingsNow().slimDecks), [page]);

  // The settings know best which theme it is. Until they come, the last one this window had is used.
  useEffect(() => {
    if (!only) wear(checked(start.view?.theme) ?? GROOVEBOX);
  }, [start]);

  // ---- News from the engine ----

  const reload = useCallback(() => {
    attempt(
      engine.everything().then((all) => {
        setSongs(new Map(all.songs.map((s) => [s.id, s])));
        setLists(all.lists);
        setProgress(all.progress);
        setOutside(all.outside);
        setCable(all.cable);
        setEffects(all.effects);
        setWindows(all.open);
      }),
    );
  }, [attempt]);

  useEffect(() => {
    let heard = false;
    const me = getCurrentWindow().label;
    /** Something that was changed in another window. This one knows what it changed itself. */
    const shared = <T,>(what: string, take: (value: T) => void) => listen<Shared<T>>(what, (e) => e.payload.from !== me && take(e.payload.value));
    const stops = [
      listen<Now>("now", (e) => ((heard = true), setNow(e.payload))),
      listen<Outside>("outside", (e) => setOutside(e.payload)),
      listen<Cable>("cable", (e) => setCable(e.payload)),
      listen<EffectsNow>("effects", (e) => setEffects(e.payload)),
      listen<Song[]>("songs", (e) =>
        setSongs((old) => {
          const songs = new Map(old);
          for (const song of e.payload) songs.set(song.id, song);
          return songs;
        }),
      ),
      listen<number[]>("gone", (e) =>
        setSongs((old) => {
          const songs = new Map(old);
          for (const id of e.payload) songs.delete(id);
          return songs;
        }),
      ),
      listen<{ count: number; seconds: number }>("short", ({ payload: { count, seconds } }) => (!only || document.hasFocus()) && say(`Left out ${plural(count, "file")} ${under(seconds)}. To keep them, change Leave out short files in Options, then add the folder again.`)),
      listen("library", reload),
      listen<{ progress: Progress; finding: number | null }>("beats", (e) => {
        setProgress(e.payload.progress);
        setFinding(e.payload.finding);
      }),
      // The main window says it, and so does another if that's the one being used.
      listen<string>("notice", (e) => (!only || document.hasFocus()) && say(e.payload)),
      listen<string[]>("open-areas", (e) => setWindows(e.payload)),
      listen<List[]>("lists", (e) => setLists(e.payload)),
      shared<Partial<View>>("view", (part) => setView((old) => ({ ...old, ...part }))),
      shared<Switches>("switches", setSwitches),
      shared<Sound>("sound", (sound) => waiting.current || setSound(sound)),
    ];
    // Once listening, catch up with anything that changed while the window was opening.
    void Promise.all(stops).then(() => {
      reload();
      attempt(
        engine.everything().then((all) => {
          if (!heard) setNow(all.now);
          if (!only) return;
          if (all.view) setView(all.view);
          setSwitches(all.switches);
          setSound(all.sound);
        }),
      );
    });
    return () => stops.forEach((stop) => stop.then((off) => off()));
  }, [reload, say, attempt]);

  const onNow = useRef(now.number);
  onNow.current = now.number;
  useEffect(() => {
    if (only) return; // nothing there shows it
    const timer = setInterval(() => {
      if (document.hidden) return;
      engine.position().then(([number, seconds]) => number === onNow.current && setPosition((old) => (old.number === number && old.seconds === seconds ? old : { seconds, number })), () => {});
    }, 150);
    return () => clearInterval(timer);
  }, []);

  // ---- Lists and order ----

  const songsIn = useCallback(
    (list: ListId) => {
      if (list === null) return [...songs.values()];
      const ids = lists.find((l) => l.id === list)?.songs ?? [];
      return ids.flatMap((id) => songs.get(id) ?? []);
    },
    [songs, lists],
  );
  /** The songs that are here more than once, while they're being looked through. */
  const [found, setFound] = useState<Copy[][] | null>(null);
  const copies = useMemo(() => found && stillHere(found, songs), [found, songs]);
  const copyFiles = useMemo(() => copies && new Map(copies.flat().map((copy) => [copy.id, copy])), [copies]);
  const { hideMissing, keysAs, searchIn } = settings;
  const inView = useMemo(() => {
    if (!copies) return sorted(songsIn(view.list).filter((s) => !hideMissing || !s.missing), view.sort);
    // The copies of a song stay together, whatever they're sorted by.
    const groups = new Map(copies.map((group) => [group[0].id, group]));
    return sorted(copies.map((group) => songs.get(group[0].id)!), view.sort).flatMap((best) => groups.get(best.id)!.map((copy) => songs.get(copy.id)!));
  }, [copies, songs, songsIn, view.list, view.sort, hideMissing, keysAs]);
  const played = useMemo(() => new Set(now.played), [now.played]);
  const shown = useMemo(() => {
    const words = plainText(search).split(/\s+/).filter(Boolean);
    const sifting = !copies && sift && sifts(sift);
    if (words.length === 0 && !sifting) return inView;
    return inView.filter((s) => {
      if (sifting && !passes(s, sift, played)) return false;
      const text = plainText(searchIn === "files" ? `${s.title} ${s.artist} ${s.path}` : `${s.title} ${s.artist}`);
      return words.every((word) => text.includes(word));
    });
  }, [inView, search, sift, copies, played, searchIn]);

  const change = useCallback((part: Partial<View>) => {
    setView((old) => ({ ...old, ...part }));
    void engine.changeView(part);
  }, []);

  // The engine plays on through the list in the order it's shown.
  const sentOrder = useRef("");
  const sendOrder = useCallback((ids: number[]) => {
    const text = ids.join();
    if (text === sentOrder.current) return;
    sentOrder.current = text;
    void engine.press({ do: "order", songs: ids });
  }, []);
  useEffect(() => {
    if (only) return;
    const timer = setTimeout(() => sendOrder(sorted(songsIn(view.source), view.sort).map((s) => s.id)), 400);
    return () => clearTimeout(timer);
  }, [songsIn, view.source, view.sort, sendOrder]);

  // ---- Actions ----

  const playFromHere = useCallback(() => {
    change({ source: view.list });
    sendOrder(inView.map((s) => s.id));
  }, [change, sendOrder, view.list, inView]);
  const play = (song: number) => {
    playFromHere();
    void engine.press({ do: "play", song });
  };
  const toggle = useCallback(() => {
    if (outside.on) {
      if (outside.canToggle) void engine.outside("toggle");
      return;
    }
    if (!now.current && now.queue.length === 0) playFromHere();
    void engine.press({ do: "toggle" });
  }, [now.current, now.queue.length, playFromHere, outside.on, outside.canToggle]);
  const queueSongs = (ids: number[], next = false) => void engine.press({ do: "queue", songs: ids, next });
  /** Puts a song on a deck, unless that's playing and they'd rather it wasn't stopped. */
  const loadOn = (side: 0 | 1, song: number) => {
    const go = () => void engine.booth({ do: "load", side, song });
    const { loadOver } = settingsNow();
    if (loadOver === "yes") return go();
    attempt(
      engine.boothSides().then((all) => {
        if (!all[side].playing) go();
        else if (loadOver === "no") say(`Deck ${side + 1} is playing. Stop it first, or change this in Options.`);
        else setQuestion({ title: `Change the song on deck ${side + 1}?`, text: "It’s playing at the moment, and it’ll stop.", yes: "Change it", act: go });
      }),
    );
  };
  const dropSongs = (zone: Zone, ids: number[]) => {
    if (ids.length === 0) return;
    if (inBooth && zone !== "queue") loadOn(zone === "now" ? 0 : 1, ids[0]);
    else if (zone === "now") {
      play(ids[0]);
      if (ids.length > 1) queueSongs(ids.slice(1), true);
    } else queueSongs(ids, zone === "next");
  };
  const latestDrop = useRef(dropSongs);
  latestDrop.current = dropSongs;

  // Songs can be dragged here from the main window, when this one has the queue.
  const carried = useCarried({ takes: (what) => only === "queue" && !!what.songs, onDrop: (what) => queueSongs(what.songs!) });

  const waits = useRef(false);
  waits.current = progress.paused;
  const add = useCallback(
    (paths: string[], zone: Zone | null = null) => {
      if (paths.length === 0) return;
      attempt(
        engine.addSongs(paths).then((added) => {
          if (zone) latestDrop.current(zone, added.songs);
          const parts = [];
          if (added.new > 0) parts.push(`Added ${plural(added.new, "song")}.${added.new < 20 ? "" : waits.current ? " Press BPM above the songs when you want their BPMs." : " Press BPM above the songs to stop finding their BPMs."}`);
          else if (added.already > 0 && added.short === 0) zone || parts.push("Those songs are already here.");
          else if (added.unsupported === 0 && added.short === 0) parts.push("No songs were found there.");
          if (added.short > 0) parts.push(`${plural(added.short, "short file")} stayed out. You can change that in Options.`);
          if (added.unsupported > 0) parts.push(`${plural(added.unsupported, "file")} can’t be played here, such as Musepack or DSD.`);
          if (parts.length > 0) say(parts.join(" "));
        }),
      );
    },
    [attempt, say],
  );
  const addFolder = () => attempt(open({ directory: true, multiple: true, title: "Add folders of songs" }).then((found) => add(found ?? [])));

  const openVisuals = useCallback(() => attempt(engine.openVisuals()), [attempt]);
  const visualsOpen = windows.includes("visuals");
  const make = useCallback(() => {
    attempt(engine.visuals().then(setVisuals));
    setMaking(true);
  }, [attempt]);
  const categories = useMemo(() => [...new Set(visuals.made.map((m) => m.category).filter(Boolean))], [visuals]);
  const liked = view.liked ?? NONE;
  // A category that has gone isn't worth sticking to.
  const gone = (to: Watch) => (to.startsWith("in:") && !categories.includes(to.slice(3))) || (to === "liked" && liked.length === 0) || (to.startsWith("built:") && !BUILT_IN.some((b) => to === `built:${b.id}`));
  const watch: Watch = view.visuals && !gone(view.visuals) ? view.visuals : "all";
  const [mine, source] = useMemo((): [string[], Source] => {
    const inside = watch.startsWith("in:") ? watch.slice(3) : null;
    const made = visuals.made.filter((m) => inside === null || m.category === inside).map((m) => m.path);
    return inside === null ? [[...made, ...visuals.added], watch as Source] : [made, "mine"];
  }, [visuals, watch]);
  const choices = useMemo(() => {
    const count = visuals.made.length + visuals.added.length;
    const builtIn = BUILT_IN.reduce((sum, b) => sum + b.count, 0);
    const named = (value: Watch, name: string, count: number) => ({ value, name: `${name} (${count.toLocaleString("en-GB")})` });
    return [
      named("all", "All visuals", count + builtIn),
      ...(liked.length > 0 ? [named("liked", "Favourites", liked.length)] : []),
      ...(count > 0 ? [named("mine", "My visuals", count)] : []),
      ...categories.map((c) => named(`in:${c}`, c, visuals.made.filter((m) => m.category === c).length)),
      ...(count > 0 ? [named("builtIn", "Built-in visuals", builtIn)] : []),
      ...BUILT_IN.map((b) => named(`built:${b.id}`, b.name, b.count)),
    ];
  }, [visuals, categories, liked]);
  const addVisuals = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      attempt(
        engine.visuals(paths).then((all) => {
          const count = all.added.length - visuals.added.length;
          if (count > 0) {
            say(`Added ${plural(count, "visual")}.`);
            change({ visuals: "mine" });
          } else {
            say(all.added.length > 0 ? "No new Milkdrop files were found there." : "No Milkdrop files (.milk) were found there.");
          }
          setVisuals(all);
          if (all.added.length > 0) openVisuals();
        }),
      );
    },
    [attempt, change, say, openVisuals, visuals.added.length],
  );

  useEffect(() => {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const scale = window.devicePixelRatio || 1;
      const at = payload.type === "leave" ? null : { x: payload.position.x / scale, y: payload.position.y / scale };
      if (payload.type === "enter") {
        const songs = !only && !making && !payload.paths.some((p) => /\.milk$/i.test(p));
        setDropping(payload.paths.length > 0 ? { at: songs ? at : null } : null);
      }
      if (payload.type === "over") setDropping((old) => old && { at: old.at && at });
      if (payload.type === "leave" || payload.type === "drop") setDropping(null);
      // One picture is for the visual that's being made, which looks out for it itself.
      if (payload.type === "drop" && !(making && payload.paths.some(isPicture))) {
        const milk = payload.paths.length > 0 && payload.paths.every((p) => /\.milk$/i.test(p));
        if (milk && only) void emitTo("main", "visuals-ask", { do: "add", paths: payload.paths } satisfies FromVisuals);
        else if (milk) addVisuals(payload.paths);
        else add(payload.paths, only === "queue" ? "queue" : only || making || !at ? null : zoneAt(at, false));
      }
    });
    return () => void stop.then((off) => off());
  }, [add, addVisuals, making]);

  // ---- The visuals' own window ----

  const showing = useMemo((): Showing => ({ mine, source, watch, choices, canForget: visuals.added.length > 0, liked, names: view.names ?? true, stay: view.stay ?? 30, writing: view.writing, keys: view.keys, set: view.set }), [mine, source, watch, choices, visuals, liked, view.names, view.stay, view.writing, view.keys, view.set]);
  useEffect(() => {
    if (!only) void emitTo("visuals", "visuals-showing", showing);
  }, [showing]);
  const fromVisuals = useRef<(ask: FromVisuals) => void>(() => {});
  fromVisuals.current = (ask) => {
    if (ask.do === "ready") {
      void emitTo("visuals", "now", now);
      void emitTo("visuals", "outside", outside);
      // There may be new ones since last time. Setting them sends them on.
      attempt(engine.visuals().then(setVisuals));
    } else if (ask.do === "watch") change({ visuals: ask.watch });
    else if (ask.do === "names") change({ names: ask.on });
    else if (ask.do === "like") change({ liked: ask.on ? [...liked, ask.id] : liked.filter((id) => id !== ask.id) });
    else if (ask.do === "stay") change({ stay: ask.stay });
    else if (ask.do === "add") addVisuals(ask.paths);
    else if (ask.do === "toggle") toggle();
    else if (ask.do === "say") say(ask.text);
    else if (ask.do === "make") {
      attempt(forward());
      make();
    } else if (ask.do === "choose") {
      attempt(forward());
      attempt(open({ directory: true, multiple: true, title: "Add folders of Milkdrop files" }).then((found) => addVisuals(found ?? [])));
    } else if (ask.do === "forget") {
      attempt(engine.forgetVisuals().then(() => setVisuals((all) => ({ ...all, added: [] }))));
      change({ visuals: "all" });
      say("The files you added were taken off the list. They’re still on your PC.");
    }
  };
  // The maths window goes with the creator. One that was still opening when the creator closed
  // missed that, so it's told when it asks.
  useEffect(() => {
    if (making || only) return;
    const stop = listen("maths-ask", () => void emitTo("maths", "maths-over"));
    return () => void stop.then((off) => off());
  }, [making]);
  useEffect(() => {
    if (only) return;
    const stop = listen<FromVisuals>("visuals-ask", (e) => fromVisuals.current(e.payload));
    return () => void stop.then((off) => off());
  }, []);

  const changeSwitches = (switches: Switches) => {
    setSwitches(switches);
    void engine.setSwitches(switches);
  };
  // Dragging a slider makes a lot of changes, so only the latest is sent, 25 times a second.
  const waiting = useRef<{ sound: Sound; timer: number } | null>(null);
  const changeSound = (sound: Sound) => {
    setSound(sound);
    if (waiting.current) {
      waiting.current.sound = sound;
      return;
    }
    const timer = window.setTimeout(() => {
      attempt(engine.setSound(waiting.current!.sound));
      waiting.current = null;
    }, 40);
    waiting.current = { sound, timer };
  };

  const newList = (name: string, songs: number[] = []) =>
    attempt(engine.changeList({ do: "new", name, songs }).then((lists) => (setLists(lists), songs.length === 0 && show(lists[lists.length - 1].id))));
  const show = (list: ListId) => {
    openPage(null);
    setFound(null);
    change({ list });
    if (settingsNow().searchClears) setSearch("");
    setSift(null);
    setSelected(new Set());
  };
  /** A filter that was saved goes over the whole library. */
  const showFilter = ({ sift }: SavedSift) => (show(null), setSift(sift));
  const [namingFilter, setNamingFilter] = useState(false);
  const filters = view.sifts ?? [];
  const openSite = (site: Site, browser: boolean) => attempt(engine.openOnline(site, browser));
  const forgetSites = () =>
    setQuestion({
      title: "Sign out of all sites?",
      text: "Every site you opened here will forget you on this PC. Your accounts aren’t changed, and neither is your web browser.",
      yes: "Sign out",
      act: () => attempt(engine.forgetOnline().then(() => say("Signed out of all sites."))),
    });

  const deleteList = (list: List) =>
    setQuestion({
      title: `Delete ${list.name}?`,
      text: "The songs stay in your library.",
      yes: "Delete list",
      act: () => {
        attempt(engine.changeList({ do: "delete", list: list.id }).then(setLists));
        change({ ...(view.list === list.id && { list: null }), ...(view.source === list.id && { source: null }) });
      },
    });

  /**
   * Takes out every song that's here more than once, or only the ones like these, with one question for all of them.
   * They show behind it with the extra ones picked, so they can be looked through first.
   */
  const findCopies = (ids: number[] = []) =>
    attempt(
      engine.copies(ids).then((groups) => {
        if (groups.length === 0) return say("No duplicates were found.");
        openPage(null);
        setSearch("");
        setSift(null);
        setFound(groups);
        setSelected(new Set(extras(groups)));
        removeCopies(new Set(extras(groups)), groups, "Look through them first");
      }),
    );
  /** The same for the whole list that's showing. */
  const removeDuplicates = () => (view.list === null ? findCopies() : inView.length > 0 ? findCopies(inView.map((s) => s.id)) : say("This list is empty."));
  const closeCopies = () => (setFound(null), setSelected(new Set()));
  const removeCopies = (ids: Set<number>, from = copies ?? [], no?: string) => {
    const going = swaps(from, ids);
    const count = going.reduce((sum, { remove }) => sum + remove.length, 0);
    if (count === 0) return;
    setQuestion({
      title: `Remove ${plural(count, "duplicate")}?`,
      text: `${no ? "The best one of each song stays, and takes" : "One of each song always stays, and takes"} the place of the others in your lists. The files stay on your PC.`,
      yes: "Remove",
      no,
      act: () => attempt(engine.removeCopies(going).then((gone) => (closeCopies(), say(`Removed ${plural(gone, "duplicate")}.`)))),
    });
  };
  // There's nothing left to look through once they've all gone.
  useEffect(() => {
    if (copies?.length === 0) setFound(null);
  }, [copies]);
  const findAllBeats = () => attempt(engine.findBeats([...songs.values()].filter((s) => !s.checked && !s.missing).map((s) => s.id)));
  const stopFinding = () => attempt(engine.pauseBeats(true));
  /** Finds the beats of the ones that haven't been done. */
  const findBeats = (ids: number[]): MenuItem[] => {
    const todo = ids.filter((id) => songs.get(id)?.checked === false && !songs.get(id)?.missing);
    return todo.length > 0 ? [{ name: ids.length === 1 ? "Find the BPM" : `Find BPMs (${plural(todo.length, "song")})`, act: () => attempt(engine.findBeats(todo)) }] : [];
  };

  const removeSelected = (ids = [...selected], asks = false) => {
    if (copies) return removeCopies(new Set(ids));
    const list = view.list;
    if (list !== null) {
      attempt(engine.changeList({ do: "remove", list, songs: ids }).then(setLists));
      setSelected(new Set());
      return;
    }
    const go = () => {
      attempt(engine.removeSongs(ids));
      setSelected(new Set());
    };
    if (!asks && !settingsNow().askRemove) return go();
    setQuestion({
      title: `Remove ${ids.length === 1 ? (songs.get(ids[0])?.title ?? "this song") : plural(ids.length, "song")}?`,
      text: "They’ll go from the library, your lists and the queue. The files stay on your PC.",
      yes: "Remove",
      act: go,
    });
  };

  /** Everything that the filter and the search have picked out. It always asks, as it can be hundreds. */
  const removeShown = () => {
    const ids = shown.map((s) => s.id);
    const list = view.list;
    if (list === null) return removeSelected(ids, true);
    setQuestion({
      title: `Take ${plural(ids.length, "song")} out of ${nameOf(list)}?`,
      text: "They stay in your library.",
      yes: "Take out",
      act: () => (attempt(engine.changeList({ do: "remove", list, songs: ids }).then(setLists)), setSelected(new Set())),
    });
  };

  const loadItems = (song: number): MenuItem[] => ([0, 1] as const).map((side) => ({ name: `Load on deck ${side + 1}`, act: () => loadOn(side, song) }));
  const sampleSong = (song: Song) =>
    (song.seconds ?? 0) > LONGEST_SAMPLE + 1
      ? say(`The Sampler takes sounds up to ${LONGEST_SAMPLE / 60} minutes long. Play this one and press Grab to catch a part of it.`)
      : toSampler({ do: "song", id: song.id, title: song.title });
  const mark = (song: number, { mixIn, mixOut }: Points) => attempt(engine.markMix(song, mixIn, mixOut));
  /** For marking where Auto mix brings a song in and takes it out. */
  const pointItems = (song: Song, at: number | null): MenuItem[] => [
    ...(at === null
      ? []
      : [
          { name: `Bring it in at ${clock(at)}`, act: () => mark(song.id, marked(song, "mixIn", at)) },
          { name: `Mix out of it at ${clock(at)}`, act: () => mark(song.id, marked(song, "mixOut", at)) },
        ]),
    ...(song.mixIn !== null || song.mixOut !== null ? [{ name: "Forget its mix points", act: () => mark(song.id, NO_POINTS) }] : []),
  ];
  const points = {
    of: (id: number): Points => songs.get(id) ?? NO_POINTS,
    onMenu: (e: MouseEvent, id: number, at: number) => {
      const song = songs.get(id);
      if (song) setMenu({ x: e.clientX, y: e.clientY, items: [{ name: "Auto mix", heading: true }, ...pointItems(song, at)] });
    },
  };
  /** How far the song that's playing has got, if it's this one. */
  const reached = (song: Song) => (!now.hands && now.current?.id === song.id && placed === now.number && position < now.current.seconds ? position : null);
  const songMenu = (e: MouseEvent, song: Song) => {
    e.preventDefault();
    const ids = selected.has(song.id) ? shown.filter((s) => selected.has(s.id)).map((s) => s.id) : [song.id];
    const isIn = ids.length === 1 ? lists.filter((l) => l.id !== view.list && l.songs.includes(song.id)) : [];
    const items: MenuItem[] = [
      ...(inBooth ? loadItems(song.id) : [{ name: "Play now", act: () => play(song.id) }]),
      { name: "Play next", act: () => queueSongs(ids, true) },
      { name: "Add to queue", act: () => queueSongs(ids) },
      "line",
      { name: "Add to list", heading: true },
      ...lists
        .filter((l) => l.id !== view.list && !(ids.length === 1 && l.songs.includes(song.id)))
        .map((l) => ({ name: l.name, act: () => attempt(engine.changeList({ do: "add", list: l.id, songs: ids }).then(setLists)) })),
      { name: "New list…", act: () => setListFor(ids) },
      ...(isIn.length > 0 ? [{ name: "Go to a list it’s in", heading: true }, ...isIn.map((l) => ({ name: l.name, act: () => (show(l.id), setSelected(new Set([song.id]))) }))] : []),
      "line",
      ...(ids.length === 1
        ? [
            { name: "Open in the Sampler", off: song.missing, act: () => sampleSong(song) },
            { name: "Show in folder", off: song.missing, act: () => attempt(engine.showSong(song.id)) },
          ]
        : []),
      ...(ids.length === 1 ? pointItems(song, reached(song)) : []),
      ...findBeats(ids),
      ...(song.bpm && ids.length === 1 ? [{ name: "Fix the beat…", act: () => setFixing(song.id) }] : []),
      ...(copies ? [] : [{ name: ids.length === 1 ? "Remove all duplicates…" : `Remove duplicates of these ${ids.length} songs…`, danger: true, act: () => (ids.length === 1 ? removeDuplicates() : findCopies(ids)) }]),
      { name: copies ? "Remove as a duplicate…" : view.list === null ? "Remove from library…" : "Remove from this list", danger: true, act: () => removeSelected(ids) },
    ];
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  /** The songs that a new list is being named for. */
  const [listFor, setListFor] = useState<number[] | null>(null);

  // ---- The areas of the window ----

  const layout = view.layout ?? PLAIN;
  /** The sampler and the studio are programs of their own, so the decks' keys don't work in them. */
  const apart = only === "sampler" || only === "studio" || !!panel;
  const spinning = !only && !!view.turntables && !outside.on && !dj.on;
  /** The queue's side has nothing to show while that's in another window. */
  const folded = out.includes("queue") && !layout.folded.includes("right") ? [...layout.folded, "right" as const] : layout.folded;
  const settled = settle(touched, { page, turntables: spinning, folded, big: page === "options" ? "options" : wantsBig, dj: !only && !outside.on });
  const { big, active } = only ? { big: only, active: touched === "decks" ? touched : only } : settled;
  const space = making ? "tune" : active === "sampler" && working.work ? "sample" : panel || (active === "studio" && groove.groove.clips.length > 0) ? "groove" : inBooth ? "deck" : "tune";
  const changeLayout = (part: Partial<Layout>) => change({ layout: { ...layout, ...part } });
  const look = view.sampler ?? LOOK;
  const makeBig = (area: Area | null) => only || setBig(area);
  keep.current = () => Promise.all([working.keep(), groove.keep()]);
  const catching = {
    cable,
    onGrab: () => toSampler({ do: "grab", seconds: view.grab ?? GRAB, from: outside.on ? outside.title : (now.current?.title ?? undefined) }),
    onCable: () => attempt(engine.cable(!cable.on).then(() => say(cable.on ? "Other apps are playing as usual again." : "Your browser and other apps now play through the Groovebox, so Grab can catch them."))),
  };
  const areas = {
    active, big, space, only,
    catching: <Catch word="Grab now" {...catching} />,
    sizes: layout.sizes,
    onBig: (area: Area | null) => (makeBig(area), area && setTouched(area)),
    onFold: (panel: "left" | "right") => (panel === "right" && out.includes("queue") ? attempt(engine.openArea("queue")) : changeLayout({ folded: fold(layout.folded, panel) })),
    onPop: (area: Area) => {
      // The studio's panels go from there to a window, and from that back into the studio.
      if (area !== only) return openArea(area);
      if (panel) return void sendBack(panel);
      void emitTo("main", "main-do", { do: "show", area } satisfies ForMain);
      putAway.current();
    },
    onSizes: (sizes: Layout["sizes"]) => changeLayout({ sizes }),
  } as const;
  const putAway = useRef(() => {});
  putAway.current = () => attempt(keep.current().then(() => getCurrentWindow().close()));
  /** The areas that the main window has asked for, so it knows where they're to go. */
  const asked = useRef(new Set<Area>());
  /** Works the decks by hand, or lets the songs mix themselves. The main window does it, as it has the mixer. */
  const mixByHand = (on: boolean) => {
    if (only) return void emitTo("main", "main-do", { do: "dj", on } satisfies ForMain);
    if (outside.on || dj.on === on) return;
    if (on) {
      // Past the middle of a mix it's the next song that's taken along.
      const across = now.mix && now.next && position > (now.mix.mixStart + now.mix.settled) / 2;
      dj.turnOn(true, across ? (seats.on === 0 ? 1 : 0) : seats.on);
    } else dj.turnOn(false);
    change({ auto: !on });
  };
  const forMain = useRef<(what: ForMain) => void>(() => {});
  forMain.current = (what) => {
    if (what.do === "deck") return dj.play(dj.last);
    if (what.do === "dj") return mixByHand(what.on);
    if (what.do === "quiet") {
      if (outside.on) return; // that isn't the Groovebox's own
      if (now.hands) return attempt(engine.boothSides().then((all) => all.forEach(({ playing }, side) => playing && dj.play(side as 0 | 1))));
      return now.playing ? toggle() : undefined;
    }
    if (what.do === "key") {
      if (making) return;
      const deckDoes = doneBy("decks")[what.id];
      if (deckDoes) return deckDoes();
      // It's to be looked at, unless that's in another window.
      if (!["mixNow", "skip", "sampler", "studio", "effects"].includes(what.id)) attempt(forward());
      if (what.id === "shortcuts") return showKeys(what.from);
      return doing.current[what.id]?.();
    }
    asked.current.add(what.area);
    if (what.area === "queue") {
      if (layout.folded.includes("right")) changeLayout({ folded: fold(layout.folded, "right") });
    } else {
      setPage(pageOf(what.area)); // which shows once the other window has gone
      setBig(null);
    }
    setTouched(what.area);
    attempt(forward());
  };
  useEffect(() => {
    const stop = only ? listen<Area>("put-away", (e) => e.payload === only && putAway.current()) : listen<ForMain>("main-do", (e) => forMain.current(e.payload));
    return () => void stop.then((off) => off());
  }, []);
  // One that was closed comes back here, unless there's something else in its place or it's never in this window.
  const wasOut = useRef(out);
  useEffect(() => {
    const back = wasOut.current.filter((area) => !out.includes(area));
    wasOut.current = out;
    for (const area of back) {
      if (only || asked.current.delete(area)) continue;
      if (!settingsNow().comesBack) {
        if (area === "queue" && !layout.folded.includes("right")) changeLayout({ folded: fold(layout.folded, "right") });
        continue;
      }
      if (!AREAS[area].apart && wantsPage === null && pageOf(area)) goTo(pageOf(area));
    }
  }, [out, goTo, wantsPage]);
  /** Gives windows of their own to these areas and no others, each on its own screen if there are enough. */
  const spread = async (areas: Area[], visuals = false) => {
    for (const area of out.filter((area) => !areas.includes(area) && !AREAS[area].within)) {
      asked.current.add(area);
      void emit("put-away", area);
    }
    const opening = areas.filter((area) => !out.includes(area));
    const showVisuals = visuals && !windows.includes("visuals");
    if (opening.length === 0 && !showVisuals) return;
    await keep.current();
    const { shareScreens } = settingsNow();
    for (const area of opening) await engine.openArea(area, shareScreens, area === "effects" && settingsNow().fxFront);
    if (showVisuals) await engine.openVisuals(shareScreens);
    await getCurrentWindow().setFocus();
    if (!shareScreens) return;
    const screens = (await availableMonitors()).length;
    if (screens < 1 + areas.filter((area) => !AREAS[area].within).length + (visuals ? 1 : 0)) say(`The windows are sharing ${plural(screens, "screen")}, so one may be behind another.`);
  };
  const applyLayout = (saved: SavedLayout, sizes: Layout["sizes"]) => {
    const { turntables, folded = layout.folded, look: newLook, visuals } = saved;
    const { page, big, out: apart, opens } = windowsOf(saved);
    if (apart) {
      setPage(page); // even if it's in another window, as that's about to go
      attempt(spread(apart, visuals));
    } else {
      goTo(page);
      if (opens) openArea(opens);
    }
    setBig(big);
    setTouched(big ?? areaOf(page));
    change({ layout: { folded, sizes }, ...(turntables !== undefined && { turntables }), ...(newLook && { sampler: { ...look, ...newLook } }) });
  };
  const [namingLayout, setNamingLayout] = useState(false);

  // ---- Opening and closing the Groovebox ----

  useEffect(() => {
    if (only) return;
    const { opensWindows, opensVisuals } = settingsNow();
    if (!opensWindows && !opensVisuals) return;
    const open = async () => {
      const last = opensWindows ? await engine.lastWindows() : [];
      for (const label of last) {
        const area = areaFor(label);
        if (area) await engine.openArea(area, false, area === "effects" && settingsNow().fxFront);
      }
      if (opensVisuals || last.includes("visuals")) await engine.openVisuals();
      if (opensVisuals || last.length > 0) await forward();
    };
    attempt(open());
  }, [attempt]);
  useEffect(() => {
    if (only) return;
    const stop = listen("ask-close", () => {
      attempt(forward());
      setQuestion({ title: "Close the Groovebox?", text: "Music is still playing, and it’ll stop.", yes: "Close it", no: "Keep playing", act: () => attempt(engine.closeAnyway()) });
    });
    return () => void stop.then((off) => off());
  }, [attempt]);

  // ---- A file of every option ----

  const FILES = [{ name: "Groovebox settings", extensions: ["groovesettings"] }];
  const saveOptions = () =>
    attempt(save({ title: "Save every option", defaultPath: "My Groovebox.groovesettings", filters: FILES }).then(async (path) => {
      if (!path) return;
      await engine.saveSettings(path, optionsText(view, switches, sound));
      say("Saved. Your songs, lists and samples aren’t in it.");
    }));
  const openOptions = () =>
    attempt(open({ title: "Open settings", filters: FILES }).then(async (path) => {
      if (!path) return;
      const found = optionsFrom(await engine.openSettings(path), PLAIN_SWITCHES);
      if (!found) return say("That isn’t a file of Groovebox settings.");
      setQuestion({
        title: "Use these settings?",
        text: "They take the place of all your options now. Your songs, lists and samples aren’t touched.",
        yes: "Use them",
        act: () => {
          // The ones that aren't in the file were as they start when it was saved, apart from the three that are about this PC.
          const { speakers, base, songList, ...plain } = everythingBack({ ...optionsNow, pads: null, grooves: [], speakers: [] }).view;
          change({ ...plain, ...found.view });
          changeSwitches({ ...PLAIN_SWITCHES, ...found.switches });
          changeSound({ ...sound, ...found.sound });
          if (found.view.theme) wear(found.view.theme);
        },
      });
    }));
  const openFolder = { samples: engine.openMySamples, grooves: engine.openMyGrooves, visuals: engine.openMyVisuals, themes: engine.openMyThemes, racks: engine.openMyRacks };
  /** What the Menu button at the top drops down. */
  const showMain = (e: MouseEvent<HTMLElement>) => {
    if (menu?.main) return setMenu(null);
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    const at = { x: left, y: bottom + 4 };
    setMenu({
      ...at,
      main: true,
      items: [
        { name: "Auto mix", on: !dj.on, off: outside.on, act: () => mixByHand(false) },
        { name: "DJ", on: dj.on, off: outside.on, act: () => mixByHand(true) },
        "line",
        { name: "Turntables", icon: "turntable", on: !!view.turntables, off: dj.on, act: () => change({ turntables: !view.turntables }) },
        { name: "Effects", icon: "effects", does: "effects", on: out.includes("effects"), act: () => goTo("effects") },
        { name: "Layouts…", icon: "layout", act: () => showLayouts(at) },
        "line",
        { name: "Visuals", icon: "visuals", does: "visuals", act: openVisuals },
        { name: "Make a visual", icon: "make", act: make },
        "line",
        { name: "Options", icon: "options", does: "options", on: page === "options", act: () => goTo(page === "options" ? null : "options") },
      ],
    });
  };
  const showLayouts = (at: { x: number; y: number }) => {
    const mine = view.layouts ?? [];
    setMenu({
      ...at,
      items: [
        { name: "Suggested layouts", heading: true },
        ...SUGGESTIONS.map((s) => ({ name: s.name, act: () => applyLayout(s, { ...layout.sizes, ...s.sizes }) })),
        { name: "The sampler", heading: true },
        ...SAMPLERS.map((s) => ({ name: s.name, on: out.includes("sampler") && look.plan === s.look?.plan, act: () => applyLayout(s, { ...layout.sizes, ...s.sizes }) })),
        { name: "My layouts", heading: true },
        ...mine.map((l) => ({ name: l.name, act: () => applyLayout(l, l.sizes) })),
        { name: "Save this layout…", act: () => setNamingLayout(true) },
        ...(mine.length > 0
          ? [{
              name: "Delete one of mine…",
              act: () => setMenu({ ...at, items: [{ name: "Delete which one?", heading: true }, ...mine.map((l) => ({ name: l.name, danger: true, act: () => change({ layouts: mine.filter((m) => m !== l) }) }))] }),
            }]
          : []),
        "line",
        { name: "Show the library", does: "library", on: !layout.folded.includes("left"), act: () => areas.onFold("left") },
        { name: "Show the queue", does: "queue", on: !folded.includes("right"), act: () => areas.onFold("right") },
        "line",
        { name: "Back to normal", act: () => (setBig(null), change({ layout: PLAIN }), attempt(spread([]))) },
      ],
    });
  };
  /** Whether the setting being named is for the eighteen bands or the five. */
  const [namingPreset, setNamingPreset] = useState<boolean | null>(null);
  const showPresets = (e: MouseEvent<HTMLElement>, many = sound.many) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    const [at, mine] = [{ x: left, y: bottom + 4 }, view.presets ?? []];
    setMenu({
      ...at,
      items: [
        { name: "Standard", heading: true },
        ...STANDARD.map(({ name, gains }) => ({ name, gains: standard(gains, many) })).map(({ name, gains }) => ({ name, on: isUsing(sound, gains), act: () => changeSound(use(sound, gains)) })),
        { name: "Mine", heading: true },
        ...mine.map((p) => ({ name: p.name, on: isUsing(sound, p), act: () => changeSound(use(sound, p)) })),
        { name: "Save this one…", act: () => setNamingPreset(many) },
        ...(mine.length > 0
          ? [{
              name: "Delete one of mine…",
              act: () => setMenu({ ...at, items: [{ name: "Delete which one?", heading: true }, ...mine.map((p) => ({ name: p.name, danger: true, act: () => change({ presets: mine.filter((m) => m !== p) }) }))] }),
            }]
          : []),
      ],
    });
  };
  const [namingRack, setNamingRack] = useState(false);
  const showRacks = (e: MouseEvent<HTMLElement>) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    const [at, mine] = [{ x: left, y: bottom + 4 }, effects.saved];
    setMenu({
      ...at,
      items: [
        { name: "Saved effects", heading: true },
        ...mine.map((name) => ({ name, act: () => void engine.effects({ do: "use", name }) })),
        ...(effects.plugins.length > 0 || mine.length === 0 ? [{ name: "Save these ones…", act: () => (effects.plugins.length > 0 ? setNamingRack(true) : say("Add a plugin first, and then you can save it.")) }] : []),
        ...(mine.length > 0
          ? [{
              name: "Delete one of mine…",
              act: () => setMenu({ ...at, items: [{ name: "Delete which one?", heading: true }, ...mine.map((name) => ({ name, danger: true, act: () => void engine.effects({ do: "forget", name }) }))] }),
            }]
          : []),
      ],
    });
  };
  useEffect(() => {
    const touch = (e: Event) => {
      const area = (e.target as Element).closest?.<HTMLElement>("[data-area]")?.dataset.area;
      if (area) setTouched(area as Area);
    };
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("focusin", touch);
    return () => {
      window.removeEventListener("pointerdown", touch, true);
      window.removeEventListener("focusin", touch);
    };
  }, []);
  const bigger = useRef(makeBig);
  bigger.current = makeBig;
  /** The page that Options was opened from, which is where it goes back to. */
  const cameFrom = useRef<Page>(null);
  useEffect(() => void (page !== "options" && (cameFrom.current = page)), [page]);
  const leaveOptions = useRef(() => {});
  leaveOptions.current = () => openPage(cameFrom.current);
  /** Shows the shortcuts, for the part of the Groovebox that they were asked for in. */
  const showKeys = (from: Area | null) => {
    if (page === "options" && spot.section === "Shortcuts") return leaveOptions.current();
    setSpot({ tab: from === "studio" ? "Studio" : from === "sampler" ? "Sampler" : "Groovebox", section: "Shortcuts" });
    openPage("options");
  };
  /** Which part of Options is open, which stays while it's closed. */
  const [spot, setSpot] = useState<Opened>({ tab: "Groovebox", section: null });
  useEffect(() => {
    if (only) return;
    // Or it would fill the window again when it came back. One that's in another window should.
    if (wantsBig && !big && !out.includes(wantsBig)) setBig(null);
    if (!big) return;
    // This comes before the others, while what they'd close is still there to be seen.
    const listen = (e: KeyboardEvent) => {
      const searching = e.target instanceof HTMLInputElement && e.target.type === "search" && e.target.value;
      if (e.key === "Escape" && !searching && !document.querySelector("dialog[open], .menu, .carried, .carrying, .moving, li.drag, .arm:active, .divider:active, .player[inert]")) big === "options" ? leaveOptions.current() : bigger.current(null);
    };
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, [big, wantsBig, out]);

  // ---- Keys that work anywhere in the window ----

  const { bank, setChosen: choosePad } = working;
  /** The letters play pads only while the sampler is there to show it. */
  const letters = !!view.padKeys && page === "sampler";
  /** The focus was moved with the Tab key, so the space bar presses what it's on. */
  const tabbing = useRef(false);
  const playIt = () => {
    if (space === "sample") working.playKey.current?.();
    else if (space === "groove") groove.playKey.current?.();
    else if (space === "deck" && only) void emitTo("main", "main-do", { do: "deck" } satisfies ForMain); // it knows which one
    else if (space === "deck") dj.play(dj.last);
    else toggle();
  };
  /** Goes to a page, or back to the songs if it's there already. */
  const turnTo = (to: Page) => openPage(page === to ? null : to);
  /** What the keys do everywhere. The studio and the sampler have their own as well. */
  const doing = useRef<Partial<Record<ActionId, () => void>>>({});
  const optionsNow = {
    view, switches, onSwitches: changeSwitches, keys: checkedKeys(view.keys), many: sound.many, lists, progress, cable, watch, watches: choices,
    marked: [...songs.values()].filter((s) => s.mixIn !== null || s.mixOut !== null).length,
    does: {
      copies: () => findCopies(),
      pauseBeats: (paused: boolean) => attempt(engine.pauseBeats(paused)),
      cable: (on: boolean) => attempt(engine.cable(on)),
      many: (many: boolean) => changeSound({ ...sound, many }),
      app: (id: string, on: boolean) => attempt(engine.cableApp(id, on)),
      visuals: openVisuals,
      folder: (of: keyof typeof openFolder) => attempt(openFolder[of]()),
      saveOptions,
      openOptions,
    },
  };
  doing.current = {
    play: playIt,
    grab: catching.onGrab,
    apps: catching.onCable,
    silence: () => notOurs || changeSound({ ...sound, muted: !sound.muted }),
    letters: () => change({ padKeys: !view.padKeys }),
    bank: () => working.setBank(bank === 0 ? 1 : 0),
    ...deckKeys(1),
    ...deckKeys(2),
    // The rest are the main window's to do.
    ...(!only && {
      mixNow: () => !dj.on && !outside.on && now.next && !now.busy && !(now.mix && position >= now.mix.mixStart) && void engine.press({ do: "mixNow" }),
      skip: () => (outside.on ? outside.canSkip && void engine.outside("skip") : !dj.on && (now.next || now.current) && void engine.press({ do: "skip" })),
      search: () => {
        if (!document.getElementById("search")) openPage(null);
        setTimeout(() => document.getElementById("search")?.focus());
      },
      songs: () => openPage(null),
      studio: () => openPage("studio"),
      sampler: () => openPage("sampler"),
      bands: () => turnTo("bands"),
      effects: () => goTo("effects"),
      options: () => (page === "options" ? leaveOptions.current() : openPage("options")),
      shortcuts: () => showKeys(null),
      visuals: openVisuals,
      library: () => areas.onFold("left"),
      queue: () => areas.onFold("right"),
    }),
  };
  const place: Place | null = panel ? "studio" : active === "studio" || active === "sampler" ? active : null;
  const pressed = useRef((_: KeyboardEvent) => {});
  pressed.current = (e) => {
    const on = e.target as HTMLElement;
    if (e.key === "Tab") tabbing.current = true;
    if ((e.key === "Enter" || (e.key === " " && tabbing.current)) && on.closest(".pad:not(.bare)")) {
      // A pad that the Tab key got to is held down for as long as the key is.
      e.preventDefault();
      if (e.repeat) return;
      const pad = Number(on.closest<HTMLElement>(".pad")!.dataset.pad);
      hands.down(e.code, pad + 1);
      return choosePad(pad);
    }
    const key = keyName(e);
    if (!key || e.defaultPrevented) return;
    if (isBrowsers(key)) e.preventDefault();
    const writing = !!on.closest("input:not([type=range]), textarea, select, dialog");
    const id = find(key, ["all", ...(inBooth && !apart ? (["decks"] as const) : []), ...(place ? [place] : [])], letters);
    const free =
      (!writing || id === "search") &&
      (!making || id === "play") &&
      !document.querySelector("dialog[open], .menu") &&
      // What's in use may have its own use for these. A sample's edges are moved by the sampler's own.
      !(/(^|\+)(Left|Right|Up|Down|Home|End|Page Up|Page Down|[+-])$/.test(key) && !e.ctrlKey && on.closest("input, .divider, .djWhole, [role=slider]:not(.cutBox [role=slider])")) &&
      // A button that was clicked keeps the focus, but the space bar isn't for pressing it again. One that Tab got to is.
      !(key === "Space" && on.closest("button:not([role=slider])") && (tabbing.current || making));
    if (id && free) {
      e.preventDefault();
      if (e.repeat && !isHeld(id)) return;
      // The studio does what's asked for in one of its panels.
      if (panel && (id === "play" || worksIn(id, "studio"))) return far.act({ do: "key", id });
      const act = (place && doneBy(place)[id]) ?? doneBy("decks")[id] ?? doing.current[id];
      if (act) act();
      else if (only && find(key, ["all", "decks"])) void emitTo("main", "main-do", { do: "key", id, from: only } satisfies ForMain);
      return;
    }
    if (id || e.repeat || e.ctrlKey || e.altKey || making || writing) return;
    const pad = padOfKey(e.code, bank, letters);
    if (pad === null) return;
    hands.down(e.code, pad);
    choosePad(pad - 1);
  };
  useEffect(() => {
    const keys = (e: KeyboardEvent) => pressed.current(e);
    const keyUp = (e: KeyboardEvent) => hands.up(e.code);
    const noMenu = (e: Event) => !(e.target as HTMLElement).closest("input:not([type=range]), textarea, pre") && e.preventDefault();
    const mouse = () => void (tabbing.current = false);
    window.addEventListener("keydown", keys);
    window.addEventListener("keyup", keyUp, true);
    window.addEventListener("blur", hands.allUp);
    window.addEventListener("pointerdown", mouse, true);
    window.addEventListener("contextmenu", noMenu);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("blur", hands.allUp);
      window.removeEventListener("pointerdown", mouse, true);
      window.removeEventListener("contextmenu", noMenu);
    };
  }, []);

  const song = inBooth ? null : now.current;
  const tune = outside.on ? outside.title : song ? `${song.title}${song.bpm ? `, ${Math.round(song.bpm)} BPM` : ""}` : "";
  const canPlay = outside.on ? outside.canToggle : inBooth ? !!now.current : !!now.current || now.queue.length > 0 || inView.length > 0;
  const nameOf = (list: ListId) => (list === null ? "All songs" : (lists.find((l) => l.id === list)?.name ?? "All songs"));
  const fixed = fixing !== null && songs.get(fixing);

  /** What fills the middle: the page, or the songs. */
  const middle = panel ? (
      <FarPanel area={panel} far={far} onMenu={setMenu} />
    ) : page === "options" ? (
      <Options
        now={optionsNow}
        spot={spot}
        onSpot={setSpot}
        attempt={attempt}
        onChange={change}
        onMenu={setMenu}
        onAsk={setQuestion}
        onClose={() => leaveOptions.current()}
        say={say}
      />
    ) : page === "bands" ? (
      <Bands off={notOurs} sound={sound} onSound={changeSound} onPresets={(e) => showPresets(e, true)} reach={view.reach ?? "near"} onReach={(reach) => change({ reach })} onClose={() => goTo(null)} />
    ) : page === "effects" ? (
      <Effects off={notOurs} effects={effects} order={view.plugins ?? { by: "type", flipped: false }} onOrder={(plugins) => change({ plugins })} onRacks={showRacks} />
    ) : page === "studio" ? (
      <Studio making={groove} out={out.filter((area): area is PanelArea => AREAS[area].within === "studio")} onSet={(id, value) => change({ set: keepSetting(view.set, id, value) })} list={lists.find((l) => l.id === view.songList) ?? null} grid={view.snap ?? "beats"} onGrid={(snap) => change({ snap })} edges={view.edges ?? true} onEdges={(edges) => change({ edges })} onEdit={(file) => toSampler({ do: "open", file })} onMenu={setMenu} onAsk={setQuestion} say={say} />
    ) : page === "sampler" ? (
      <Sampler working={working} tune={tune} look={look} onLook={(sampler) => change({ sampler })} letters={!!view.padKeys} onLetters={(padKeys) => change({ padKeys })} grid={view.grid ?? GRID} onGrid={(grid) => change({ grid })} grab={view.grab ?? GRAB} onGrab={(grab) => change({ grab })} onMenu={setMenu} onAsk={setQuestion} onStudio={toStudio} say={say} />
    ) : (
      <Songs
        title={copies ? "Duplicates" : nameOf(view.list)}
        songs={shown}
        listKey={copies ? "copies" : String(view.list)}
        copies={copyFiles}
        onFindCopies={removeDuplicates}
        onRemoveCopies={() => removeCopies(selected)}
        onCloseCopies={closeCopies}
        search={search}
        sift={sift}
        total={inView.length}
        inList={view.list !== null}
        sort={view.sort}
        playing={(now.hands ? now.hands.decks[0] : now.current)?.id ?? null}
        next={(now.hands ? now.hands.decks[1] : now.next)?.id ?? null}
        dj={!!now.hands}
        on={now.hands ? 0 : seats.on}
        finding={finding}
        progress={progress}
        onFind={findAllBeats}
        onStopFinding={stopFinding}
        played={played}
        selected={selected}
        libraryEmpty={songs.size === 0}
        onSearch={setSearch}
        // Or some that can't be seen any more could still be picked, and go when Delete is pressed.
        onSift={(sift) => (setSift(sift), setSelected(new Set()))}
        onRemoveShown={removeShown}
        onSaveSift={() => setNamingFilter(true)}
        onSort={(sort) => change({ sort })}
        onSelect={setSelected}
        onPlay={play}
        onQueue={queueSongs}
        onDelete={() => removeSelected()}
        onMenu={songMenu}
        onGrab={(e, song) => {
          const ids = selected.has(song.id) ? shown.filter((s) => selected.has(s.id)).map((s) => s.id) : [song.id];
          setGrabbed({ x: e.clientX, y: e.clientY, songs: ids, name: ids.length > 1 ? plural(ids.length, "song") : song.title });
        }}
        onAddFolder={addFolder}
      />
    );
  const queue = (
    <Queue
      now={now}
      songs={songs}
      sourceName={songs.size > 0 ? nameOf(view.source) : ""}
      notOurs={outside.on}
      onDj={mixByHand}
      onMenu={(e, queued) => {
        e.preventDefault();
        setMenu({
          x: e.clientX,
          y: e.clientY,
          items: [
            ...(inBooth ? loadItems(queued.id) : []),
            { name: "Play next", act: () => engine.press({ do: "move", entry: queued.entry, to: 0 }) },
            { name: "Remove", act: () => engine.press({ do: "unqueue", entry: queued.entry }) },
            "line",
            { name: "Clear the queue", danger: true, act: () => engine.press({ do: "clearQueue" }) },
          ],
        });
      }}
    />
  );

  return (
    <AreasContext.Provider value={areas}>
      <AskContext.Provider value={setQuestion}>
      <PointsContext.Provider value={points}>
      <FxContext.Provider value={{ working: effects.on ? effects.plugins.filter((p) => p.on && !p.trouble).length : 0, open: out.includes("effects"), onOpen: () => goTo("effects") }}>
      <PluginsContext.Provider value={{ effects, order: view.plugins ?? { by: "type", flipped: false }, onOrder: (plugins) => change({ plugins }) }}>
      {only ? (
        <div className="player filled ownWindow">
          <main className="whole">{only === "queue" ? queue : <div className="middle">{middle}</div>}</main>
        </div>
      ) : (
        <div className={big ? "player filled" : "player"} inert={making}>
          <Top
            visuals={visualsOpen}
            onVisuals={() => (visualsOpen ? void emitTo("visuals", "close-visuals") : openVisuals())}
            now={now}
            outside={outside}
            notOurs={notOurs}
            mixing={!!now.mix && position >= now.mix.mixStart}
            canPlay={canPlay}
            sound={sound}
            onSound={changeSound}
            onToggle={toggle}
            menu={!!menu?.main}
            onMenu={showMain}
            onGrab={catching.onGrab}
            cable={cable}
            onCable={catching.onCable}
            dj={dj.on}
            apps={{ open: out, onDj: () => (openPage(null), setSlim(false)), onOpen: goTo }}
          />
          {outside.on ? (
            <Listening outside={outside} onStop={() => engine.outside("stop")} />
          ) : now.hands ? (
            <Booth now={now} dj={dj} songs={songs} slim={slim} onSlim={setSlim} />
          ) : (
            <AutoDecks style={switches.style} now={now} position={position} stale={placed !== now.number} on={seats.on} slim={slim || spinning} onSlim={(slim) => (setSlim(slim), spinning && change({ turntables: false }))} onToggle={toggle} waiting={[now.current, now.next].some((s) => s && !songs.get(s.id)?.checked)} />
          )}
          <main className={big ? "whole" : undefined} style={sizeOf(layout.sizes, "left", "right")}>
            {folded.includes("left") ? <Folded panel="left" name="library" /> : <Edge name="Width of the library" which="left" holder="main" area=".left" />}
            {folded.includes("right") ? <Folded panel="right" name="queue" /> : <Edge name="Width of the queue" which="right" holder="main" area=".end" />}
            {!folded.includes("left") && <Side
              songCount={songs.size}
              lists={lists}
              showing={page ?? view.list}
              filters={filters}
              filter={(!page && !copies && view.list === null && sift && filters.find((f) => sameSift(f.sift, sift))?.name) || null}
              onFilter={showFilter}
              onRenameFilter={(from, to) => (isTaken(to, filters.filter((f) => f.name !== from)) ? say("You have a filter with that name.") : change({ sifts: filters.map((f) => (f.name === from ? { ...f, name: to } : f)) }))}
              onFilterMenu={(e, filter, rename) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, items: [{ name: "Rename", act: rename }, { name: "Delete filter", danger: true, act: () => change({ sifts: filters.filter((f) => f.name !== filter.name) }) }] });
              }}
              listening={notOurs}
              onPage={openPage}
              sound={sound}
              onShow={show}
              onNewList={newList}
              onRename={(list, name) => attempt(engine.changeList({ do: "rename", list, name }).then(setLists))}
              onMenu={(e, list, rename) => {
                e.preventDefault();
                setMenu({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    ...(list ? [{ name: "Add all to queue", act: () => queueSongs(sorted(songsIn(list.id), view.sort).map((s) => s.id)) }] : []),
                    ...findBeats(songsIn(list?.id ?? null).map((s) => s.id)),
                    { name: "Remove duplicates…", danger: true, off: songsIn(list?.id ?? null).length === 0, act: () => findCopies(list?.songs) },
                    ...(list ? [{ name: "Rename", act: rename }, { name: "Delete…", danger: true, act: () => deleteList(list) }] : []),
                  ],
                });
              }}
              onAddFolder={addFolder}
              onSound={changeSound}
              onPresets={showPresets}
            />}
            {page === "online" ? (
              <Online
                outside={outside}
                mine={view.sites ?? []}
                onMine={(sites) => change({ sites })}
                onOpen={openSite}
                onListen={(on) => void engine.outside(on ? "listen" : "stop")}
                onForget={forgetSites}
              />
            ) : (
              <div className="middle" style={sizeOf(layout.sizes, "turntables")}>
                {spinning && <Turntables on={seats.on} arm={view.arm ?? true} now={now} position={position} stale={placed !== now.number} />}
                {spinning && <Edge name="Height of the turntables" which="turntables" holder=".middle" area=".turntables" />}
                {middle}
              </div>
            )}
            {!folded.includes("right") && queue}
          </main>
        </div>
      )}
      {making && (
        <Creator
          now={whatsOn(now, outside)}
          made={visuals.made}
          canPlay={canPlay}
          onToggle={toggle}
          onChanged={() => engine.visuals().then((all) => (setVisuals(all), all.made))}
          onMenu={setMenu}
          onAsk={setQuestion}
          onClose={() => setMaking(false)}
          say={say}
        />
      )}
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      <Tips />
      {zoomed && <div className="zoomSaid" role="status">{zoomed}</div>}
      {question && <Ask question={question} onClose={() => setQuestion(null)} />}
      {listFor && <Naming title="New list" label="Name of the list" yes="Make list" text={() => `${plural(listFor.length, "song")} will go in it.`} onClose={() => setListFor(null)} onName={(name) => newList(name, listFor)} />}
      {namingFilter && sift && (
        <Naming
          title="Save this filter"
          label="Name of the filter"
          yes="Save"
          text={(name) => (isTaken(name, filters) ? "You have one with that name, and this will take its place." : "It goes in the list on the left, and looks through your whole library.")}
          onClose={() => setNamingFilter(false)}
          onName={(name) => change({ sifts: keepNamed(filters, { name, sift }) })}
        />
      )}
      {namingLayout && (
        <Naming
          title="Save this layout"
          label="Name of the layout"
          yes="Save"
          text={(name) => (isTaken(name, view.layouts ?? []) ? "You have one with that name, and this will take its place." : "It keeps which areas are showing, how big they are, and which have a window of their own.")}
          onClose={() => setNamingLayout(false)}
          onName={(name) => change({ layouts: keepNamed(view.layouts ?? [], saveAs(name, { page, turntables: !!view.turntables, folded: layout.folded, big }, layout.sizes, look, { out, visuals: windows.includes("visuals") })) })}
        />
      )}
      {namingPreset !== null && (
        <Naming
          title="Save this setting"
          label="Name of the setting"
          yes="Save"
          text={(name) => (isTaken(name, view.presets ?? []) ? "You have one with that name, and this will take its place." : `It keeps where the ${namingPreset ? 18 : 5} sliders are.`)}
          onClose={() => setNamingPreset(null)}
          onName={(name) => change({ presets: keepNamed(view.presets ?? [], presetOf(name, { ...sound, many: namingPreset })) })}
        />
      )}
      {namingRack && (
        <Naming
          title="Save these effects"
          label="Name"
          yes="Save"
          text={(name) => (isTaken(name, effects.saved.map((name) => ({ name }))) ? "You have some with that name, and these will take their place." : "It keeps which plugins are in use, their order, and all their settings.")}
          onClose={() => setNamingRack(false)}
          onName={(name) => void engine.effects({ do: "save", name })}
        />
      )}
      {fixed && (
        <FixBeat song={fixed} onClose={() => setFixing(null)} onFix={(nudge, barShift) => attempt(engine.fixBeat(fixed.id, nudge, barShift))} />
      )}
      {carried}
      <SampleDrag hidden={!out.includes("studio") && (!only || only === "sampler")} onStudio={toStudio} />
      {grabbed && <SongDrag grabbed={grabbed} onDrop={dropSongs} onEnd={() => setGrabbed(null)} />}
      {dropping && (
        <div className="dropping" style={dropping.at ? { top: document.querySelector("main")!.getBoundingClientRect().top + 10 } : undefined}>{dropping.at ? "Drop here to add these to your songs" : "Drop to add these"}</div>
      )}
      {dropping?.at && <Zones at={dropping.at} withQueue={false} />}
      <div className="notices" role="status">
        {notices.map((n) => (
          <p key={n.id}>{n.text}</p>
        ))}
      </div>
      </PluginsContext.Provider>
      </FxContext.Provider>
      </PointsContext.Provider>
      </AskContext.Provider>
    </AreasContext.Provider>
  );
}
