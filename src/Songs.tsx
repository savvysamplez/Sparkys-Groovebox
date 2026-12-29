import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { clock, plural, type Column, type Song, type Sort } from "./engine";
import { Grow, useArea } from "./Area";
import { kindOf, type Copy } from "./copies";
import { Icon, type IconName } from "./icons";
import { Tool } from "./Tip";

const ROW = 36;
const HEAD = 32;

type Props = {
  title: string;
  songs: Song[];
  /** Changes when another list is shown, so the table goes back to the top. */
  listKey: string;
  search: string;
  sort: Sort;
  playing: number | null;
  next: number | null;
  /** Those two are on the DJ decks. */
  dj: boolean;
  finding: number | null;
  played: Set<number>;
  selected: Set<number>;
  libraryEmpty: boolean;
  /** Only songs with copies are showing, with these files. The ones that are selected are to go. */
  copies: Map<number, Copy> | null;
  onFindCopies: () => void;
  onRemoveCopies: () => void;
  onCloseCopies: () => void;
  onSearch: (text: string) => void;
  onSort: (sort: Sort) => void;
  onSelect: (songs: Set<number>) => void;
  onPlay: (song: number) => void;
  onQueue: (songs: number[]) => void;
  onDelete: () => void;
  onMenu: (e: MouseEvent, song: Song) => void;
  /** The mouse went down on a song, which may be the start of dragging it. */
  onGrab: (e: PointerEvent, song: Song) => void;
  onAddFolder: () => void;
};

const COLUMNS: { column: Column; name: string }[] = [
  { column: "title", name: "Title" },
  { column: "artist", name: "Artist" },
  { column: "bpm", name: "BPM" },
  { column: "seconds", name: "Length" },
];

export function Songs(props: Props) {
  const { songs, sort, selected, search } = props;
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  const [view, setView] = useState({ top: 0, height: 600 });

  useLayoutEffect(() => {
    const el = box.current!;
    const watcher = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    box.current!.scrollTop = 0;
    anchor.current = null;
  }, [props.listKey, search]);

  const first = Math.max(0, Math.floor(view.top / ROW) - 8);
  const last = Math.min(songs.length, Math.ceil((view.top + view.height) / ROW) + 8);

  const pick = (index: number, e: { ctrlKey: boolean; shiftKey: boolean }) => {
    const id = songs[index].id;
    // A click ticks and unticks a copy, or one would lose all the rest.
    const adding = e.ctrlKey || !!props.copies;
    const from = songs.findIndex((s) => s.id === anchor.current);
    if (e.shiftKey && from >= 0) {
      const range = songs.slice(Math.min(from, index), Math.max(from, index) + 1).map((s) => s.id);
      props.onSelect(new Set(adding ? [...selected, ...range] : range));
      return;
    }
    anchor.current = id;
    const picked = new Set(adding ? selected : []);
    if (!adding || !picked.delete(id)) picked.add(id);
    props.onSelect(picked);
  };

  const cursor = useRef(0);
  const keys = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLButtonElement || songs.length === 0) return;
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12, Home: -songs.length, End: songs.length }[e.key];
    if (move && props.copies) return; // the list scrolls by itself
    if (move) {
      const at = songs.findIndex((s) => selected.has(s.id)) < 0 ? -1 : Math.min(cursor.current, songs.length - 1);
      const to = Math.min(songs.length - 1, Math.max(0, at + move));
      cursor.current = to;
      pick(to, { ctrlKey: false, shiftKey: e.shiftKey });
      const el = box.current!;
      el.scrollTop = Math.min(to * ROW, Math.max(el.scrollTop, (to + 1) * ROW + HEAD - el.clientHeight));
    } else if (e.key === "Enter" && selected.size > 0) {
      const id = songs[cursor.current]?.id;
      props.onPlay(selected.has(id) ? id : [...selected][0]);
    } else if (e.key === "Delete" && selected.size > 0) {
      props.onDelete();
    } else if (e.key === "a" && e.ctrlKey) {
      props.onSelect(new Set(songs.map((s) => s.id)));
    } else {
      return;
    }
    e.preventDefault();
  };

  const sortBy = (column: Column) => {
    if (sort?.column !== column) props.onSort({ column, down: false });
    else props.onSort(sort.down ? null : { column, down: true });
  };
  const header = ({ column, name }: (typeof COLUMNS)[number]) => {
    const active = sort?.column === column;
    return (
      <th key={column} aria-sort={active ? (sort.down ? "descending" : "ascending") : "none"}>
        <button className={active ? "sorted" : ""} onClick={() => sortBy(column)}>
          {name}
          {active && <Icon name={sort.down ? "down" : "up"} />}
        </button>
      </th>
    );
  };

  return (
    <section {...useArea("songs", "songs")}>
      <div className="heading">
        <h2 className="showing">
          <span>{props.title}</span>
          <small>{search ? `${plural(songs.length, "song")} found` : plural(songs.length, "song")}</small>
        </h2>
        {props.copies && (
          <div className="copies">
            <button className="box danger" disabled={selected.size === 0} onClick={props.onRemoveCopies}>
              Remove {plural(selected.size, "duplicate")}…
            </button>
            <button className="box" onClick={props.onCloseCopies}>
              Done
            </button>
          </div>
        )}
        {!props.copies && (
          <Tool className="findCopies" icon="copies" name="Remove duplicates" hint="Finds every song you have more than once, and asks before it takes the extra ones out" off={props.libraryEmpty} onClick={props.onFindCopies} />
        )}
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            id="search"
            aria-label="Search songs"
            placeholder="Search songs"
            value={search}
            onChange={(e) => props.onSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && props.onSearch("")}
          />
        </label>
        <Grow area="songs" />
      </div>
      <div
        className="scroll"
        ref={box}
        tabIndex={0}
        onKeyDown={keys}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      >
        <table aria-label={props.title} aria-rowcount={songs.length + 1} aria-multiselectable="true">
          <colgroup>
            <col style={{ width: "30%" }} />
            <col style={{ width: "23%" }} />
            <col style={{ width: "19%" }} />
            <col style={{ width: "10%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "7%" }} />
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.slice(0, 2).map(header)}
              <th>Status</th>
              {COLUMNS.slice(2).map(header)}
              <th aria-label="Add to queue" />
            </tr>
          </thead>
          <tbody>
            {first > 0 && <tr className="space" style={{ height: first * ROW }} aria-hidden="true" />}
            {songs.slice(first, last).map((song, i) => (
              <Row
                key={song.id}
                song={song}
                index={first + i}
                status={statusOf(song, props)}
                selected={selected.has(song.id)}
                act={{
                  pick: (e) => (pick(first + i, e), (cursor.current = first + i)),
                  play: () => props.onPlay(song.id),
                  queue: () => props.onQueue([song.id]),
                  grab: (e) => props.onGrab(e, song),
                  menu: (e) => {
                    if (!selected.has(song.id) && !props.copies) pick(first + i, { ctrlKey: false, shiftKey: false });
                    props.onMenu(e, song);
                  },
                }}
              />
            ))}
            {last < songs.length && <tr className="space" style={{ height: (songs.length - last) * ROW }} aria-hidden="true" />}
          </tbody>
        </table>
        {songs.length === 0 && (
          <div className="empty">
            {props.libraryEmpty ? (
              <>
                <b>Drop a folder of songs anywhere in this window</b>
                <p>MP3, FLAC, OGG, M4A, AAC, WAV and AIFF all work. Your files are never changed.</p>
                <button className="box" onClick={props.onAddFolder}>
                  <Icon name="folder" />
                  Add folder
                </button>
              </>
            ) : search ? (
              <b>No songs match “{search}”</b>
            ) : (
              <>
                <b>This list is empty</b>
                <p>In All songs, right-click a song and choose this list.</p>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

type Status = { name: string; icon: IconName; style: string; why?: string } | null;

function statusOf(song: Song, p: Props): Status {
  const copy = p.copies?.get(song.id);
  if (copy) {
    const goes = p.selected.has(song.id);
    return { name: `${goes ? "Remove" : "Keep"}: ${kindOf(copy)}`, icon: goes ? "close" : "check", style: goes ? "faded" : "", why: copy.path };
  }
  if (song.id === p.playing) return { name: p.dj ? "Deck 1" : "Playing", icon: "live", style: "now" };
  if (song.id === p.next) return { name: p.dj ? "Deck 2" : "Next", icon: p.dj ? "live" : "next", style: "next" };
  if (song.missing) return { name: "File missing", icon: "warn", style: "faded", why: "The file isn't where it was" };
  if (song.problem) return { name: "Can't play", icon: "warn", style: "faded", why: song.problem };
  if (song.id === p.finding) return { name: "Finding BPM", icon: "wait", style: "muted" };
  if (p.played.has(song.id)) return { name: "Played", icon: "check", style: "played" };
  if (song.checked && !song.bpm) return { name: "No beat", icon: "none", style: "muted", why: "No steady beat, so it fades in and out" };
  return null;
}

type RowProps = {
  song: Song;
  index: number;
  status: Status;
  selected: boolean;
  act: { pick: (e: MouseEvent) => void; play: () => void; queue: () => void; grab: (e: PointerEvent) => void; menu: (e: MouseEvent) => void };
};

function Row({ song, index, status, selected, act }: RowProps) {
  return (
    <tr
      className={status?.style ?? ""}
      aria-rowindex={index + 2}
      aria-selected={selected}
      onPointerDown={(e) => e.button === 0 && !(e.target as HTMLElement).closest("button") && act.grab(e)}
      onClick={act.pick}
      onDoubleClick={act.play}
      onContextMenu={act.menu}
    >
      <td title={song.title}>{song.title}</td>
      <td title={song.artist}>{song.artist}</td>
      <td title={status?.why}>
        {status && (
          <span className="state">
            <Icon name={status.icon} />
            {status.name}
          </span>
        )}
      </td>
      <td>{song.bpm ? Math.round(song.bpm) : "–"}</td>
      <td>{song.seconds ? clock(song.seconds) : "–"}</td>
      <td>
        <button aria-label={`Add ${song.title} to queue`} title="Add to queue" onClick={(e) => (e.stopPropagation(), act.queue())} onDoubleClick={(e) => e.stopPropagation()}>
          <Icon name="plus" />
        </button>
      </td>
    </tr>
  );
}
