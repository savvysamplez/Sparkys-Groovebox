import type { MouseEvent } from "react";
import { clock, engine, plural, type Now, type Queued, type Song } from "./engine";
import { Fold, Grow, useArea } from "./Area";
import { ONLY_OURS } from "./Bands";
import { Icon } from "./icons";
import { useReorder } from "./Reorder";

type Props = {
  now: Now;
  songs: Map<number, Song>;
  sourceName: string;
  onMenu: (e: MouseEvent, queued: Queued) => void;
  /** Whether other apps are being listened to, which can't be mixed. */
  notOurs: boolean;
  /** Works the decks by hand, or lets the songs mix themselves. */
  onDj: (on: boolean) => void;
};

export function Queue({ now, songs, sourceName, onMenu, notOurs, onDj }: Props) {
  const { queue } = now;
  const seconds = queue.reduce((sum, q) => sum + (songs.get(q.id)?.seconds ?? 0), 0);

  const rows = useReorder(queue.map((q) => q.entry), (entry, to) => engine.press({ do: "move", entry, to }));

  return (
    <aside {...useArea("queue", "end")}>
      <div className="heading modes" role="group" aria-label="Who does the mixing">
        {([false, true] as const).map((dj) => (
          <button key={String(dj)} aria-pressed={!!now.hands === dj} disabled={notOurs} title={notOurs ? ONLY_OURS : dj ? "Two decks to mix by hand" : "The songs mix themselves"} onClick={() => !!now.hands === dj || onDj(dj)}>
            {dj ? "DJ" : "Auto mix"}
          </button>
        ))}
      </div>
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
    </aside>
  );
}
