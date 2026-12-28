import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { clock, engine, plural, type Now, type Progress, type Queued, type Song, type Switches } from "./engine";
import { Icon } from "./icons";

type Props = {
  now: Now;
  songs: Map<number, Song>;
  switches: Switches;
  progress: Progress;
  sourceName: string;
  onSwitches: (switches: Switches) => void;
  onMenu: (e: MouseEvent, queued: Queued) => void;
};

const LIMITS = [2, 4, 6, 8, 10, 12, 16];

export function Queue({ now, songs, switches, progress, sourceName, onSwitches, onMenu }: Props) {
  const list = useRef<HTMLOListElement>(null);
  /** The song being dragged, and the gap it would drop into. */
  const [drag, setDrag] = useState<{ entry: number; gap: number } | null>(null);
  const { queue } = now;
  const seconds = queue.reduce((sum, q) => sum + (songs.get(q.id)?.seconds ?? 0), 0);

  const grab = (e: PointerEvent<HTMLButtonElement>, entry: number, index: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ entry, gap: index });
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const box = list.current!.getBoundingClientRect();
    if (e.clientY < box.top + 24) list.current!.scrollTop -= 8;
    if (e.clientY > box.bottom - 24) list.current!.scrollTop += 8;
    const rows = [...list.current!.querySelectorAll<HTMLElement>("li[data-row]")];
    const gap = rows.filter((row) => {
      const { top, height } = row.getBoundingClientRect();
      return top + height / 2 < e.clientY;
    }).length;
    setDrag({ ...drag, gap });
  };
  const drop = () => {
    if (!drag) return;
    const from = queue.findIndex((q) => q.entry === drag.entry);
    const to = drag.gap > from ? drag.gap - 1 : drag.gap;
    if (from >= 0 && to !== from) engine.press({ do: "move", entry: drag.entry, to });
    setDrag(null);
  };
  const keys = (e: KeyboardEvent, entry: number, index: number) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (e.key === "Escape") setDrag(null);
    if (!step) return;
    e.preventDefault();
    engine.press({ do: "move", entry, to: Math.min(queue.length - 1, Math.max(0, index + step)) });
  };

  const flip = (name: "shuffle" | "noReplay" | "repeat") => () => onSwitches({ ...switches, [name]: !switches[name] });
  const finished = progress.done >= progress.total;

  return (
    <aside className="end">
      <section className="queue">
        <div className="heading">
          <h2>Queue</h2>
          {queue.length > 0 && <small>{`${plural(queue.length, "song")} · ${clock(seconds)}`}</small>}
        </div>
        {queue.length === 0 && (
          <p className="empty">
            Press <b>+</b> next to a song to queue it. {sourceName && `Until then, songs come from ${sourceName}.`}
          </p>
        )}
        <ol className="scroll" ref={list}>
          {queue.map((q, i) => {
            const song = songs.get(q.id);
            const isNext = i === 0 && now.next?.id === q.id;
            const dragged = drag?.entry === q.entry;
            const line = drag && drag.gap === i ? " above" : drag && drag.gap === queue.length && i === queue.length - 1 ? " below" : "";
            return (
              <li key={q.entry} data-row className={`${isNext ? "next" : ""}${dragged ? " drag" : ""}${line}`} onContextMenu={(e) => onMenu(e, q)}>
                <button
                  className="handle"
                  aria-label={`Move ${song?.title}. Use the up and down arrows.`}
                  onPointerDown={(e) => grab(e, q.entry, i)}
                  onPointerMove={move}
                  onPointerUp={drop}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => keys(e, q.entry, i)}
                >
                  <Icon name="grip" />
                </button>
                <span className="number">{i + 1}</span>
                <div className="desc">
                  <b title={song?.title}>{song?.title}</b>
                  <small>
                    {isNext && "Next · "}
                    {song?.artist}
                  </small>
                </div>
                <button aria-label={`Remove ${song?.title} from queue`} onClick={() => engine.press({ do: "unqueue", entry: q.entry })}>
                  <Icon name="close" />
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="options" aria-label="Playback settings">
        <Switch name="Shuffle" hint="Favours songs close in tempo" on={switches.shuffle} onFlip={flip("shuffle")} />
        <Switch name="Don’t replay played songs" on={switches.noReplay} onFlip={flip("noReplay")} />
        <Switch name="Repeat" on={switches.repeat} onFlip={flip("repeat")} />
        <label className="limit">
          <span>
            Speed change limit
            <small>Bigger gaps echo out</small>
          </span>
          <select className="box" value={switches.maxChange} onChange={(e) => onSwitches({ ...switches, maxChange: Number(e.target.value) })}>
            {LIMITS.map((limit) => (
              <option key={limit} value={limit}>
                {limit}%
              </option>
            ))}
          </select>
        </label>
      </section>
      <div className="progress">
        {progress.total > 0 && (
          <>
            <small>
              {finished
                ? `Beats checked in all ${plural(progress.total, "song")}`
                : `Finding beats: ${progress.done.toLocaleString("en-GB")} of ${plural(progress.total, "song")}`}
            </small>
            {!finished && <progress value={progress.done} max={progress.total} aria-label="Finding beats" />}
          </>
        )}
      </div>
    </aside>
  );
}

function Switch({ name, hint, on, onFlip }: { name: string; hint?: string; on: boolean; onFlip: () => void }) {
  return (
    <div className="row" onClick={onFlip}>
      <span>
        {name}
        {hint && <small>{hint}</small>}
      </span>
      <button className="switch" role="switch" aria-label={name} aria-checked={on} onClick={(e) => (e.stopPropagation(), onFlip())} />
    </div>
  );
}
