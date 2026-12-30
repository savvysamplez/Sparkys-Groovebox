// The two decks and the mixer, worked by hand. The sums are in mixer.ts, and the sound is in the engine.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { Grow, SpaceKey, useArea, useAreas } from "./Area";
import { caught, correct, firstFrom, freshMixer, gainText, heard, leftText, loopSize, loopText, meter, percent, placeAt, RANGES, sent, toneText, turned, turnOf, withStrip, zoomed, ZOOM, type Clock, type Mixer, type Side, type SideNow } from "./mixer";
import { clock, engine, plural, type InHand, type Now, type Song } from "./engine";
import { Icon } from "./icons";
import { paceOf } from "./Controls";
import { eachPicture } from "./frames";
import { NO_POINTS, type Points } from "./points";
import type { Question } from "./Popups";
import { drawings, useDrawings } from "./themed";
import { tip } from "./Tip";
import { Record, useParts } from "./Turntables";
export { useParts };
import { rulesOf, type Settings } from "./settings";
import { useDoes } from "./shortcuts";
import { dragged, howToDrag, turnedTo, useTurn } from "./turning";
import { settingsNow, useSettings } from "./using";

/** The user's plugins, which are part of the mixer but have a window of their own. */
export const FxContext = createContext<{ /** How many are changing the sound now. */ working: number; open: boolean; onOpen: () => void }>({ working: 0, open: false, onOpen: () => {} });

const SIDES = [0, 1] as const;
/** How many times a second the picture of a song is worked out, as in the engine. */
const RATE = 150;

/** Does something now, and again whenever this changes. */
function useWhen(value: unknown, act: () => void) {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => latest.current(), [value]);
}

/** What the decks need to remember while other things are showing. Only the main window has the mixer. */
export function useDj(now: Now, main: boolean) {
  const settings = useSettings();
  const [mixer, setMixer] = useState(() => freshMixer(false, settings.curve === "sharp"));
  const [ranges, setRanges] = useState([settings.range, settings.range]);
  /** How many beats each deck's next loop is. */
  const [loops, setLoops] = useState([settings.loopSize, settings.loopSize]);
  const on = !!now.hands;
  /** The deck that was touched last, which the space bar plays. */
  const [last, setLast] = useState<Side>(0);
  // Moving a knob makes a lot of changes, so only the latest is sent, 25 times a second.
  const waiting = useRef<Mixer | null>(null);
  const change = useCallback((work: (mixer: Mixer) => Mixer) => {
    setMixer((old) => {
      const next = work(old);
      if (!waiting.current) setTimeout(() => (void engine.booth({ do: "mix", mixer: sent(waiting.current!, settingsNow()) }), (waiting.current = null)), 40);
      waiting.current = next;
      return next;
    });
  }, []);
  /** `side` is the deck that has the song that's playing. */
  const turnOn = (on: boolean, side: Side = 0) => {
    if (!on) return void engine.booth({ do: "close" });
    // Whatever is playing stays on the deck it's on, which the engine tells by the crossfader.
    const { curve, crossFlip, range, loopSize } = settingsNow();
    const mixer = { ...freshMixer(false, curve === "sharp"), ...(now.current && { cross: side }) };
    setRanges([range, range]);
    setLoops([loopSize, loopSize]);
    setLast(side);
    void engine.booth({ do: "open", mixer });
    // On the screen it's the other way round, if that's how they like it.
    change(() => ({ ...mixer, cross: crossFlip ? 1 - mixer.cross : mixer.cross }));
  };

  // A new choice counts at once, though some are only for how the decks are when they open.
  const rules = JSON.stringify(rulesOf(settings));
  useWhen(rules, () => main && void engine.booth({ do: "rules", rules: rulesOf(settings) }));
  useWhen([on, settings.crossOn, settings.crossFlip, settings.faders, settings.cuts].join(), () => main && on && change((mixer) => ({ ...mixer })));
  useWhen(settings.curve, () => main && on && change((mixer) => ({ ...mixer, sharp: settings.curve === "sharp" })));
  useWhen(settings.range, () => setRanges([settings.range, settings.range]));
  useWhen(settings.loopSize, () => setLoops([settings.loopSize, settings.loopSize]));

  const numbers = now.hands?.decks.map((d) => d?.number ?? 0);
  const before = useRef<number[] | undefined>(undefined);
  useWhen(numbers?.join(), () => {
    const old = before.current;
    before.current = numbers;
    if (!old || !numbers || !main || !settings.freshKnobs) return;
    for (const side of SIDES) if (numbers[side] !== old[side]) change((mixer) => withStrip(mixer, side, { gain: 0, eq: [0, 0, 0], kill: [false, false, false] }));
  });
  return { on, mixer, change, ranges, setRanges, loops, setLoops, last, setLast, turnOn, play: (side: Side) => void engine.booth({ do: "play", side }) };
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
  /** Whether each part of the sound has its own colour. */
  private bands = true;
  /** What it was drawn in, as the pieces are drawn again when the theme changes. */
  private inkedIn = drawings();
  piece(index: number) {
    const bands = settingsNow().waveColours === "bands";
    if (this.inkedIn !== drawings() || this.bands !== bands) this.pieces.clear(), (this.inkedIn = drawings()), (this.bands = bands);
    const ready = this.pieces.get(index);
    if (ready) return ready;
    if (this.pieces.size > 24) this.pieces.clear();
    const canvas = document.createElement("canvas");
    canvas.width = Picture.WIDE;
    canvas.height = Picture.TALL;
    const c = canvas.getContext("2d")!;
    // Bass, middle and treble.
    drawings().decks[this.side].forEach((colour, band, all) => {
      c.fillStyle = bands ? colour : all[1];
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

/** The colour of a hot cue on a canvas. */
const hotInk = (slot: number, side: Side) => (settingsNow().hotColours === "each" ? drawings().sixteen[slot] : drawings().decks[side][1]);
/** And anywhere else. */
const hotColour = (slot: number, side: Side, colours: Settings["hotColours"]) => (colours === "each" ? `var(--pad${slot})` : side ? "var(--orange)" : "var(--blue)");

type Look = { side: Side; place: number; cue: number; speed: number; zoom: number; deck: InHand | null; picture: Picture | null; from: number | null; to: number | null };

/** Draws one deck's wave, with the place that's heard under the line. */
function drawWave(canvas: HTMLCanvasElement, { side, place, cue, speed, zoom, deck, picture, from: start, to: end }: Look) {
  const scale = window.devicePixelRatio || 1;
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, width, height);
  if (!deck) {
    c.fillStyle = drawings().rim;
    return c.fillRect(0, height / 2 - 0.5, width, 1);
  }
  // Seconds that are heard are the same width on both decks, so beats that sound together line up.
  const wide = zoom / speed;
  const { heardAt, beatLines } = settingsNow();
  const x = (t: number) => width * heardAt + (t - place) * wide;
  const [from, to] = [place - (width * heardAt) / wide, place + (width * (1 - heardAt)) / wide];
  const colours = drawings();
  c.fillStyle = colours.rim;
  c.fillRect(Math.max(0, x(0)), height / 2 - 0.5, Math.min(width, x(deck.seconds)) - Math.max(0, x(0)), 1);
  if (picture) {
    const each = Picture.WIDE / RATE;
    const last = Math.min(Math.floor(to / each), Math.floor(picture.levels.length / 3 / Picture.WIDE));
    for (let i = Math.max(0, Math.floor(from / each)); i <= last; i++) c.drawImage(picture.piece(i), x(i * each), 3, each * wide, height - 6);
  }
  if (start !== null && end !== null) {
    c.fillStyle = `${colours.top}30`;
    c.fillRect(x(start), 0, (end - start) * wide, height);
    c.fillStyle = colours.top;
    for (const edge of [start, end]) c.fillRect(x(edge) - 1, 0, 2, height);
  }
  const { beats, bars } = deck;
  const crowded = beatLines === "bars" || (deck.bpm ? (60 / deck.bpm) * wide < 9 : false);
  for (let i = beatLines === "off" ? beats.length : firstFrom(beats, from); i < beats.length && beats[i] <= to; i++) {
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
  c.font = "700 10px Segoe UI, sans-serif";
  c.textAlign = "center";
  deck.cues.forEach((at, i) => {
    if (at === null || at < from - 1 || at > to) return;
    const left = x(at);
    c.fillStyle = hotInk(i, side);
    c.fillRect(left - 0.75, 0, 1.5, height);
    c.fillRect(left, height - 13, 12, 13);
    c.fillStyle = "#0c0e12"; // as on the pads
    c.fillText(String(i + 1), left + 6, height - 3);
  });
}

type Props = { now: Now; dj: Dj; songs: Map<number, Song>; /** Only the waves are showing. */ slim: boolean; onSlim: (slim: boolean) => void };

export function Booth({ now, dj, songs, slim: folded, onSlim }: Props) {
  const hands = now.hands!;
  const { last } = dj;
  const alone = useAreas().big === "booth";
  const slim = folded && !alone;
  const [sides, setSides] = useState<SideNow[]>([]);
  const settings = useSettings();
  const [zoom, setZoom] = useState(settings.zoom);
  useWhen(settings.zoom, () => setZoom(settings.zoom));
  const clocks = useRef<(Clock | null)[]>([null, null]);
  const peaks = useRef([0, 0]);
  const meters = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  /** The lines that stay at the loudest for a moment, how high they are, and how long they've to stay. */
  const holds = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const tops = useRef([{ high: 0, wait: 0 }, { high: 0, wait: 0 }]);
  const waves = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const heads = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const parts = [useParts(), useParts()];
  const times = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  /** The small writing under each time. */
  const unders = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  /** The record, with its ring for how much has played, and the line on it that goes round. */
  const discs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const lines = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];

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
          peaks.current[i] = Math.max(peaks.current[i], meter(side.peak * (settingsNow().meters === "heard" ? latest.current.loud[i] : 1)));
        });
        if (all) {
          numbers = all.map((s) => s.number);
          // The wave moves by itself, so the rest is only drawn again when something it shows has changed.
          const shown = all.map((s) => [s.number, Math.floor(s.at), s.cue, s.speed.toFixed(4), s.playing, s.synced, s.locked, s.from, s.to].join()).join(";");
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

  const loud = useMemo(() => heard(sent(dj.mixer, settings)), [dj.mixer, settings]);
  const latest = useRef({ decks: hands.decks, sides, zoom, pictures, slim, loud });
  latest.current = { decks: hands.decks, sides, zoom, pictures, slim, loud };
  useEffect(() => {
    let before = performance.now();
    const seen = ["", ""];
    let drawnWith = settingsNow();
    return eachPicture((time) => {
      const seconds = Math.min(0.1, (time - before) / 1000);
      before = time;
      const { decks, sides, zoom, pictures, slim } = latest.current;
      const settings = settingsNow();
      if (settings !== drawnWith) (drawnWith = settings), seen.fill("");
      const turnBy = turnOf(settings.turns);
      for (const i of SIDES) {
        const hand = held.current[i];
        if (hand && hand.to !== hand.sent) void engine.booth({ do: "hold", side: i, to: (hand.sent = hand.to) });
        meters[i].current?.style.setProperty("clip-path", `inset(${((1 - peaks.current[i]) * 100).toFixed(1)}% 0 0)`);
        peaks.current[i] = Math.max(0, peaks.current[i] - seconds * settings.falls);
        const top = tops.current[i];
        if (peaks.current[i] >= top.high) (top.high = peaks.current[i]), (top.wait = 1);
        else if ((top.wait -= seconds) < 0) top.high = Math.max(0, top.high - seconds * settings.falls);
        if (holds[i].current) holds[i].current.style.bottom = `calc(${(top.high * 100).toFixed(1)}% - 2px)`;
        const canvas = waves[i].current;
        const deck = decks[i];
        if (!canvas) continue;
        const look = { side: i, place: place(i), cue: sides[i]?.cue ?? 0, speed: sides[i]?.speed ?? 1, zoom, deck, picture: pictures[i], from: sides[i]?.from ?? null, to: sides[i]?.to ?? null };
        const now = [look.place.toFixed(4), look.cue, look.speed, zoom, deck?.number, deck?.beats.length, pictures[i]?.levels.length, canvas.clientWidth, canvas.clientHeight, slim, look.from, look.to, deck?.cues, sides[i]?.playing].join();
        if (now === seen[i]) continue;
        seen[i] = now;
        drawWave(canvas, look);
        const through = deck?.seconds ? Math.min(1, Math.max(0, look.place / deck.seconds)) : 0;
        heads[i].current?.style.setProperty("left", `${through * 100}%`);
        const turn = `rotate(${(look.place / turnBy) % 360}deg)`;
        parts[i].label.current?.style.setProperty("transform", turn);
        lines[i].current?.style.setProperty("transform", turn);
        discs[i].current?.style.setProperty("--at", through.toFixed(3));
        const remains = deck ? (deck.seconds - Math.max(0, look.place)) / look.speed : 0;
        const text = (seconds: number) => (deck ? leftText(seconds, settings.tenths) : settings.tenths ? "–:––.–" : "–:––");
        const main = text(settings.timeShown === "left" ? remains : look.place);
        const under = !deck ? "Empty" : settings.timeShown === "left" ? "left" : settings.timeShown === "played" ? "played" : `${text(remains)} left`;
        const [time, small] = [times[i].current, unders[i].current];
        if (time && time.textContent !== main) time.textContent = main;
        if (small && small.textContent !== under) small.textContent = under;
        time?.classList.toggle("soon", !!deck && !!sides[i]?.playing && remains <= settings.warn);
      }
    });
  }, []);

  const drag = (side: Side) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !hands.decks[side] || !settings.dragWaves) return;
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

  // ---- Keys for each deck ----

  const reach = [settings.loopLeast, settings.loopMost] as const;
  const keysFor = <N extends 1 | 2>(n: N) => {
    const side = (n - 1) as Side;
    const [now, deck] = [sides[side], hands.decks[side]];
    const size = (way: 1 | -1) => {
      const beats = loopSize(dj.loops[side], way, reach);
      dj.setLoops((old) => old.map((l, i) => (i === side ? beats : l)));
      if (now?.to != null) void engine.booth({ do: "loop", side, beats });
    };
    const act = (work: () => unknown) => () => void (deck && (dj.setLast(side), work()));
    const withBeats = (work: () => unknown) => act(() => deck!.beats.length > 0 && work());
    return {
      [`sync${n}`]: withBeats(() => engine.booth({ do: "sync", side: now?.synced ? null : side })),
      [`lock${n}`]: act(() => engine.booth({ do: "lock", side, on: !(now?.locked ?? true) })),
      [`loop${n}`]: withBeats(() => engine.booth({ do: "loop", side, beats: now?.to != null ? null : dj.loops[side] })),
      [`half${n}`]: withBeats(() => size(-1)),
      [`double${n}`]: withBeats(() => size(1)),
    };
  };
  useDoes("decks", { ...keysFor(1), ...keysFor(2) });

  return (
    <section {...useArea("booth", slim ? "decks booth slim" : "decks booth")} aria-label="DJ decks">
      <div className="djTop">
        {SIDES.map((side) => (
          <div key={side} className={`djTime ${side ? "next" : "now"}`} onPointerDownCapture={() => dj.setLast(side)}>
            <strong>{side + 1}</strong>
            <b ref={times[side]} role="timer" aria-label={`Time ${settings.timeShown === "left" ? "left" : "played"} on deck ${side + 1}`} title={settings.timeShown === "left" ? "Time left, at this speed" : "Time played"} />
            {slim ? (
              <button className="box" disabled={!hands.decks[side]} aria-label={sides[side]?.playing ? `Pause deck ${side + 1}` : `Play deck ${side + 1}`} aria-pressed={!!sides[side]?.playing} title={hands.decks[side]?.title} onClick={() => dj.play(side)}>
                <Icon name={sides[side]?.playing ? "pause" : "play"} />
                <span>{hands.decks[side]?.title ?? "Empty"}</span>
              </button>
            ) : (
              <small ref={unders[side]} />
            )}
          </div>
        ))}
        <div className="djWaves" onWheel={(e) => settings.wheelZooms && setZoom((z) => zoomed(z, 2 ** (-e.deltaY / 300)))}>
          {SIDES.map((side) => (
            <canvas
              key={side}
              ref={waves[side]}
              className={hands.decks[side] && settings.dragWaves ? "held" : undefined}
              aria-label={`Deck ${side + 1}, close up`}
              title={(hands.decks[side] && [settings.dragWaves && "Drag this to move the song. Hold Shift to move it slowly, or Ctrl for really slowly.", settings.wheelZooms && "Turn the wheel to zoom"].filter(Boolean).join(" ")) || undefined}
              onPointerDownCapture={() => dj.setLast(side)}
              {...drag(side)}
            />
          ))}
          <div className="djHere" style={{ left: `${settings.heardAt * 100}%` }} />
          <div className="djZoom" role="group" aria-label="Zoom">
            <button aria-label="Zoom out" title="Zoom out" disabled={zoom <= ZOOM.least} onClick={() => setZoom((z) => zoomed(z, 0.7))}>
              <Icon name="minus" />
            </button>
            <button aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOM.most} onClick={() => setZoom((z) => zoomed(z, 1.4))}>
              <Icon name="plus" />
            </button>
            {!alone && (
              <button className={slim ? "djFold" : "djFold open"} aria-expanded={!slim} aria-label={slim ? "Show the decks" : "Fold away the decks"} title={slim ? "Show the records and the mixer" : "Fold away the records and the mixer, to make room below"} onClick={() => onSlim(!slim)}>
                <Icon name="more" />
              </button>
            )}
            <Grow area="booth" />
          </div>
        </div>
      </div>
      {!slim && (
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
              loop={dj.loops[side]}
              onLoop={(beats) => dj.setLoops((old) => old.map((l, i) => (i === side ? beats : l)))}
              inHand={last === side}
              onTouch={() => dj.setLast(side)}
              onHold={(on) => hold(side, on)}
              onMove={(by) => move(side, by)}
              parts={parts[side]}
              head={heads[side]}
              disc={discs[side]}
              line={lines[side]}
            />
          ))}
          <MixerDesk mixer={dj.mixer} onChange={dj.change} meters={meters} holds={holds} />
        </div>
      )}
    </section>
  );
}

/** Where Auto mix brings each song in and takes it out, and a menu for changing that. */
export const AskContext = createContext<(question: Question) => void>(() => {});
export const PointsContext = createContext<{ of: (song: number) => Points; onMenu: (e: MouseEvent, song: number, at: number) => void } | null>(null);

type DeckProps = {
  side: Side;
  deck: InHand | null;
  /** The song that's being loaded. */
  coming: string | null;
  now?: SideNow;
  range: number;
  onRange: (range: number) => void;
  /** How many beats its loop is, or the next one will be. */
  loop: number;
  onLoop: (beats: number) => void;
  /** The space bar plays this one. */
  inHand: boolean;
  onTouch: () => void;
  onHold: (on: boolean) => void;
  onMove: (by: number) => void;
  parts: ReturnType<typeof useParts>;
  head: RefObject<HTMLElement | null>;
  disc: RefObject<HTMLDivElement | null>;
  line: RefObject<HTMLElement | null>;
  /** The songs are mixing themselves, so all that works is what's here. `play` is what its Play button does. */
  auto?: { hint: string; play: (() => void) | null; name: string; go: ((at: number) => void) | null };
};

const BY_ITSELF = "Auto mix is working this. To work it yourself, press DJ above the queue";
const NO_CUES: null[] = Array(8).fill(null);

export function Deck({ side, deck, coming, now, range, onRange, loop, onLoop, inHand, onTouch, onHold, onMove, parts, head, disc, line, auto }: DeckProps) {
  const settings = useSettings();
  const ask = useContext(AskContext);
  const reach = [settings.loopLeast, settings.loopMost] as const;
  const speed = (deck && now?.speed) || 1;
  const off = !deck || !!auto;
  const beatless = !deck?.beats.length;
  /** For a button that does something for as long as it's held. */
  const whileHeld = (act: (down: boolean) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => e.button === 0 && (e.currentTarget.setPointerCapture(e.pointerId), act(true)),
    onLostPointerCapture: () => act(false),
    onKeyDown: (e: KeyboardEvent) => e.key === "Enter" && !e.repeat && act(true),
    onKeyUp: (e: KeyboardEvent) => e.key === "Enter" && act(false),
  });
  const nudge = (by: number) => whileHeld((down) => void engine.booth({ do: "nudge", side, by: down ? by : 0 }));
  const looping = now?.to != null;
  /** A loop that's going round changes at once. */
  const setLoop = (beats: number) => {
    onLoop(beats);
    if (looping) void engine.booth({ do: "loop", side, beats });
  };
  const turnLoop = useTurn<HTMLDivElement>(off || beatless ? null : (way) => loopSize(loop, way, reach) !== loop && setLoop(loopSize(loop, way, reach)));
  const setSpeed = (change: number) => void engine.booth({ do: "speed", side, speed: 1 + change / 100 });
  /** The slider is upside down for those who are used to decks where up is slower. */
  const way = settings.upIs === "faster" ? 1 : -1;
  const change = (speed - 1) * 100;
  return (
    <section className={`djDeck ${side ? "next" : "now"}`} aria-label={`Deck ${side + 1}`} title={auto && BY_ITSELF} onPointerDownCapture={onTouch} onFocusCapture={onTouch}>
      <div className="djBody">
        <div className="djName">
          <div>
            <b title={deck?.title}>{coming !== null ? `Loading ${coming}…` : (deck?.title ?? (auto ? "Empty" : "Drag a song here"))}</b>
            <small>{deck ? (settings.artist && deck.artist) || "\u00a0" : (auto?.hint ?? "or double-click one in the list")}</small>
          </div>
          <div className="djBpm">
            <b>{deck?.bpm ? (deck.bpm * speed).toFixed(settings.bpmTo) : "–"}</b>
            <small>BPM</small>
          </div>
        </div>
        <Whole deck={deck} side={side} cue={now?.cue ?? 0} from={now?.from ?? null} to={now?.to ?? null} head={head} onGo={auto ? auto.go : settings.wholeGoes === "stopped" && now?.playing ? null : (at) => void engine.booth({ do: "seek", side, at })} />
        <div className="djPads">
          <div className="djHot" role="group" aria-label="Hot cues">
            {(deck?.cues ?? NO_CUES).slice(0, settings.hotCount).map((at, slot) => {
              const held = whileHeld((down) => void engine.booth({ do: "hot", side, slot, down }));
              const clear = () => {
                if (at === null || off) return;
                const act = () => void engine.booth({ do: "clearHot", side, slot });
                if (settings.hotAsk) ask({ title: `Clear hot cue ${slot + 1}?`, text: `It’s at ${clock(at)} in ${deck!.title}, and it’ll be gone from the song.`, yes: "Clear it", act });
                else act();
              };
              const shifts = settings.hotClear === "shift";
              return (
                <button
                  key={slot}
                  className={at === null ? "box" : "box set"}
                  style={{ "--hot": hotColour(slot, side, settings.hotColours) } as CSSProperties}
                  disabled={off}
                  aria-label={at === null ? `Set hot cue ${slot + 1}` : `Hot cue ${slot + 1}, at ${clock(at)}`}
                  title={at === null ? "Press this to mark the place the song has got to" : `Go to ${clock(at)}. ${settings.hotStopped === "hold" ? "While the song is stopped, hold it to play from there. " : ""}${shifts ? "Hold Shift and click" : "Right-click"} to clear it`}
                  {...held}
                  onPointerDown={(e) => (shifts && e.shiftKey && at !== null ? e.button === 0 && clear() : held.onPointerDown(e))}
                  onKeyDown={(e) => (e.key === "Delete" ? clear() : held.onKeyDown(e))}
                  onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), shifts || clear())}
                >
                  {slot + 1}
                </button>
              );
            })}
          </div>
          <div className="djLoop" role="group" aria-label="Loop" ref={turnLoop}>
            <button className="box" disabled={off || beatless || loopSize(loop, -1, reach) >= loop} aria-label="Halve the loop" title="Halve the loop" onClick={() => setLoop(loopSize(loop, -1, reach))}>
              <Icon name="minus" />
            </button>
            <button className="box djRound" disabled={off || beatless} aria-label={`Loop ${loopText(loop)} beats`} aria-pressed={looping} title={!off && beatless ? "Its beats haven’t been found yet" : looping ? "Leave the loop, and carry on with the song" : `Go round ${loopText(loop)} ${loop > 1 ? "beats" : "beat"} from here`} onClick={() => void engine.booth({ do: "loop", side, beats: looping ? null : loop })}>
              <span>Loop</span> {loopText(loop)}
            </button>
            <button className="box" disabled={off || beatless || loopSize(loop, 1, reach) <= loop} aria-label="Double the loop" title="Double the loop" onClick={() => setLoop(loopSize(loop, 1, reach))}>
              <Icon name="plus" />
            </button>
            <button className="box djEnd" disabled={off} aria-pressed={!looping && now?.from != null} title="Start a loop of any length here" onClick={() => void engine.booth({ do: "loopIn", side })}>
              In
            </button>
            <button className="box djEnd" disabled={off || now?.from == null} title="End the loop here, and go round it" onClick={() => void engine.booth({ do: "loopOut", side })}>
              Out
            </button>
          </div>
        </div>
        <div className="djKeys">
          <button className="box" disabled={off || beatless} aria-pressed={!!now?.synced} title={!off && beatless ? "Its beats haven’t been found yet" : "Keep this deck’s beats in step with the other deck"} onClick={() => void engine.booth({ do: "sync", side: now?.synced ? null : side })}>
            Sync
          </button>
          <button className="box djLock" disabled={!!auto} aria-pressed={now?.locked ?? true} title="Keep the notes the same when the tempo changes" onClick={() => void engine.booth({ do: "lock", side, on: !(now?.locked ?? true) })}>
            Key lock
          </button>
          <button className="box" disabled={off} aria-label="Slow it down a little while held" title="Hold this to let it fall back a little" {...nudge(-settings.nudgeBy / 100)}>
            <Icon name="minus" />
          </button>
          <button className="box" disabled={off} aria-label="Speed it up a little while held" title="Hold this to push it on a little" {...nudge(settings.nudgeBy / 100)}>
            <Icon name="plus" />
          </button>
          <button className="box djCue" disabled={off} title={`Press this while the song is stopped to mark that place. ${settings.cueHolds === "hold" ? "Then hold it to play from there, and let go to go back. " : ""}While the song is playing, it goes back to the mark and stops`} {...whileHeld((down) => void engine.booth({ do: "cue", side, down }))}>
            Cue
          </button>
          <button className="box djPlay" disabled={auto ? !auto.play : off} aria-label={auto?.name ?? (now?.playing ? "Pause" : "Play")} title={auto?.name} aria-pressed={!!now?.playing} onClick={auto ? () => auto.play?.() : () => void engine.booth({ do: "play", side })}>
            <Icon name={now?.playing ? "pause" : "play"} />
            <span>{now?.playing ? "Pause" : "Play"}</span>
            {inHand && <SpaceKey plays="deck" />}
          </button>
        </div>
        <Platter side={side} deck={deck} still={!!auto || !settings.handTurns} turnBy={turnOf(settings.turns)} parts={parts} disc={disc} line={line} onHold={onHold} onMove={onMove} />
        <div className="djTempo">
          <b title="How much faster or slower it is than usual">{percent(speed)}</b>
          <input
            type="range"
            className="djFader"
            aria-label={`Tempo of deck ${side + 1}`}
            aria-valuetext={percent(speed)}
            title={`Tempo. Up is ${settings.upIs}. Double-click to put it back to normal`}
            min={-range}
            max={range}
            step={0.05}
            data-notch={settings.wheelStep}
            disabled={off}
            value={change * way}
            onChange={(e) => setSpeed(caught(Number(e.target.value) * way, change, range, settings.catchZero))}
            onDoubleClick={() => setSpeed(0)}
          />
          <select aria-label="How far the tempo slider goes" title="How far the slider goes" value={range} disabled={!!auto} onChange={(e) => onRange(Number(e.target.value))}>
            {RANGES.map((r) => (
              <option key={r} value={r}>{`±${r}%`}</option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}

/** The whole song, small. Pressing it goes there. */
function Whole({ deck, side, cue, from, to, head, onGo }: { /** Goes to a time, if it can. */ onGo: ((at: number) => void) | null; deck: InHand | null; side: Side; cue: number; from: number | null; to: number | null; head: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const outline = deck?.outline;
  const loudest = useMemo(() => Math.max(1, ...(outline ?? [])), [outline]);
  const look = useDrawings();
  const { marksShown, pointsShown, hotColours } = useSettings();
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
  const go = (at: number) => deck && onGo?.(Math.max(0, Math.min(deck.seconds - 0.1, at)));
  const reached = () => (parseFloat(head.current?.style.left ?? "") / 100 || 0) * (deck?.seconds ?? 0);
  const points = useContext(PointsContext);
  const { mixIn, mixOut } = (deck && points?.of(deck.id)) || NO_POINTS;
  return (
    <div
      className="djWhole"
      role="button"
      tabIndex={deck && onGo ? 0 : -1}
      aria-label="Go to another part of the song"
      aria-disabled={!onGo || undefined}
      title={deck ? `${onGo ? "Click to go to another part of the song. " : ""}Right-click to mark where Auto mix brings it in or takes it out` : undefined}
      onPointerDown={(e) => {
        const { left, width } = e.currentTarget.getBoundingClientRect();
        if (deck && e.button === 0) go(((e.clientX - left) / width) * deck.seconds);
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
        if (step && deck) go(reached() + step);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const { left, width } = e.currentTarget.getBoundingClientRect();
        // From the keyboard, it's for the place the song has got to.
        if (deck) points?.onMenu(e, deck.id, e.button === 2 ? Math.max(0, Math.min(1, (e.clientX - left) / width)) * deck.seconds : reached());
      }}
    >
      <canvas ref={canvas} width={600} height={40} />
      {deck && (
        <>
          {marksShown && from !== null && to !== null && <i className="djSpan" style={{ left: `${(from / deck.seconds) * 100}%`, width: `${((to - from) / deck.seconds) * 100}%` }} />}
          <i className="djMark" style={{ left: `${(cue / deck.seconds) * 100}%` }} />
          {marksShown && deck.cues.map((at, i) => at !== null && <i key={i} className="djMark hot" style={{ left: `${(at / deck.seconds) * 100}%`, background: hotColour(i, side, hotColours) }} />)}
          {pointsShown && mixIn !== null && <i className="djPoint in" style={{ left: `${(mixIn / deck.seconds) * 100}%` }} />}
          {pointsShown && mixOut !== null && <i className="djPoint out" style={{ left: `${(mixOut / deck.seconds) * 100}%` }} />}
          <i className="djHead" ref={head} />
        </>
      )}
    </div>
  );
}

/** The record, which can be turned by hand. */
function Platter({ side, deck, still, turnBy, parts, disc, line, onHold, onMove }: { side: Side; deck: InHand | null; /** It can't be turned by hand. */ still: boolean; /** Seconds of the song for each degree. */ turnBy: number; parts: ReturnType<typeof useParts>; disc: RefObject<HTMLDivElement | null>; line: RefObject<HTMLElement | null>; onHold: (on: boolean) => void; onMove: (by: number) => void }) {
  const angle = useRef(0);
  const pointing = (e: PointerEvent<HTMLElement>) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    return (Math.atan2(e.clientY - top - height / 2, e.clientX - left - width / 2) * 180) / Math.PI;
  };
  return (
    <div className="djPlatter">
      <div
        ref={disc}
        className={deck && !still ? "djDisc held" : "djDisc"}
        title={deck && !still ? "Turn the record to move the song. Hold Shift or Ctrl to move it slowly" : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0 || !deck || still) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          angle.current = pointing(e);
          onHold(true);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const to = pointing(e);
          onMove(turned(angle.current, to) * turnBy * paceOf(e));
          angle.current = to;
        }}
        onLostPointerCapture={() => onHold(false)}
      >
        {deck ? <Record key={deck.number} parts={parts} song={deck} /> : <div className="djMat">{side + 1}</div>}
        {deck && <i className="djLine" ref={line} />}
      </div>
    </div>
  );
}

const TONES = [["High", 2], ["Mid", 1], ["Low", 0]] as const;

export function MixerDesk({ mixer, onChange, meters, holds, auto = false }: { /** The lines that stay at the loudest for a moment. */ holds?: RefObject<HTMLElement | null>[]; /** It's working itself. */ auto?: boolean; mixer: Mixer; onChange: Dj["change"]; meters: RefObject<HTMLElement | null>[] }) {
  const { boost, cuts, crossOn, crossFlip, holdPeaks } = useSettings();
  const ends = crossFlip && !auto ? [1, 0] : [0, 1];
  const crossOff = auto || !crossOn;
  const fx = useContext(FxContext);
  return (
    <section className="djMixer" aria-label="Mixer" title={auto ? BY_ITSELF : undefined}>
      {SIDES.map((side) => {
        const strip = mixer.strips[side];
        const set = (change: Partial<typeof strip>) => onChange((old) => withStrip(old, side, change));
        const swap = <T,>(all: [T, T, T], band: number, to: T) => all.map((one, i) => (i === band ? to : one)) as [T, T, T];
        return (
          <div key={side} className={`djStrip ${side ? "next" : "now"}`}>
            <div className="djKnobs">
              <span className="djGain">Gain</span>
              <Knob name={`Gain of deck ${side + 1}`} value={strip.gain} text={gainText(strip.gain)} off={auto} onChange={(gain) => set({ gain })} />
              {TONES.map(([name, band]) => (
                <div key={name} className="djTone">
                  <button className="djKill" disabled={auto} aria-pressed={strip.kill[band]} title={strip.kill[band] ? `Bring the ${name.toLowerCase()} sounds back` : `Cut the ${name.toLowerCase()} sounds out`} onClick={() => set({ kill: swap(strip.kill, band, !strip.kill[band]) })}>
                    {name}
                  </button>
                  <Knob name={`${name} of deck ${side + 1}`} value={strip.eq[band]} text={strip.kill[band] ? "Cut out" : toneText(strip.eq[band], boost, cuts)} dim={strip.kill[band]} off={auto} onChange={(to) => set({ eq: swap(strip.eq, band, to) })} />
                </div>
              ))}
            </div>
            <div className="djLevels">
              <input className="djFader" type="range" disabled={auto} aria-label={`Volume of deck ${side + 1}`} title={`Volume of deck ${side + 1}. Double-click for all the way up`} value={Math.round(strip.fader * 100)} onChange={(e) => set({ fader: Number(e.target.value) / 100 })} onDoubleClick={() => set({ fader: 1 })} />
              <div className="djMeter">
                <i ref={meters[side]} />
                {holds && holdPeaks && <u ref={holds[side]} />}
              </div>
            </div>
          </div>
        );
      })}
      <button className={fx.working > 0 ? "box djFx working" : "box djFx"} aria-label="Effects" {...tip("Effects", fx.open ? "Bring their window to the front" : `Your own plugins, in a window of their own. ${fx.working > 0 ? `${plural(fx.working, "plugin")} on now` : "None are on now"}`, "effects")} onClick={fx.onOpen}>
        <Icon name="effects" />
        Effects
      </button>
      <div className="djCross">
        <strong className={ends[0] ? "next" : "now"}>{ends[0] + 1}</strong>
        <input
          type="range"
          disabled={crossOff}
          className={ends[0] ? "flipped" : undefined}
          aria-label="Crossfader"
          title={crossOn ? "From one deck to the other. Double-click for the middle" : "The crossfader is off, in Options"}
          value={Math.round(mixer.cross * 100)}
          onChange={(e) => {
            const cross = Number(e.target.value) / 100;
            onChange((old) => ({ ...old, cross }));
          }}
          onDoubleClick={() => onChange((old) => ({ ...old, cross: 0.5 }))}
        />
        <strong className={ends[1] ? "next" : "now"}>{ends[1] + 1}</strong>
        <button className="box" disabled={crossOff} aria-pressed={mixer.sharp} title="Smooth fades across gradually. Sharp cuts straight in, for scratching and quick changes" onClick={() => onChange((old) => ({ ...old, sharp: !old.sharp }))}>
          {mixer.sharp ? "Sharp" : "Smooth"}
        </button>
      </div>
    </section>
  );
}

type KnobProps = { name: string; value: number; text: string; dim?: boolean; /** It can only be looked at. */ off?: boolean; onChange: (value: number) => void };

/** Turned by dragging up and down. A double-click puts it back in the middle. */
function Knob({ name, value, text, dim, off, onChange }: KnobProps) {
  const last = useRef<{ x: number; y: number; value: number } | null>(null);
  const settings = useSettings();
  const set = (to: number) => off || onChange(Math.min(1, Math.max(-1, to)));
  const box = useTurn<HTMLDivElement>(off ? null : (way, slow) => set(turnedTo({ value, min: -1, max: 1, step: 0.01 }, way, slow, slow ? 0.01 : 0.05 * settings.wheelSize)));
  const end = value * 135;
  const point = (degrees: number, r: number) => `${(r * Math.sin((degrees * Math.PI) / 180)).toFixed(2)} ${(-r * Math.cos((degrees * Math.PI) / 180)).toFixed(2)}`;
  return (
    <div
      ref={box}
      className={dim ? "djKnob dim" : "djKnob"}
      role="slider"
      tabIndex={off ? -1 : 0}
      aria-disabled={off || undefined}
      aria-label={name}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={text}
      title={off ? `${name}: ${text}. ${BY_ITSELF}` : `${name}: ${text}. ${howToDrag(settings)}${settings.wheelTurns ? ", or use the mouse wheel" : ""}${settings.doubleBack ? ". Double-click for the middle" : ""}`}
      style={{ "--turn": `${end}deg` } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0 || off) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = { x: e.clientX, y: e.clientY, value };
      }}
      onPointerMove={(e) => {
        const from = last.current;
        if (!from) return;
        from.value = Math.min(1, Math.max(-1, from.value + dragged({ x: e.clientX, y: e.clientY }, from, e.currentTarget.getBoundingClientRect(), settings, 0.875) * 2 * paceOf(e)));
        [from.x, from.y] = [e.clientX, e.clientY];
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
