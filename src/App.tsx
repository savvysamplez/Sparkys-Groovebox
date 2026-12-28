import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Decks } from "./Decks";
import {
  engine, plural,
  type Everything, type List, type ListId, type Now, type Progress, type Song, type Sort, type Sound, type Switches, type View,
} from "./engine";
import { Ask, FixBeat, Menu, NewList, type MenuAt, type MenuItem, type Question } from "./Popups";
import { Queue } from "./Queue";
import { Side } from "./Side";
import { Songs } from "./Songs";
import { Top } from "./Top";
import { Visuals } from "./Visuals";

const collator = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });
/** Lower case with no accents, so "beyonce" finds "Beyoncé". */
const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function sorted(songs: Song[], sort: Sort) {
  if (!sort) return songs;
  const { column, down } = sort;
  const way = down ? -1 : 1;
  return songs.toSorted((a, b) => {
    const [x, y] = [a[column], b[column]];
    // Songs without a value go last, whichever way it's sorted.
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    return way * (typeof x === "string" ? collator.compare(x, y as string) : x - (y as number));
  });
}

type Notice = { id: number; text: string };

export function App() {
  const [start, setStart] = useState<Everything | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    engine.everything().then(setStart, (e) => setProblem(String(e)));
  }, []);
  if (problem) return <p className="empty">The song library couldn’t be opened. {problem}</p>;
  return start && <Player start={start} />;
}

function Player({ start }: { start: Everything }) {
  const [songs, setSongs] = useState(() => new Map(start.songs.map((s) => [s.id, s])));
  const [lists, setLists] = useState(start.lists);
  const [now, setNow] = useState<Now>(start.now);
  const [switches, setSwitches] = useState(start.switches);
  const [sound, setSound] = useState(start.sound);
  const [view, setView] = useState<View>(start.view ?? { list: null, source: null, sort: null });
  const [progress, setProgress] = useState<Progress>(start.progress);
  const [finding, setFinding] = useState<number | null>(null);
  const [position, setPosition] = useState(0);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dropping, setDropping] = useState(false);
  const [watching, setWatching] = useState(false);
  /** The user's own Milkdrop files. They're looked for each time the visuals open. */
  const [visuals, setVisuals] = useState<string[]>([]);

  const say = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setNotices((all) => [...all.filter((n) => n.text !== text), { id, text }].slice(-3));
    setTimeout(() => setNotices((all) => all.filter((n) => n.id !== id)), 8000);
  }, []);
  /** Runs something in the engine, and says so if it goes wrong. */
  const attempt = useCallback(<T,>(work: Promise<T>) => void work.catch((e) => say(String(e))), [say]);

  // ---- News from the engine ----

  const reload = useCallback(() => {
    attempt(
      engine.everything().then((all) => {
        setSongs(new Map(all.songs.map((s) => [s.id, s])));
        setLists(all.lists);
        setProgress(all.progress);
      }),
    );
  }, [attempt]);

  useEffect(() => {
    let heard = false;
    const stops = [
      listen<Now>("now", (e) => ((heard = true), setNow(e.payload))),
      listen<Song[]>("songs", (e) =>
        setSongs((old) => {
          const songs = new Map(old);
          for (const song of e.payload) songs.set(song.id, song);
          return songs;
        }),
      ),
      listen("library", reload),
      listen<{ progress: Progress; finding: number | null }>("beats", (e) => {
        setProgress(e.payload.progress);
        setFinding(e.payload.finding);
      }),
      listen<string>("notice", (e) => say(e.payload)),
    ];
    // Once listening, catch up with anything that changed while the window was opening.
    void Promise.all(stops).then(() => {
      reload();
      attempt(engine.everything().then((all) => heard || setNow(all.now)));
    });
    return () => stops.forEach((stop) => stop.then((off) => off()));
  }, [reload, say, attempt]);

  const showing = useRef(now.number);
  showing.current = now.number;
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      engine.position().then(([number, seconds]) => number === showing.current && setPosition(seconds), () => {});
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
  const inView = useMemo(() => sorted(songsIn(view.list), view.sort), [songsIn, view.list, view.sort]);
  const shown = useMemo(() => {
    const words = plainText(search).split(/\s+/).filter(Boolean);
    if (words.length === 0) return inView;
    return inView.filter((s) => {
      const text = plainText(`${s.title} ${s.artist}`);
      return words.every((word) => text.includes(word));
    });
  }, [inView, search]);

  const change = useCallback((part: Partial<View>) => {
    setView((old) => {
      const view = { ...old, ...part };
      void engine.saveView(view);
      return view;
    });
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
    if (!now.current && now.queue.length === 0) playFromHere();
    void engine.press({ do: "toggle" });
  }, [now.current, now.queue.length, playFromHere]);
  const queueSongs = (ids: number[], next = false) => void engine.press({ do: "queue", songs: ids, next });

  const add = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      attempt(
        engine.addSongs(paths).then((added) => {
          const parts = [];
          if (added.new > 0) parts.push(`Added ${plural(added.new, "song")}.`);
          else if (added.already > 0) parts.push("Those songs are already here.");
          else if (added.unsupported === 0) parts.push("No songs were found there.");
          if (added.unsupported > 0) parts.push(`${plural(added.unsupported, "file")} can’t be played here, such as WMA or Opus.`);
          say(parts.join(" "));
        }),
      );
    },
    [attempt, say],
  );
  const addFolder = () => attempt(open({ directory: true, multiple: true, title: "Add folders of songs" }).then((found) => add(found ?? [])));

  const watch = useCallback(() => {
    attempt(engine.visuals().then(setVisuals));
    setWatching(true);
  }, [attempt]);
  const addVisuals = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      attempt(
        engine.visuals(paths).then((all) => {
          const count = all.length - visuals.length;
          if (count > 0) {
            say(`Added ${plural(count, "visual")}.`);
            change({ visuals: "mine" });
          } else {
            say(all.length > 0 ? "No new Milkdrop files were found there." : "No Milkdrop files (.milk) were found there.");
          }
          setVisuals(all);
          if (all.length > 0) setWatching(true);
        }),
      );
    },
    [attempt, change, say, visuals.length],
  );

  useEffect(() => {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter") setDropping(payload.paths.length > 0);
      if (payload.type === "leave" || payload.type === "drop") setDropping(false);
      if (payload.type === "drop") {
        const milk = watching || (payload.paths.length > 0 && payload.paths.every((p) => /\.milk$/i.test(p)));
        (milk ? addVisuals : add)(payload.paths);
      }
    });
    return () => void stop.then((off) => off());
  }, [add, addVisuals, watching]);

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
    change({ list });
    setSearch("");
    setSelected(new Set());
  };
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

  const removeSelected = (ids = [...selected]) => {
    const list = view.list;
    if (list !== null) {
      attempt(engine.changeList({ do: "remove", list, songs: ids }).then(setLists));
      setSelected(new Set());
      return;
    }
    setQuestion({
      title: `Remove ${ids.length === 1 ? (songs.get(ids[0])?.title ?? "this song") : plural(ids.length, "song")}?`,
      text: "They’ll go from the library, your lists and the queue. The files stay on your PC.",
      yes: "Remove",
      act: () => {
        attempt(engine.removeSongs(ids));
        setSelected(new Set());
      },
    });
  };

  const songMenu = (e: MouseEvent, song: Song) => {
    e.preventDefault();
    const ids = selected.has(song.id) ? shown.filter((s) => selected.has(s.id)).map((s) => s.id) : [song.id];
    const items: MenuItem[] = [
      { name: "Play now", act: () => play(song.id) },
      { name: "Play next", act: () => queueSongs(ids, true) },
      { name: "Add to queue", act: () => queueSongs(ids) },
      "line",
      { name: "Add to list", heading: true },
      ...lists
        .filter((l) => l.id !== view.list)
        .map((l) => ({ name: l.name, act: () => attempt(engine.changeList({ do: "add", list: l.id, songs: ids }).then(setLists)) })),
      { name: "New list…", act: () => setListFor(ids) },
      "line",
      ...(song.bpm && ids.length === 1 ? [{ name: "Fix the beat…", act: () => setFixing(song.id) }] : []),
      { name: view.list === null ? "Remove from library…" : "Remove from this list", danger: true, act: () => removeSelected(ids) },
    ];
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  /** The songs that a new list is being named for. */
  const [listFor, setListFor] = useState<number[] | null>(null);

  // ---- Keys that work anywhere in the window ----

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const on = e.target as HTMLElement;
      if (e.key === "f" && e.ctrlKey) {
        e.preventDefault();
        document.getElementById("search")?.focus();
      } else if (e.key === " " && !on.closest("input, button, select, dialog")) {
        e.preventDefault();
        toggle();
      }
    };
    const noMenu = (e: Event) => !(e.target as HTMLElement).closest("input:not([type=range])") && e.preventDefault();
    window.addEventListener("keydown", keys);
    window.addEventListener("contextmenu", noMenu);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("contextmenu", noMenu);
    };
  }, [toggle]);

  const nameOf = (list: ListId) => (list === null ? "All songs" : (lists.find((l) => l.id === list)?.name ?? "All songs"));
  const played = useMemo(() => new Set(now.played), [now.played]);
  const fixed = fixing !== null && songs.get(fixing);

  return (
    <>
      <div className="player" inert={watching}>
        <Top
          now={now}
          mixing={!!now.mix && position >= now.mix.mixStart}
          canPlay={!!now.current || now.queue.length > 0 || inView.length > 0}
          sound={sound}
          onSound={changeSound}
          onToggle={toggle}
          onVisuals={watch}
        />
        <Decks now={now} position={position} waiting={[now.current, now.next].some((s) => s && !songs.get(s.id)?.checked)} />
        <main>
          <Side
            songCount={songs.size}
            lists={lists}
            showing={view.list}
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
                  { name: "Add all to queue", act: () => queueSongs(sorted(songsIn(list.id), view.sort).map((s) => s.id)) },
                  { name: "Rename", act: rename },
                  { name: "Delete…", danger: true, act: () => deleteList(list) },
                ],
              });
            }}
            onAddFolder={addFolder}
            onSound={changeSound}
          />
          <Songs
            title={nameOf(view.list)}
            songs={shown}
            listKey={String(view.list)}
            search={search}
            sort={view.sort}
            playing={now.current?.id ?? null}
            next={now.next?.id ?? null}
            finding={finding}
            played={played}
            selected={selected}
            libraryEmpty={songs.size === 0}
            onSearch={setSearch}
            onSort={(sort) => change({ sort })}
            onSelect={setSelected}
            onPlay={play}
            onQueue={queueSongs}
            onDelete={removeSelected}
            onMenu={songMenu}
            onAddFolder={addFolder}
          />
          <Queue
            now={now}
            songs={songs}
            switches={switches}
            progress={progress}
            sourceName={songs.size > 0 ? nameOf(view.source) : ""}
            onSwitches={changeSwitches}
            onMenu={(e, queued) => {
              e.preventDefault();
              setMenu({
                x: e.clientX,
                y: e.clientY,
                items: [
                  { name: "Play next", act: () => engine.press({ do: "move", entry: queued.entry, to: 0 }) },
                  { name: "Remove", act: () => engine.press({ do: "unqueue", entry: queued.entry }) },
                  "line",
                  { name: "Clear the queue", danger: true, act: () => engine.press({ do: "clearQueue" }) },
                ],
              });
            }}
          />
        </main>
      </div>
      {watching && (
        <Visuals
          now={now}
          mine={visuals}
          source={view.visuals ?? "all"}
          onSource={(visuals) => change({ visuals })}
          onAdd={() => attempt(open({ directory: true, multiple: true, title: "Add folders of Milkdrop files" }).then((found) => addVisuals(found ?? [])))}
          onForget={() => {
            attempt(engine.forgetVisuals().then(() => setVisuals([])));
            change({ visuals: "all" });
            say("Your visuals were taken off the list. The files are still on your PC.");
          }}
          onClose={() => setWatching(false)}
          say={say}
        />
      )}
      {menu && <Menu menu={menu} onClose={() => setMenu(null)} />}
      {question && <Ask question={question} onClose={() => setQuestion(null)} />}
      {listFor && <NewList count={listFor.length} onClose={() => setListFor(null)} onName={(name) => newList(name, listFor)} />}
      {fixed && (
        <FixBeat song={fixed} onClose={() => setFixing(null)} onFix={(nudge, barShift) => attempt(engine.fixBeat(fixed.id, nudge, barShift))} />
      )}
      {dropping && <div className="dropping">{watching ? "Drop to add these visuals" : "Drop to add these"}</div>}
      <div className="notices" role="status">
        {notices.map((n) => (
          <p key={n.id}>{n.text}</p>
        ))}
      </div>
    </>
  );
}
