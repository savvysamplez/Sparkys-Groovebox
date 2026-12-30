// The two decks and the mixer while the songs mix themselves. They look the same as when they're worked
// by hand, and show what the Groovebox is doing with them. The sums are in automix.ts.

import { useEffect, useMemo, useRef, useState } from "react";
import { Grow, useArea, useAreas } from "./Area";
import { mixerFor, workings } from "./automix";
import { Deck, MixerDesk, useParts } from "./Booth";
import { MixStrip } from "./Decks";
import { engine, type InHand, type Now, type OnDeck, type Switches } from "./engine";
import { Icon } from "./icons";
import { correct, leftText, meter, placeAt, turnOf, type Clock, type Side } from "./mixer";
import { eachPicture } from "./frames";
import { settingsNow } from "./using";

const SIDES = [0, 1] as const;
const nothing = () => {};
const inHand = (song: OnDeck | null): InHand | null => song && { ...song, number: song.id, beats: [], bars: [], cues: Array(8).fill(null) };

type Props = {
  now: Now;
  position: number;
  /** The position is from before the last change. */
  stale: boolean;
  /** The beats of one of these songs are still to be found. */
  waiting: boolean;
  style: Switches["style"];
  /** The deck with the song that's playing. */
  on: Side;
  /** Only the strip along the top is showing. */
  slim: boolean;
  onSlim: (slim: boolean) => void;
  onToggle: () => void;
};

export function AutoDecks({ now, position, stale, waiting, style, on, slim: folded, onSlim, onToggle }: Props) {
  const { current, next, mix } = now;
  const alone = useAreas().big === "booth";
  const slim = folded && !alone;
  const first = useMemo(() => inHand(current), [current]);
  const second = useMemo(() => inHand(next), [next]);
  const decks = on === 0 ? [first, second] : [second, first];

  const meters = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const heads = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const parts = [useParts(), useParts()];
  const times = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const discs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const lines = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];

  // The place comes a few times a second, and the records turn smoothly in between.
  const clock = useRef<Clock | null>(null);
  const [placed, setPlaced] = useState(position);
  const heard = useRef({ number: -1, position: 0 });
  useEffect(() => {
    if (stale && current) return;
    const same = heard.current.number === now.number;
    clock.current = correct(same ? clock.current : null, position, now.playing ? 1 : 0, performance.now() / 1000);
    heard.current = { number: now.number, position };
    setPlaced(position);
  }, [position, stale, now.number, now.playing, current]);

  const latest = useRef({ now, on, decks });
  latest.current = { now, on, decks };
  useEffect(() => {
    let before = performance.now();
    const peaks = [0, 0];
    return eachPicture((time) => {
      const seconds = Math.min(0.1, (time - before) / 1000);
      before = time;
      const { now, on, decks } = latest.current;
      // It doesn't run on by itself for long, in case the music has stopped.
      const place = clock.current ? Math.min(placeAt(clock.current, time / 1000), heard.current.position + 0.6) : 0;
      const all = workings(now, place);
      for (const i of SIDES) {
        const [deck, { at, speed, playing, level }] = [decks[i], all[i === on ? 0 : 1]];
        const loud = deck && playing ? ((deck.outline[Math.floor(at * 10)] ?? 0) / 255) * level : 0;
        peaks[i] = Math.max(peaks[i] - seconds * 1.4, meter(loud), 0);
        meters[i].current?.style.setProperty("clip-path", `inset(${((1 - peaks[i]) * 100).toFixed(1)}% 0 0)`);
        const through = deck?.seconds ? Math.min(1, at / deck.seconds) : 0;
        heads[i].current?.style.setProperty("left", `${through * 100}%`);
        const turn = `rotate(${(at / turnOf(settingsNow().turns)) % 360}deg)`;
        parts[i].label.current?.style.setProperty("transform", turn);
        lines[i].current?.style.setProperty("transform", turn);
        discs[i].current?.style.setProperty("--at", through.toFixed(3));
        const { tenths, timeShown } = settingsNow();
        const left = deck ? leftText(timeShown === "played" ? at : (deck.seconds - at) / speed, tenths) : tenths ? "–:––.–" : "–:––";
        if (times[i].current && times[i].current.textContent !== left) times[i].current.textContent = left;
      }
    });
  }, []);

  const all = workings(now, placed);
  const mixing = !!mix && !!next && placed >= mix.mixStart;
  const mixer = mixerFor(now, placed, on);
  const seek = (at: number) => void engine.press({ do: "seek", number: now.number, seconds: at });
  const doing = (first: boolean) => {
    if (!(first ? current : next)) return "Empty";
    if (first) return mixing ? "Mixing out" : now.playing ? "left" : "Paused";
    return mixing ? "Mixing in" : next!.loading ? "Getting ready" : "Next";
  };

  return (
    <section {...useArea("booth", slim ? "decks booth auto slim" : "decks booth auto")} data-on={on} aria-label="Decks, mixing by themselves">
      <div className="djTop">
        {SIDES.map((side) => (
          <div key={side} className={`djTime ${side ? "next" : "now"}`}>
            <strong>{side + 1}</strong>
            <b ref={times[side]} role="timer" aria-label={`Time left on deck ${side + 1}`} title="Time left" />
            <small>{doing(side === on)}</small>
            {slim && <span title={decks[side]?.title}>{decks[side]?.title}</span>}
          </div>
        ))}
        <MixStrip now={now} position={position} waiting={waiting} on={on} style={style}>
          {!alone && (
            <button className={slim ? "djFold" : "djFold open"} aria-expanded={!slim} aria-label={slim ? "Show the decks" : "Fold away the decks"} title={slim ? "Show the records and the mixer" : "Fold away the records and the mixer, to make room below"} onClick={() => onSlim(!slim)}>
              <Icon name="more" />
            </button>
          )}
          <Grow area="booth" />
        </MixStrip>
      </div>
      {!slim && (
        <div className="djHands">
          {SIDES.map((side) => {
            const isFirst = side === on;
            const { at, speed, playing } = all[isFirst ? 0 : 1];
            // The mark is where the mix starts in each song.
            const cue = mix && next ? (isFirst ? Math.min(mix.mixStart, current?.seconds ?? 0) : mix.bStart) : 0;
            const matched = !isFirst && mix?.kind === "beatMatch";
            return (
              <Deck
                key={side}
                side={side}
                deck={decks[side]}
                coming={null}
                now={{ number: 0, at, cue, rate: speed, speed, playing, synced: matched, locked: true, peak: 0, from: null, to: null }}
                range={8}
                onRange={nothing}
                loop={4}
                onLoop={nothing}
                inHand={false}
                onTouch={nothing}
                onHold={nothing}
                onMove={nothing}
                parts={parts[side]}
                head={heads[side]}
                disc={discs[side]}
                line={lines[side]}
                auto={
                  isFirst
                    ? { hint: "Double-click a song in the list", play: current ? onToggle : null, name: now.playing ? "Pause" : "Play", go: current && !now.busy ? seek : null }
                    : { hint: "The next song goes here by itself", play: mixing ? onToggle : next && !next.loading && !now.busy ? () => void engine.press({ do: "mixNow" }) : null, name: !mixing ? "Start mixing into this one now" : now.playing ? "Pause" : "Play", go: null }
                }
              />
            );
          })}
          <MixerDesk mixer={mixer} onChange={nothing} meters={meters} auto />
        </div>
      )}
    </section>
  );
}
