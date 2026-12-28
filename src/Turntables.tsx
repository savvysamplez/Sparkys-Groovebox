// Two turntables that play the same songs as the strip above them. How they move is in turntable.ts.

import { memo, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Grow, useArea } from "./Area";
import { clock, engine, type Now, type OnDeck } from "./engine";
import { armAt, EMPTY, INNER, OUTER, PIVOT, progressAt, REST, seat, step, wishes, type Turntable, type Wish } from "./turntable";

/** The drawing covers this much around the record, in its own units. */
const BOX = { left: -112, top: -112, width: 280, height: 224 };
const NOTHING: Wish = { song: null, progress: null, down: false, spinning: false };

type Props = { /** Whether to show the arms. */ arm: boolean; now: Now; position: number; /** The position is from before the last change. */ stale: boolean };

export function Turntables({ arm, now, position, stale }: Props) {
  const { current, next, mix } = now;
  const [seats, setSeats] = useState(() => seat({ on: 0, current: null, next: null }, current?.id ?? null, next?.id ?? null));
  const seated = seat(seats, current?.id ?? null, next?.id ?? null);
  if (seated.on !== seats.on || seated.current !== seats.current || seated.next !== seats.next) setSeats(seated);
  const { on } = seated;

  const wanted = useRef<[Wish, Wish]>([NOTHING, NOTHING]);
  if (!stale || !current) {
    const [first, second] = wishes(now, position);
    wanted.current = on === 0 ? [first, second] : [second, first];
  }

  // The arm follows the mouse while it's held, and then the song once that has got there.
  const held = useRef<number | null>(null);
  const [holding, setHolding] = useState<number | null>(null);
  const hold = (progress: number | null) => ((held.current = progress), setHolding(progress));
  const last = Math.min(1, (mix && current ? mix.mixStart : (current?.seconds ?? 0)) / (current?.seconds || 1));
  useEffect(() => void hold(null), [current?.id]);

  const parts = [useParts(), useParts()];
  const wake = useRef(() => {});
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const tables: [Turntable, Turntable] = [EMPTY, EMPTY];
    let frame = 0;
    let before = 0;
    const move = (time: number) => {
      const seconds = before ? Math.min(0.1, (time - before) / 1000) : 1 / 60;
      before = time;
      let moved = false;
      for (const i of [0, 1] as const) {
        const wish = { ...wanted.current[i] };
        if (still.matches) wish.spinning = false;
        if (held.current !== null && i === onNow.current) (wish.progress = held.current), (wish.down = false);
        const now = step(tables[i], wish, seconds);
        if (now !== tables[i]) (moved = true), show(parts[i], (tables[i] = now));
      }
      // Once everything has come to rest there's nothing to draw until something changes.
      frame = moved ? requestAnimationFrame(move) : 0;
      if (!moved) before = 0;
    };
    wake.current = () => void (frame ||= requestAnimationFrame(move));
    for (const i of [0, 1] as const) show(parts[i], EMPTY);
    wake.current();
    return () => cancelAnimationFrame(frame);
  }, []);
  const onNow = useRef(on);
  onNow.current = on;
  useEffect(() => void wake.current());

  const mixing = !!mix && !!next && position >= mix.mixStart;
  const over = mixing && position >= mix.mixEnd;
  /** What it's doing, and how long it has to go. */
  const about = (song: OnDeck, playing: boolean) => {
    const left = (seconds: number) => `${clock(Math.max(0, seconds))} left`;
    if (playing) return over ? ["Finished", ""] : [now.playing ? "Playing" : "Paused", left(song.seconds - (holding !== null ? holding * song.seconds : position))];
    return mixing ? [over ? "Playing" : "Mixing in", left(mix.total - position)] : ["Next", clock(song.seconds)];
  };
  return (
    <section {...useArea("turntables", arm ? "turntables" : "turntables noArm")} aria-label="Turntables">
      <Grow area="turntables" />
      {([0, 1] as const).map((i) => {
        const playing = i === on;
        const song = playing ? current : next;
        const [doing, time] = song ? about(song, playing) : [];
        return (
          <div key={i} className={`turntable ${playing ? "now" : "next"}`} data-zone={playing ? "now" : "next"}>
            <Drawing
              parts={parts[i]}
              song={song}
              onHold={playing && song && !now.busy && !over ? (progress) => hold(progress === null ? null : Math.min(progress, last)) : undefined}
              onDrop={() => {
                if (!current || held.current === null) return;
                void engine.press({ do: "seek", number: now.number, seconds: Math.max(0, held.current * current.seconds - 0.05) });
                // It hears where the song has got to a moment later.
                setTimeout(() => hold(null), 350);
              }}
            />
            <div className="about">
              {song && (
                <>
                  <strong>{doing}</strong>
                  <b title={song.title}>{song.title}</b>
                  <span>{time}</span>
                </>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

type Parts = { record: RefObject<HTMLDivElement | null>; label: RefObject<HTMLDivElement | null>; dots: RefObject<SVGCircleElement | null>; arm: RefObject<SVGGElement | null>; shadow: RefObject<SVGGElement | null> };

export const useParts = (): Parts => ({ record: useRef(null), label: useRef(null), dots: useRef(null), arm: useRef(null), shadow: useRef(null) });

/** Puts a turntable's parts where they belong, without going through React each time. */
function show({ record, label, dots, arm, shadow }: Parts, t: Turntable) {
  if (!record.current || !label.current) return;
  record.current.style.opacity = String(1 - t.away);
  record.current.style.transform = `translateY(${-14 * t.away}%) scale(${1 + 0.05 * t.away})`;
  label.current.style.transform = `rotate(${t.turn}deg)`;
  dots.current?.setAttribute("transform", `rotate(${t.turn})`);
  arm.current?.setAttribute("transform", `translate(${PIVOT.x} ${PIVOT.y - 2.5 * t.lift}) rotate(${t.arm}) scale(${1 + 0.025 * t.lift})`);
  shadow.current?.setAttribute("transform", `translate(${PIVOT.x + 2 + 4 * t.lift} ${PIVOT.y + 3 + 8 * t.lift}) rotate(${t.arm})`);
}

/** The arm lies along the x axis from its pivot, with the needle at 140. */
const ARM = "M-20 0H104L128 0";

type DrawingProps = { parts: Parts; song: OnDeck | null; onHold?: (progress: number | null) => void; onDrop: () => void };

function Drawing({ parts, song, onHold, onDrop }: DrawingProps) {
  const box = useRef<HTMLDivElement>(null);
  const holding = useRef(0);
  /** The arm's direction with the mouse here. */
  const pointing = (e: PointerEvent) => {
    const { left, top, width } = box.current!.getBoundingClientRect();
    const scale = BOX.width / width;
    const [x, y] = [(e.clientX - left) * scale + BOX.left - PIVOT.x, (e.clientY - top) * scale + BOX.top - PIVOT.y];
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  const drag = (e: PointerEvent) => holding.current && onHold?.(progressAt(Math.max(armAt(0), Math.min(armAt(1), pointing(e)))));
  const drop = () => holding.current && ((holding.current = 0), onDrop());
  const cancel = () => holding.current && ((holding.current = 0), onHold?.(null));
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && cancel();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  // The record on screen stays the old one until the arm is off it, so its picture has to wait too.
  return (
    <div className="deckTop" ref={box}>
      <svg viewBox={`${BOX.left} ${BOX.top} ${BOX.width} ${BOX.height}`} aria-hidden="true">
        <circle r="107" fill="#090a0d" />
        <circle r="105" fill="#2b2f37" stroke="#4b515d" />
        <circle ref={parts.dots} r="103" fill="none" stroke="#8e97a6" strokeWidth="1.8" strokeDasharray="1.8 16.175" />
        <circle r="99" fill="#1b1e24" />
        <circle r="3" fill="#c9ced8" />
      </svg>
      <Record parts={parts} song={song} />
      <svg viewBox={`${BOX.left} ${BOX.top} ${BOX.width} ${BOX.height}`} aria-hidden="true">
        <g ref={parts.shadow} className="shadow" stroke="#000" strokeOpacity=".45" fill="none">
          <path d={ARM} strokeWidth="5" />
          <path d="M122 0h20" strokeWidth="11" />
        </g>
        <circle cx={PIVOT.x} cy={PIVOT.y} r="21" fill="#23272f" stroke="#4b515d" />
        <circle cx={PIVOT.x} cy={PIVOT.y} r="14" fill="#14171c" stroke="#646c7a" />
        <Clip />
        <g ref={parts.arm} className={onHold ? "arm free" : "arm"} onPointerDown={(e) => {
          if (e.button !== 0 || !onHold) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          holding.current = 1;
          drag(e);
        }} onPointerMove={drag} onPointerUp={drop} onPointerCancel={cancel}>
          {onHold && <title>Drag the arm to another part of the song</title>}
          <path d="M20 0H146" stroke="transparent" strokeWidth="26" />
          <path d={ARM} stroke="#aab1be" strokeWidth="5" strokeLinecap="round" fill="none" />
          <path d="M-18 -1H124" stroke="#f3f5f9" strokeWidth="1.3" fill="none" />
          <rect x="-31" y="-9" width="18" height="18" rx="3" fill="#5d6573" stroke="#8b94a3" />
          <circle r="7.5" fill="#3a404b" stroke="#aab1be" />
          <rect x="120" y="-5.5" width="23" height="11" rx="2" fill="#e8ebf1" />
          <rect x="136" y="-5.5" width="7" height="11" rx="2" className="needle" />
          <path d="M126 -5.5q2 -7 8 -8" stroke="#e8ebf1" strokeWidth="1.6" fill="none" />
        </g>
      </svg>
    </div>
  );
}

/** What the arm sits on when it's not playing. */
function Clip() {
  const [x, y] = [82, 0];
  return (
    <g className="clip" transform={`translate(${PIVOT.x} ${PIVOT.y}) rotate(${REST})`}>
      <rect x={x} y={y - 7} width="7" height="14" rx="2" fill="#3a404b" stroke="#646c7a" />
    </g>
  );
}

/** The record, with grooves drawn from the song: loud parts catch the light, quiet ones are darker. */
export const Record = memo(function Record({ parts, song }: { parts: Parts; song: OnDeck | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The old record is lifted off before the new one is drawn.
  const [shown, setShown] = useState(song);
  useEffect(() => {
    if (!song || !shown || song.id === shown.id) return setShown((old) => song ?? old);
    const look = setInterval(() => {
      if (Number(parts.record.current?.style.opacity) < 0.05) setShown(song);
    }, 16);
    return () => clearInterval(look);
  }, [song, shown, parts]);

  const outline = shown?.outline;
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    const size = c.canvas.width;
    const unit = size / 200;
    c.clearRect(0, 0, size, size);
    c.translate(size / 2, size / 2);
    c.fillStyle = "#0c0d10";
    c.beginPath();
    c.arc(0, 0, 99 * unit, 0, 7);
    c.fill();
    c.lineWidth = 1;
    const loudest = Math.max(1, ...(outline ?? []));
    for (let r = Math.floor(OUTER * unit); r > INNER * unit; r -= 2) {
      const from = (OUTER - r / unit) / (OUTER - INNER);
      const each = 2 / unit / (OUTER - INNER);
      const part = outline?.slice(Math.floor(from * outline.length), Math.ceil((from + each) * outline.length)) ?? [];
      const level = part.length ? part.reduce((a, b) => a + b, 0) / part.length / loudest : 0.3;
      c.strokeStyle = `rgb(205 214 230 / ${0.03 + 0.2 * level ** 1.6})`;
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.stroke();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }, [outline]);

  return (
    <div className="record" ref={parts.record}>
      <canvas ref={canvas} width={560} height={560} />
      <div className="shine" />
      <div className="label" ref={parts.label}>
        <span>{shown?.title}</span>
        <small>{shown?.artist || "\u00a0"}</small>
      </div>
      <div className="hole" />
    </div>
  );
});
