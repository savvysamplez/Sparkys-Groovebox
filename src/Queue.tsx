import type { MouseEvent } from "react";
import { clock, engine, plural, type Now, type Progress, type Queued, type Song, type Switches } from "./engine";
import { Fold, Grow, useArea } from "./Area";
import { Icon } from "./icons";
import { useReorder } from "./Reorder";
import { Tool } from "./Tip";

type Props = {
  now: Now;
  songs: Map<number, Song>;
  switches: Switches;
  progress: Progress;
  sourceName: string;
  onSwitches: (switches: Switches) => void;
  onMenu: (e: MouseEvent, queued: Queued) => void;
  onPause: (paused: boolean) => void;
};

const LIMITS = [2, 4, 6, 8, 10, 12, 16];

export function Queue({ now, songs, switches, progress, sourceName, onSwitches, onMenu, onPause }: Props) {
  const { queue } = now;
  const seconds = queue.reduce((sum, q) => sum + (songs.get(q.id)?.seconds ?? 0), 0);

  const rows = useReorder(queue.map((q) => q.entry), (entry, to) => engine.press({ do: "move", entry, to }));

  const flip = (name: "shuffle" | "noReplay" | "repeat") => () => onSwitches({ ...switches, [name]: !switches[name] });
  const finished = progress.done >= progress.total;

  return (
    <aside {...useArea("queue", now.hands ? "end byHand" : "end")}>
      <section className="queue">
        <div className="heading">
          <h2>Queue</h2>
          {queue.length > 0 && <small>{`${plural(queue.length, "song")} · ${clock(seconds)}`}</small>}
          <Grow area="queue" />
          <Fold panel="right" name="queue" />
        </div>
        {queue.length === 0 && (
          <p className="empty">
            Press <b>+</b> next to a song to queue it. {sourceName && `Until then, songs come from ${sourceName}.`}
          </p>
        )}
        <ol className="scroll" ref={rows.list}>
          {queue.map((q, i) => {
            const song = songs.get(q.id);
            const isNext = i === 0 && now.next?.id === q.id;
            return (
              <li key={q.entry} data-row className={`${isNext ? "next " : ""}${rows.look(q.entry, i)}`} onContextMenu={(e) => onMenu(e, q)}>
                {rows.handle(q.entry, i, song?.title)}
                <span className="number">{i + 1}</span>
                <div className="desc">
                  <b title={song?.title}>{song?.title}</b>
                  <small>
                    {[isNext && "Next", song?.artist].filter(Boolean).join(" · ")}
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
            <div className="row">
              <small>
                {finished
                  ? `BPMs checked in all ${plural(progress.total, "song")}`
                  : progress.asked > 0 && progress.paused
                    ? `Finding BPMs: ${plural(progress.asked, "song")} to go`
                    : `${progress.paused ? "BPMs paused" : "Finding BPMs"}: ${progress.done.toLocaleString("en-GB")} of ${plural(progress.total, "song")}`}
              </small>
              {!finished &&
                (progress.paused && progress.asked === 0 ? (
                  <Tool icon="play" name="Find BPMs" hint="Carries on with the rest of your songs" onClick={() => onPause(false)} />
                ) : (
                  <Tool icon="pause" name="Pause finding BPMs" hint="Stops after the song it’s on. Songs you play, or ask for, still get done" onClick={() => onPause(true)} />
                ))}
            </div>
            {!finished && <progress value={progress.done} max={progress.total} aria-label="Finding BPMs" />}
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
