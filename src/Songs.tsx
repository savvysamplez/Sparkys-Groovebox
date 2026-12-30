import type { Side } from "./mixer";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { beatsToGo, clock, plural, type Column, type Progress, type Song, type Sort } from "./engine";
import { Grow, useArea } from "./Area";
import { kindOf, type Copy } from "./copies";
import { Icon, type IconName } from "./icons";
import { EVERYTHING, LENGTHS, ONLY, readLength, sameSpan, sifts, tooShort, type Only, type Sift, type Span } from "./sift";
import { BUTTON, COLUMNS, dateText, folderOf, keyText, typeOf } from "./columns";
import { tip, Tool } from "./Tip";
import { useSettings } from "./using";

const HEAD = 32;

type Props = {
  title: string;
  songs: Song[];
  /** Changes when another list is shown, so the table goes back to the top. */
  listKey: string;
  search: string;
  /** The filter, while it's open. */
  sift: Sift | null;
  /** How many there are without the search or the filter. */
  total: number;
  sort: Sort;
  playing: number | null;
  next: number | null;
  /** Those two are on the DJ decks. */
  dj: boolean;
  /** The deck of the song that's playing, for its colour. The other is for the next one. */
  on: Side;
  finding: number | null;
  progress: Progress;
  /** Finds the BPMs of every song that's waiting. */
  onFind: () => void;
  onStopFinding: () => void;
  played: Set<number>;
  selected: Set<number>;
  libraryEmpty: boolean;
  /** Only songs with copies are showing, with these files. The ones that are selected are to go. */
  copies: Map<number, Copy> | null;
  onFindCopies: () => void;
  onRemoveCopies: () => void;
  onCloseCopies: () => void;
  onSearch: (text: string) => void;
  onSift: (sift: Sift | null) => void;
  onSaveSift: () => void;
  /** Every song that's showing is to go. */
  onRemoveShown: () => void;
  onSort: (sort: Sort) => void;
  onSelect: (songs: Set<number>) => void;
  onPlay: (song: number) => void;
  onQueue: (songs: number[], next?: boolean) => void;
  onDelete: () => void;
  onMenu: (e: MouseEvent, song: Song) => void;
  /** The mouse went down on a song, which may be the start of dragging it. */
  onGrab: (e: PointerEvent, song: Song) => void;
  onAddFolder: () => void;
  /** One of the user's own lists is showing, not the whole library. */
  inList: boolean;
};

export function Songs(props: Props) {
  const { songs, sort, selected, search, sift } = props;
  const settings = useSettings();
  const ROW = settings.rowHeight;
  // What's to become of each duplicate is said in Status, so that has to be there for them.
  const columns = COLUMNS.filter(({ column, on }) => on(settings) || (column === "status" && !!props.copies));
  const wide = columns.reduce((sum, c) => sum + c.wide, BUTTON);
  const sifting = !!sift && sifts(sift);
  const toGo = beatsToGo(props.progress);
  const allChecked = props.progress.done >= props.progress.total;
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
  }, [props.listKey, search, sift]);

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

  /** What a double-click or the Enter key does with some songs. */
  const use = (how: "play" | "next" | "queue", song: number, all = [song]) => (how === "play" ? props.onPlay(song) : props.onQueue(all, how === "next"));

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
      use(settings.enterSong, selected.has(id) ? id : [...selected][0], songs.filter((s) => selected.has(s.id)).map((s) => s.id));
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
    if (column === "status") return <th key={column}>{name}</th>;
    const active = sort?.column === column;
    return (
      <th key={column} className={`c-${column}`} aria-sort={active ? (sort.down ? "descending" : "ascending") : "none"}>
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
          <small>{search || sifting ? `${songs.length.toLocaleString("en-GB")} of ${plural(props.total, "song")}` : plural(songs.length, "song")}</small>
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
        {!props.copies && (
          <button
            {...(toGo > 0
              ? tip("Stop finding BPMs", `${plural(toGo, "song")} to go. Stops after the song it’s on. Songs you play still get done`)
              : tip("Find BPMs", allChecked ? "Every song has been checked" : `Checks the ${plural(props.progress.total - props.progress.done, "song")} that haven’t been done yet. Press it again to stop`))}
            className="box bpms"
            aria-label="Find BPMs"
            aria-pressed={toGo > 0}
            aria-disabled={allChecked || undefined}
            onClick={() => (toGo > 0 ? props.onStopFinding() : allChecked || props.onFind())}
          >
            BPM{toGo > 0 && <small>{toGo.toLocaleString("en-GB")}</small>}
          </button>
        )}
        {!props.copies && (
          <button {...tip("Filter", "Shows only the songs of some lengths or BPMs, or the ones that can’t play")} className="box sift" aria-expanded={!!sift} aria-pressed={!!sift} disabled={props.libraryEmpty} onClick={() => props.onSift(sift ? null : EVERYTHING)}>
            Filter
          </button>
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
      {sift && !props.copies && <Filter sift={sift} count={songs.length} inList={props.inList} onSift={props.onSift} onSave={props.onSaveSift} onRemove={props.onRemoveShown} />}
      <div
        className="scroll"
        ref={box}
        tabIndex={0}
        onKeyDown={keys}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      >
        <table className={settings.stripes ? "stripes" : undefined} style={{ "--row": `${ROW}px`, minWidth: wide > 100 ? wide * 5.5 : undefined } as CSSProperties} aria-label={props.title} aria-rowcount={songs.length + 1} aria-multiselectable="true">
          <colgroup>
            {[...columns, { column: "add", wide: BUTTON }].map((c) => (
              <col key={c.column} className={`c-${c.column}`} style={{ width: `${(c.wide / wide) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map(header)}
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
                status={statusOf(song, props, settings.markPlayed)}
                columns={columns}
                selected={selected.has(song.id)}
                act={{
                  pick: (e) => (pick(first + i, e), (cursor.current = first + i)),
                  play: () => use(settings.doubleSong, song.id),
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
            ) : sifting ? (
              <b>No songs match the filter{search && ` and “${search}”`}</b>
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

type FilterProps = { sift: Sift; count: number; inList: boolean; onSift: (sift: Sift) => void; onSave: () => void; onRemove: () => void };

/** The row under the heading that picks out songs, and can take them all out. */
function Filter({ sift, count, inList, onSift, onSave, onRemove }: FilterProps) {
  const known = LENGTHS.findIndex(([, span]) => sameSpan(span, sift.seconds));
  const [typing, setOwn] = useState(false);
  const own = typing || known < 0;
  const change = (part: Partial<Sift>) => onSift({ ...sift, ...part });
  const ends = (what: "seconds" | "bpm", name: string, read: (text: string) => number | null, show: (x: number) => string) =>
    ([0, 1] as const).map((end) => (
      <End
        key={end}
        name={`${name} ${end ? "to" : "from"}`}
        hint={end ? "to" : what === "bpm" ? "BPM" : "from"}
        value={sift[what][end]}
        read={read}
        show={show}
        onChange={(x) => change({ [what]: (end ? [sift[what][0], x] : [x, sift[what][1]]) satisfies Span })}
      />
    ));
  return (
    <div className="sifter" role="group" aria-label="Filter">
      <select
        className={own ? "box own" : "box"}
        aria-label="Length"
        value={own ? "own" : known}
        onChange={(e) => {
          setOwn(e.target.value === "own");
          if (e.target.value !== "own") change({ seconds: LENGTHS[Number(e.target.value)][1] });
        }}
      >
        {LENGTHS.map(([name], i) => (
          <option key={name} value={i}>
            {name}
          </option>
        ))}
        <option value="own">My own</option>
      </select>
      {own && <span {...tip("Length", "Minutes and seconds, such as 1:30. A number by itself is seconds")}>{ends("seconds", "Length", readLength, clock)}</span>}
      <span {...tip("BPM", "The slowest and the fastest to show. Either can be left empty")}>
        {ends("bpm", "BPM", (text) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : null), String)}
      </span>
      <select className="box" aria-label="Status" value={sift.only} onChange={(e) => change({ only: e.target.value as Only })}>
        {ONLY.map(([only, name]) => (
          <option key={only} value={only}>
            {name}
          </option>
        ))}
      </select>
      {sifts(sift) && (
        <div>
          <Tool icon="close" name="Clear the filter" hint="Shows all the songs again" onClick={() => (setOwn(false), onSift(EVERYTHING))} />
          <Tool icon="save" name="Save this filter" hint="Keeps it in the list on the left, to use again" onClick={onSave} />
          {count > 0 && (
            <button className="box danger" aria-label={`${inList ? "Take out" : "Remove"} ${plural(count, "song")}`} onClick={onRemove}>
              {`${inList ? "Take out" : "Remove"} ${count.toLocaleString("en-GB")}`}
              <span>{count === 1 ? "\u00a0song" : "\u00a0songs"}</span>…
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type EndProps = { name: string; hint: string; value: number | null; read: (text: string) => number | null; show: (x: number) => string; onChange: (x: number | null) => void };

/** One end of a range, which counts when Enter is pressed or it's left. */
function End({ name, hint, value, read, show, onChange }: EndProps) {
  const [text, setText] = useState("");
  useEffect(() => setText(value === null ? "" : show(value)), [value]);
  const done = () => {
    const x = read(text);
    setText(x === null ? "" : show(x));
    if (x !== value) onChange(x);
  };
  return <input className="box" aria-label={name} placeholder={hint} value={text} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && done()} />;
}

type Status = { name: string; icon: IconName; style: string; why?: string } | null;

function statusOf(song: Song, p: Props, markPlayed: boolean): Status {
  const copy = p.copies?.get(song.id);
  if (copy) {
    const goes = p.selected.has(song.id);
    return { name: `${goes ? "Remove" : "Keep"}: ${kindOf(copy)}`, icon: goes ? "close" : "check", style: goes ? "faded" : "", why: copy.path };
  }
  if (song.id === p.playing) return { name: p.dj ? "Deck 1" : "Playing", icon: "live", style: p.on === 0 ? "now" : "next" };
  if (song.id === p.next) return { name: p.dj ? "Deck 2" : "Next", icon: p.dj ? "live" : "next", style: p.on === 0 ? "next" : "now" };
  if (song.missing) return { name: "File missing", icon: "warn", style: "faded", why: "The file isn't where it was" };
  if (tooShort(song)) return { name: "Too short", icon: "warn", style: "faded", why: "It’s under 10 seconds, which is too short to play or mix here" };
  if (song.problem) return { name: "Can't play", icon: "warn", style: "faded", why: song.problem };
  if (song.id === p.finding) return { name: "Finding BPM", icon: "wait", style: "muted" };
  if (markPlayed && p.played.has(song.id)) return { name: "Played", icon: "check", style: "played" };
  if (song.checked && !song.bpm) return { name: "No beat", icon: "none", style: "muted", why: "No steady beat, so it fades in and out" };
  return null;
}

type RowProps = {
  song: Song;
  index: number;
  status: Status;
  columns: typeof COLUMNS;
  selected: boolean;
  act: { pick: (e: MouseEvent) => void; play: () => void; queue: () => void; grab: (e: PointerEvent) => void; menu: (e: MouseEvent) => void };
};

function Row({ song, index, status, columns, selected, act }: RowProps) {
  const { listBpm, keysAs } = useSettings();
  /** What goes in a column, and what pops up over it if that says more. */
  const cell = (column: (typeof COLUMNS)[number]["column"]): [ReactNode, string?] => {
    if (column === "title") return [song.title, song.title];
    if (column === "artist") return [song.artist, song.artist];
    if (column === "bpm") return [song.bpm ? song.bpm.toFixed(listBpm) : "–"];
    if (column === "seconds") return [song.seconds ? clock(song.seconds) : "–"];
    if (column === "key") return [keyText(song.key, keysAs), song.key === null ? undefined : `${keyText(song.key, "letters")}, ${keyText(song.key, "numbers")}`];
    if (column === "added") return [dateText(song.added)];
    if (column === "type") return [typeOf(song)];
    if (column === "folder") return [folderOf(song), song.path];
    return [
      status && (
        <span className="state">
          <Icon name={status.icon} />
          {status.name}
        </span>
      ),
      status?.why,
    ];
  };
  return (
    <tr
      className={[status?.style, index % 2 && "odd"].filter(Boolean).join(" ")}
      aria-rowindex={index + 2}
      aria-selected={selected}
      onPointerDown={(e) => e.button === 0 && !(e.target as HTMLElement).closest("button") && act.grab(e)}
      onClick={act.pick}
      onDoubleClick={act.play}
      onContextMenu={act.menu}
    >
      {columns.map(({ column }) => {
        const [shows, about] = cell(column);
        return (
          <td key={column} className={`c-${column}`} title={about}>
            {shows}
          </td>
        );
      })}
      <td>
        <button aria-label={`Add ${song.title} to queue`} title="Add to queue" onClick={(e) => (e.stopPropagation(), act.queue())} onDoubleClick={(e) => e.stopPropagation()}>
          <Icon name="plus" />
        </button>
      </td>
    </tr>
  );
}
