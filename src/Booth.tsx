// The two decks and the mixer, worked by hand. The sums are in mixer.ts, and the sound is in the engine.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Grow, SpaceKey, useArea } from "./Area";
import { correct, firstFrom, freshMixer, gainText, meter, percent, placeAt, RANGES, toneText, TURN, turned, withStrip, zoomed, ZOOM, type Clock, type Mixer, type Side, type SideNow } from "./mixer";
import { clock, engine, type InHand, type Now, type Song } from "./engine";
import { Icon } from "./icons";
import { paceOf } from "./Controls";
import { drawings, useDrawings } from "./themed";
import { Record, useParts } from "./Turntables";
import { turnedTo, useTurn } from "./turning";

const SIDES = [0, 1] as const;
/** How many times a second the picture of a song is worked out, as in the engine. */
const RATE = 150;

/** What the decks need to remember while other things are showing. */
export function useDj(now: Now) {
  const [mixer, setMixer] = useState(() => freshMixer(false));
  const [ranges, setRanges] = useState([8, 8]);
  /** The deck that was touched last, which the space bar plays. */
  const [last, setLast] = useState<Side>(0);
  // Moving a knob makes a lot of changes, so only the latest is sent, 25 times a second.
  const waiting = useRef<Mixer | null>(null);
  const change = useCallback((work: (mixer: Mixer) => Mixer) => {
    setMixer((old) => {
      const next = work(old);
      if (!waiting.current) setTimeout(() => (void engine.booth({ do: "mix", mixer: waiting.current! }), (waiting.current = null)), 40);
      waiting.current = next;
      return next;
    });
  }, []);
  const turnOn = (on: boolean) => {
    if (!on) return void engine.booth({ do: "close" });
    const mixer = freshMixer(now.playing && !!now.current, false);
    setMixer(mixer);
    setLast(0);
    void engine.booth({ do: "open", mixer });
  };
  return { on: !!now.hands, mixer, change, ranges, setRanges, last, setLast, turnOn, play: (side: Side) => void engine.booth({ do: "play", side }) };
}
export type Dj = ReturnType<typeof useDj>;

/** A song's wave, drawn once in pieces, so that sliding it along costs next to nothing. */
class Picture {
  static WIDE = 1024;
  static TALL = 128;
  pieces = new Map<number, HTMLCanvasElement>();
  constructor(
    public levels: Uint8Array,
    public side: Side,
  ) {}
  /** What it was drawn in, as the pieces are drawn again when the theme changes. */
  private inkedIn = drawings();
  piece(index: number) {
    if (this.inkedIn !== drawings()) this.pieces.clear(), (this.inkedIn = drawings());
    const ready = this.pieces.get(index);
    if (ready) return ready;
    if (this.pieces.size > 24) this.pieces.clear();
    const canvas = document.createElement("canvas");
    canvas.width = Picture.WIDE;
    canvas.height = Picture.TALL;
    const c = canvas.getContext("2d")!;
    // Bass, middle and treble.
    drawings().decks[this.side].forEach((colour, band) => {
      c.fillStyle = colour;
      for (let x = 0; x < Picture.WIDE; x++) {
        const level = this.levels[(index * Picture.WIDE + x) * 3 + band];
        if (!level) continue;
        const half = Math.max(0.5, (level / 255) ** 0.8 * (Picture.TALL / 2) * [1, 0.86, 0.62][band]);
        c.fillRect(x, Picture.TALL / 2 - half, 1, half * 2);
      }
    });
    this.pieces.set(index, canvas);
    return canvas;
  }
}

type Look = { place: number; cue: number; speed: number; zoom: number; deck: InHand | null; picture: Picture | null };

/** Draws one deck's wave, with the place that's heard in the middle. */
function drawWave(canvas: HTMLCanvasElement, { place, cue, speed, zoom, deck, picture }: Look) {
  const scale = window.devicePixelRatio || 1;
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, width, height);
  if (!deck) return;
  // Seconds that are heard are the same width on both decks, so beats that sound together line up.
  const wide = zoom / speed;
  const x = (t: number) => width / 2 + (t - place) * wide;
  const [from, to] = [place - width / 2 / wide, place + width / 2 / wide];
  const colours = drawings();
  c.fillStyle = colours.rim;
  c.fillRect(Math.max(0, x(0)), height / 2 - 0.5, Math.min(width, x(deck.seconds)) - Math.max(0, x(0)), 1);
  if (picture) {
    const each = Picture.WIDE / RATE;
    const last = Math.min(Math.floor(to / each), Math.floor(picture.levels.length / 3 / Picture.WIDE));
    for (let i = Math.max(0, Math.floor(from / each)); i <= last; i++) c.drawImage(picture.piece(i), x(i * each), 3, each * wide, height - 6);
  }
  const { beats, bars } = deck;
  const crowded = deck.bpm ? (60 / deck.bpm) * wide < 9 : false;
  for (let i = firstFrom(beats, from); i < beats.length && beats[i] <= to; i++) {
    if (crowded && !bars[i]) continue;
    c.fillStyle = `${colours.top}${bars[i] ? "a0" : "4a"}`;
    c.fillRect(x(beats[i]) - 0.5, 0, 1, height);
    if (bars[i]) c.fillRect(x(beats[i]) - 1.5, 0, 3, 5), c.fillRect(x(beats[i]) - 1.5, height - 5, 3, 5);
  }
  const mark = x(cue);
  if (mark > -8 && mark < width + 8) {
    c.fillStyle = colours.cue;
    c.fillRect(mark - 0.75, 0, 1.5, height);
    c.beginPath();
    c.moveTo(mark, 0), c.lineTo(mark + 9, 5), c.lineTo(mark, 10);
    c.fill();
  }
}

type Props = { now: Now; dj: Dj; songs: Map<number, Song> };

export function Booth({ now, dj, songs }: Props) {
  const hands = now.hands!;
  const { last } = dj;
  const [sides, setSides] = useState<SideNow[]>([]);
  const [zoom, setZoom] = useState(ZOOM.usual);
  const clocks = useRef<(Clock | null)[]>([null, null]);
  const peaks = useRef([0, 0]);
  const meters = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const waves = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const heads = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const parts = [useParts(), useParts()];

  // ---- Where the decks are ----

  useEffect(() => {
    let [over, timer, before] = [false, 0, ""];
    let numbers: number[] = [];
    const ask = async () => {
      if (!document.hidden) {
        const all = await engine.boothSides().catch(() => null);
        if (over) return;
        const when = performance.now() / 1000;
        all?.forEach((side, i) => {
          clocks.current[i] = correct(numbers[i] === side.number ? clocks.current[i] : null, side.at, side.rate, when);
          peaks.current[i] = Math.max(peaks.current[i], meter(side.peak));
        });
        if (all) {
          numbers = all.map((s) => s.number);
          // The wave moves by itself, so the rest is only drawn again when something it shows has changed.
          const shown = all.map((s) => [s.number, Math.floor(s.at), s.cue, s.speed.toFixed(4), s.playing, s.synced, s.locked].join()).join(";");
          if (shown !== before) setSides(all);
          before = shown;
        }
      }
      timer = window.setTimeout(ask, 30);
    };
    void ask();
    return () => ((over = true), clearTimeout(timer));
  }, []);

  // ---- Pictures of the songs ----

  const [pictures, setPictures] = useState<(Picture | null)[]>([null, null]);
  const numbers = hands.decks.map((d) => d?.number ?? 0);
  useEffect(() => {
    let [over, timer] = [false, 0];
    setPictures((old) => SIDES.map((i) => (old[i] && drawn.current[i] === hands.decks[i]?.id ? old[i] : null)));
    const fetch = async (tries: number) => {
      for (const i of SIDES) {
        const id = hands.decks[i]?.id;
        if (id === undefined || drawn.current[i] === id) continue;
        const levels = new Uint8Array(await engine.songPicture(id).catch(() => new ArrayBuffer(0)));
        if (over) return;
        if (levels.length === 0) {
          if (tries > 0) timer = window.setTimeout(() => void fetch(tries - 1), 300);
          continue;
        }
        drawn.current[i] = id;
        setPictures((old) => old.map((p, side) => (side === i ? new Picture(levels, i as Side) : p)));
      }
    };
    void fetch(10);
    return () => ((over = true), clearTimeout(timer));
  }, numbers);
  /** Which song each picture is of. */
  const drawn = useRef<(number | undefined)[]>([undefined, undefined]);

  // ---- Moving a song by hand ----

  const held = useRef<({ to: number; sent: number } | null)[]>([null, null]);
  const place = useCallback((side: Side) => held.current[side]?.to ?? (clocks.current[side] ? placeAt(clocks.current[side], performance.now() / 1000) : 0), []);
  const hold = useCallback((side: Side, on: boolean) => {
    if (on === !!held.current[side]) return;
    const at = place(side);
    const hand = held.current[side];
    if (hand && hand.to !== hand.sent) void engine.booth({ do: "hold", side, to: hand.to });
    held.current[side] = on ? { to: at, sent: at } : null;
    // Until the engine answers, it stays where it was let go of.
    clocks.current[side] = { at, when: performance.now() / 1000, rate: 0 };
    void engine.booth({ do: "hold", side, to: on ? at : null });
  }, [place]);
  const move = useCallback((side: Side, by: number) => {
    const hand = held.current[side];
    if (hand) hand.to = Math.min(latest.current.decks[side]?.seconds ?? 0, Math.max(-1.9, hand.to + by));
  }, []);

  const latest = useRef({ decks: hands.decks, sides, zoom, pictures });
  latest.current = { decks: hands.decks, sides, zoom, pictures };
  useEffect(() => {
    let [frame, before] = [0, performance.now()];
    const seen = ["", ""];
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const seconds = Math.min(0.1, (time - before) / 1000);
      before = time;
      const { decks, sides, zoom, pictures } = latest.current;
      for (const i of SIDES) {
        const hand = held.current[i];
        if (hand && hand.to !== hand.sent) void engine.booth({ do: "hold", side: i, to: (hand.sent = hand.to) });
        meters[i].current?.style.setProperty("transform", `scaleY(${peaks.current[i].toFixed(3)})`);
        peaks.current[i] = Math.max(0, peaks.current[i] - seconds * 1.4);
        const canvas = waves[i].current;
        const deck = decks[i];
        if (!canvas) continue;
        const look = { place: place(i), cue: sides[i]?.cue ?? 0, speed: sides[i]?.speed ?? 1, zoom, deck, picture: pictures[i] };
        const now = [look.place.toFixed(4), look.cue, look.speed, zoom, deck?.number, deck?.beats.length, pictures[i]?.levels.length, canvas.clientWidth, canvas.clientHeight].join();
        if (now === seen[i]) continue;
        seen[i] = now;
        drawWave(canvas, look);
        heads[i].current?.style.setProperty("left", `${deck ? Math.min(1, Math.max(0, look.place / deck.seconds)) * 100 : 0}%`);
        parts[i].label.current?.style.setProperty("transform", `rotate(${(look.place / TURN) % 360}deg)`);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const drag = (side: Side) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !hands.decks[side]) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = e.clientX;
      hold(side, true);
    },
    onPointerMove: (e: PointerEvent) => {
      if (!held.current[side]) return;
      move(side, (((from.current - e.clientX) * (sides[side]?.speed ?? 1)) / zoom) * paceOf(e));
      from.current = e.clientX;
    },
    onLostPointerCapture: () => hold(side, false),
  });
  const from = useRef(0);

  return (
    <section {...useArea("booth", "decks booth")} aria-label="DJ decks">
      <div className="djWaves" onWheel={(e) => setZoom((z) => zoomed(z, 2 ** (-e.deltaY / 300)))}>
        {SIDES.map((side) => (
          <canvas
            key={side}
            ref={waves[side]}
            className={hands.decks[side] ? "held" : undefined}
            aria-label={`Deck ${side + 1}, close up`}
            title={hands.decks[side] ? "Drag this to move the song. Hold Shift to move it slowly, or Ctrl for really slowly. Turn the wheel to zoom" : undefined}
            onPointerDownCapture={() => dj.setLast(side)}
            {...drag(side)}
          />
        ))}
        <div className="djHere" />
        <div className="djZoom" role="group" aria-label="Zoom">
          <button aria-label="Zoom out" title="Zoom out" disabled={zoom <= ZOOM.least} onClick={() => setZoom((z) => zoomed(z, 0.7))}>
            <Icon name="minus" />
          </button>
          <button aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOM.most} onClick={() => setZoom((z) => zoomed(z, 1.4))}>
            <Icon name="plus" />
          </button>
          <Grow area="booth" />
        </div>
      </div>
      <div className="djHands">
        {SIDES.map((side) => (
          <Deck
            key={side}
            side={side}
            deck={hands.decks[side]}
            coming={hands.loading[side] === null ? null : (songs.get(hands.loading[side])?.title ?? "")}
            now={sides[side]?.number === numbers[side] ? sides[side] : undefined}
            range={dj.ranges[side]}
            onRange={(range) => dj.setRanges((old) => old.map((r, i) => (i === side ? range : r)))}
            inHand={last === side}
            onTouch={() => dj.setLast(side)}
            onHold={(on) => hold(side, on)}
            onMove={(by) => move(side, by)}
            parts={parts[side]}
            head={heads[side]}
          />
        ))}
        <MixerDesk mixer={dj.mixer} onChange={dj.change} meters={meters} />
      </div>
    </section>
  );
}

type DeckProps = {
  side: Side;
  deck: InHand | null;
  /** The song that's being loaded. */
  coming: string | null;
  now?: SideNow;
  range: number;
  onRange: (range: number) => void;
  /** The space bar plays this one. */
  inHand: boolean;
  onTouch: () => void;
  onHold: (on: boolean) => void;
  onMove: (by: number) => void;
  parts: ReturnType<typeof useParts>;
  head: RefObject<HTMLElement | null>;
};

function Deck({ side, deck, coming, now, range, onRange, inHand, onTouch, onHold, onMove, parts, head }: DeckProps) {
  const speed = (deck && now?.speed) || 1;
  const off = !deck;
  const beatless = !deck?.beats.length;
  const left = deck ? Math.max(0, deck.seconds - (now?.at ?? 0)) / speed : 0;
  /** For a button that does something for as long as it's held. */
  const whileHeld = (act: (down: boolean) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => e.button === 0 && (e.currentTarget.setPointerCapture(e.pointerId), act(true)),
    onLostPointerCapture: () => act(false),
    onKeyDown: (e: KeyboardEvent) => e.key === "Enter" && !e.repeat && act(true),
    onKeyUp: (e: KeyboardEvent) => e.key === "Enter" && act(false),
  });
  const nudge = (by: number) => whileHeld((down) => void engine.booth({ do: "nudge", side, by: down ? by : 0 }));
  const setSpeed = (change: number) => void engine.booth({ do: "speed", side, speed: 1 + change / 100 });
  return (
    <section className={`djDeck ${side ? "next" : "now"}`} aria-label={`Deck ${side + 1}`} onPointerDownCapture={onTouch} onFocusCapture={onTouch}>
      <Platter deck={deck} parts={parts} onHold={onHold} onMove={onMove} />
      <div className="djBody">
        <div className="djName">
          <strong>{side + 1}</strong>
          <div>
            <b title={deck?.title}>{coming !== null ? `Loading ${coming}…` : (deck?.title ?? "Drag a song here")}</b>
            <small>{deck ? deck.artist || "\u00a0" : "or double-click one in the list"}</small>
          </div>
          <div className="djBpm">
            <b>{deck?.bpm ? (deck.bpm * speed).toFixed(1) : "–"}</b>
            <small>BPM</small>
          </div>
          <div className="djBpm">
            <b>{clock(left)}</b>
            <small>left</small>
          </div>
        </div>
        <Whole deck={deck} side={side} cue={now?.cue ?? 0} head={head} />
        <div className="djKeys">
          <button className="box djCue" disabled={off} title="Press this while the song is stopped to mark that place. Then hold it to play from there, and let go to go back. While the song is playing, it goes back to the mark and stops" {...whileHeld((down) => void engine.booth({ do: "cue", side, down }))}>
            Cue
          </button>
          <button className="box djPlay" disabled={off} aria-pressed={!!now?.playing} onClick={() => void engine.booth({ do: "play", side })}>
            <Icon name={now?.playing ? "pause" : "play"} />
            {now?.playing ? "Pause" : "Play"}
            {inHand && <SpaceKey plays="deck" />}
          </button>
          <button className="box" disabled={off || beatless} aria-pressed={!!now?.synced} title={!off && beatless ? "Its beats haven’t been found yet" : "Keep this deck’s beats in step with the other deck"} onClick={() => void engine.booth({ do: "sync", side: now?.synced ? null : side })}>
            Sync
          </button>
          <button className="box djNudge" disabled={off} aria-label="Slow it down a little while held" title="Hold this to let it fall back a little" {...nudge(-0.04)}>
            <Icon name="minus" />
          </button>
          <button className="box djNudge" disabled={off} aria-label="Speed it up a little while held" title="Hold this to push it on a little" {...nudge(0.04)}>
            <Icon name="plus" />
          </button>
        </div>
        <div className="djTempo">
          <span>Tempo</span>
          <input
            type="range"
            aria-label={`Tempo of deck ${side + 1}`}
            aria-valuetext={percent(speed)}
            title="Right is faster. Double-click to put it back to normal"
            min={-range}
            max={range}
            step={range / 200}
            data-notch={0.1}
            disabled={off}
            value={(speed - 1) * 100}
            onChange={(e) => setSpeed(Number(e.target.value))}
            onDoubleClick={() => setSpeed(0)}
          />
          <b>{percent(speed)}</b>
          <select aria-label="How far the tempo slider goes" title="How far the slider goes" value={range} onChange={(e) => onRange(Number(e.target.value))}>
            {RANGES.map((r) => (
              <option key={r} value={r}>{`±${r}%`}</option>
            ))}
          </select>
          <button className="box" aria-pressed={now?.locked ?? true} title="Keep the notes the same when the tempo changes" onClick={() => void engine.booth({ do: "lock", side, on: !(now?.locked ?? true) })}>
            Key lock
          </button>
        </div>
      </div>
    </section>
  );
}

/** The whole song, small. Pressing it goes there. */
function Whole({ deck, side, cue, head }: { deck: InHand | null; side: Side; cue: number; head: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const outline = deck?.outline;
  const loudest = useMemo(() => Math.max(1, ...(outline ?? [])), [outline]);
  const look = useDrawings();
  useEffect(() => {
    const c = canvas.current!.getContext("2d")!;
    const { width, height } = c.canvas;
    c.clearRect(0, 0, width, height);
    if (!outline?.length) return;
    c.fillStyle = look.decks[side][1];
    for (let x = 0; x < width; x += 2) {
      let level = 0;
      for (let i = Math.floor((x / width) * outline.length); i <= ((x + 2) / width) * outline.length; i++) level = Math.max(level, outline[i] ?? 0);
      const tall = Math.max(1, (level / loudest) ** 1.3 * height);
      c.fillRect(x, (height - tall) / 2, 1.3, tall);
    }
  }, [outline, loudest, side, look]);
  const go = (at: number) => deck && void engine.booth({ do: "seek", side, at: Math.max(0, Math.min(deck.seconds - 0.1, at)) });
  return (
    <div
      className="djWhole"
      role="button"
      tabIndex={deck ? 0 : -1}
      aria-label="Go to another part of the song"
      title={deck ? "Click to go to another part of the song" : undefined}
      onPointerDown={(e) => {
        const { left, width } = e.currentTarget.getBoundingClientRect();
        if (deck && e.button === 0) go(((e.clientX - left) / width) * deck.seconds);
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
        if (step && deck) go((parseFloat(head.current!.style.left) / 100) * deck.seconds + step);
      }}
    >
      <canvas ref={canvas} width={600} height={40} />
      {deck && (
        <>
          <i className="djMark" style={{ left: `${(cue / deck.seconds) * 100}%` }} />
          <i className="djHead" ref={head} />
        </>
      )}
    </div>
  );
}

/** The record, which can be turned by hand. */
function Platter({ deck, parts, onHold, onMove }: { deck: InHand | null; parts: ReturnType<typeof useParts>; onHold: (on: boolean) => void; onMove: (by: number) => void }) {
  const angle = useRef(0);
  const pointing = (e: PointerEvent<HTMLElement>) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    return (Math.atan2(e.clientY - top - height / 2, e.clientX - left - width / 2) * 180) / Math.PI;
  };
  return (
    <div className="djPlatter">
      <div
        className={deck ? "djDisc held" : "djDisc"}
        title={deck ? "Turn the record to move the song. Hold Shift or Ctrl to move it slowly" : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0 || !deck) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          angle.current = pointing(e);
          onHold(true);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const to = pointing(e);
          onMove(turned(angle.current, to) * TURN * paceOf(e));
          angle.current = to;
        }}
        onLostPointerCapture={() => onHold(false)}
      >
        {deck && <Record key={deck.number} parts={parts} song={deck} />}
      </div>
    </div>
  );
}

const TONES = [["High", 2], ["Mid", 1], ["Low", 0]] as const;

function MixerDesk({ mixer, onChange, meters }: { mixer: Mixer; onChange: Dj["change"]; meters: RefObject<HTMLElement | null>[] }) {
  return (
    <section className="djMixer" aria-label="Mixer">
      {SIDES.map((side) => {
        const strip = mixer.strips[side];
        const set = (change: Partial<typeof strip>) => onChange((old) => withStrip(old, side, change));
        const swap = <T,>(all: [T, T, T], band: number, to: T) => all.map((one, i) => (i === band ? to : one)) as [T, T, T];
        return (
          <div key={side} className={`djStrip ${side ? "next" : "now"}`}>
            <div className="djKnobs">
              <span className="djGain">Gain</span>
              <Knob name={`Gain of deck ${side + 1}`} value={strip.gain} text={gainText(strip.gain)} onChange={(gain) => set({ gain })} />
              {TONES.map(([name, band]) => (
                <div key={name} className="djTone">
                  <button className="djKill" aria-pressed={strip.kill[band]} title={strip.kill[band] ? `Bring the ${name.toLowerCase()} sounds back` : `Cut the ${name.toLowerCase()} sounds out`} onClick={() => set({ kill: swap(strip.kill, band, !strip.kill[band]) })}>
                    {name}
                  </button>
                  <Knob name={`${name} of deck ${side + 1}`} value={strip.eq[band]} text={strip.kill[band] ? "Cut out" : toneText(strip.eq[band])} dim={strip.kill[band]} onChange={(to) => set({ eq: swap(strip.eq, band, to) })} />
                </div>
              ))}
            </div>
            <div className="djLevels">
              <input className="djFader" type="range" aria-label={`Volume of deck ${side + 1}`} title={`Volume of deck ${side + 1}. Double-click for all the way up`} value={Math.round(strip.fader * 100)} onChange={(e) => set({ fader: Number(e.target.value) / 100 })} onDoubleClick={() => set({ fader: 1 })} />
              <div className="djMeter">
                <i ref={meters[side]} />
              </div>
            </div>
          </div>
        );
      })}
      <div className="djCross">
        <strong className="now">1</strong>
        <input
          type="range"
          aria-label="Crossfader"
          title="From one deck to the other. Double-click for the middle"
          value={Math.round(mixer.cross * 100)}
          onChange={(e) => {
            const cross = Number(e.target.value) / 100;
            onChange((old) => ({ ...old, cross }));
          }}
          onDoubleClick={() => onChange((old) => ({ ...old, cross: 0.5 }))}
        />
        <strong className="next">2</strong>
        <button className="box" aria-pressed={mixer.sharp} title="Smooth fades across gradually. Sharp cuts straight in, for scratching and quick changes" onClick={() => onChange((old) => ({ ...old, sharp: !old.sharp }))}>
          {mixer.sharp ? "Sharp" : "Smooth"}
        </button>
      </div>
    </section>
  );
}

type KnobProps = { name: string; value: number; text: string; dim?: boolean; onChange: (value: number) => void };

/** Turned by dragging up and down. A double-click puts it back in the middle. */
function Knob({ name, value, text, dim, onChange }: KnobProps) {
  const last = useRef<{ y: number; value: number } | null>(null);
  const set = (to: number) => onChange(Math.min(1, Math.max(-1, to)));
  const box = useTurn<HTMLDivElement>((way, slow) => set(turnedTo({ value, min: -1, max: 1, step: 0.01 }, way, slow, slow ? 0.01 : 0.05)));
  const end = value * 135;
  const point = (degrees: number, r: number) => `${(r * Math.sin((degrees * Math.PI) / 180)).toFixed(2)} ${(-r * Math.cos((degrees * Math.PI) / 180)).toFixed(2)}`;
  return (
    <div
      ref={box}
      className={dim ? "djKnob dim" : "djKnob"}
      role="slider"
      tabIndex={0}
      aria-label={name}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={text}
      title={`${name}: ${text}. Drag it up or down, or use the mouse wheel. Double-click for the middle`}
      style={{ "--turn": `${end}deg` } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = { y: e.clientY, value };
      }}
      onPointerMove={(e) => {
        const from = last.current;
        if (!from) return;
        from.value = Math.min(1, Math.max(-1, from.value + ((from.y - e.clientY) / 70) * paceOf(e)));
        from.y = e.clientY;
        set(Math.abs(from.value) < 0.04 ? 0 : from.value); // the middle is easy to find
      }}
      onLostPointerCapture={() => (last.current = null)}
      onDoubleClick={() => set(0)}
      onKeyDown={(e) => {
        const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
        if (step) e.preventDefault(), set(value + step);
        if (e.key === "Home") set(0);
      }}
    >
      <svg viewBox="-20 -20 40 40" aria-hidden="true">
        <path d={`M${point(-135, 17)}A17 17 0 1 1 ${point(135, 17)}`} stroke="var(--edge)" />
        {value !== 0 && <path d={`M${point(0, 17)}A17 17 0 0 ${value > 0 ? 1 : 0} ${point(end, 17)}`} stroke="var(--mine)" />}
        <circle r="12.5" fill="var(--button)" stroke="var(--rim)" />
        <path className="djPoint" d="M0 -5V-11.5" />
      </svg>
    </div>
  );
}
