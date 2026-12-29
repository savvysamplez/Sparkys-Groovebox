import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clock, engine, type Mix, type Now, type OnDeck } from "./engine";
import { moved, NOTICE, type Fade, type Part } from "./fade";
import { useArea } from "./Area";
import { Icon } from "./icons";
import { useZoom, ZoomBar, ZoomButtons } from "./Zoom";
import { follow, type Span } from "./span";
import { useDrawings } from "./themed";

function howItMixes(mix: Mix, waiting: boolean, byHand: boolean) {
  const length = Math.round(mix.mixEnd - mix.mixStart);
  if (byHand && mix.kind === "shortFade") return `A ${length} second fade`;
  if (byHand && mix.kind === "beatMatch") return `Beat matched for ${length} seconds`;
  if (mix.kind === "echoOut") return "Tempos are too far apart, so it echoes out";
  if (mix.kind !== "beatMatch") return waiting ? "A short fade, unless the beats are found in time" : "A short fade, as there’s no beat to match";
  const change = Math.abs(mix.change ?? 0);
  if (change < 0.05) return "Beat matched, same speed";
  return `Beat matched, ${change.toFixed(1)}% ${(mix.change ?? 0) > 0 ? "faster" : "slower"}`;
}

/** Loudness, `rate` times a second. */
type Outline = { levels: ArrayLike<number>; rate: number };
/** The fewest seconds that can be shown, which is as close as the outline is good for. */
const CLOSEST = 4;

/** Draws one song's loudness as bars, from `from` to `to` seconds on the timeline. */
function drawSong(
  c: CanvasRenderingContext2D,
  size: { width: number; height: number; view: Span },
  song: { outline: Outline; from: number; to: number; offset: number; colour: string; fade: (t: number) => number },
) {
  const { width, height, view } = size;
  const { levels, rate } = song.outline;
  const long = view.to - view.from;
  const middle = height / 2;
  c.fillStyle = song.colour;
  const step = 2.5;
  const x0 = (t: number) => ((t - view.from) / long) * width;
  for (let x = Math.max(0, Math.ceil(x0(song.from) / step) * step); x < Math.min(width, x0(song.to)); x += step) {
    const at = (time: number) => Math.max(0, Math.floor((time - song.offset) * rate));
    const time = view.from + (x / width) * long;
    const [first, last] = [at(time), at(time + (step / width) * long)];
    let level = 0;
    for (let i = first; i <= last; i++) level = Math.max(level, levels[i] ?? 0);
    const bar = Math.max(1, Math.pow(level / 255, 0.8) * (middle - 4) * song.fade(time));
    c.fillRect(x, middle - bar, 1.8, bar * 2);
  }
}

/** `waiting` means the beats of one of these songs are still to be found. */
export function Decks({ now, position, waiting }: { now: Now; position: number; waiting: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { current, next, mix: planned } = now;
  const total = planned?.total ?? current?.seconds ?? 0;

  // While the fade is dragged it's drawn where it would go, and then until the engine has moved it.
  const [draft, setDraft] = useState<(Fade & { held: boolean }) | null>(null);
  const mix = planned && draft ? { ...planned, mixStart: draft.start, mixEnd: draft.end } : planned;
  const slid = planned && mix ? mix.mixStart - planned.mixStart : 0;
  useEffect(() => setDraft((d) => (d?.held ? d : null)), [now.number]);
  useEffect(() => setDraft(null), [current?.id, next?.id]);
  useEffect(() => {
    if (!draft || draft.held) return;
    const timer = setTimeout(() => setDraft(null), 4000);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(canvas.current!);
    return () => watcher.disconnect();
  }, []);

  const waves = useRef<HTMLDivElement>(null);
  const zooming = useZoom(waves, total, CLOSEST, !!draft?.held);
  const { view, zoomed, change } = zooming;
  const long = Math.max(view.to - view.from, 0.001);
  const place = (t: number) => ((t - view.from) / long) * size.width;
  const before = useRef(position);
  useEffect(() => {
    const was = before.current;
    before.current = position;
    if (was !== position) change((view, total) => follow(view, total, was, Math.min(position, total)));
  }, [position, change]);

  // Zoomed in, the songs are drawn from a finer outline, once it has come.
  const [fine, setFine] = useState<Map<number, Uint8Array>>(new Map());
  const ids = [current, next].flatMap((song) => (song && !song.loading ? [song.id] : [])).join();
  useEffect(() => {
    if (!zoomed || !ids) return;
    let over = false;
    const wanted = ids.split(",").map(Number);
    void Promise.all(wanted.map(async (id) => [id, fine.get(id) ?? new Uint8Array(await engine.fineOutline(id))] as const)).then(
      (all) => over || (all.some(([id, levels]) => fine.get(id) !== levels) && setFine(new Map(all.filter(([, levels]) => levels.length > 0)))),
      () => {},
    );
    return () => void (over = true);
  }, [zoomed, ids]);
  const outlineOf = (song: OnDeck): Outline => {
    const levels = zoomed && fine.get(song.id);
    return levels ? { levels, rate: 100 } : { levels: song.outline, rate: 10 };
  };

  // The picture is drawn once for each plan, bright and dim, so moving along it is cheap.
  const pictures = useRef<HTMLCanvasElement[]>([]);
  const look = useDrawings();
  const { width, height } = size;
  const scale = window.devicePixelRatio || 1;
  useEffect(() => {
    pictures.current = [look.played, look.ahead].map((colour) => {
      const picture = document.createElement("canvas");
      picture.width = width * scale;
      picture.height = height * scale;
      const c = picture.getContext("2d");
      if (!c || !current || total === 0 || width === 0) return picture;
      c.scale(scale, scale);
      const box = { width, height, view };
      const [start, end] = mix ? [mix.mixStart, Math.max(mix.mixEnd, mix.mixStart + 0.1)] : [total, total + 1];
      const across = (t: number) => Math.min(1, Math.max(0, (t - start) / (end - start)));
      if (mix) {
        const [left, right] = [place(start), place(end)];
        const wash = c.createLinearGradient(left, 0, right, 0);
        wash.addColorStop(0, `${look.wave}24`);
        wash.addColorStop(1, `${look.next}24`);
        c.fillStyle = wash;
        c.fillRect(left, 4, right - left, height - 8);
      }
      c.fillStyle = look.rim;
      c.fillRect(0, height / 2 - 0.5, width, 1);
      drawSong(c, box, {
        outline: outlineOf(current), from: 0, to: Math.min(end, current.seconds), offset: 0, colour,
        fade: (t) => Math.cos((across(t) * Math.PI) / 2),
      });
      if (mix && next) {
        // Past the mix the next song is back at its own speed, so it's lined up from there.
        const offset = total - next.seconds + slid;
        drawSong(c, box, { outline: outlineOf(next), from: start, to: total, offset, colour: look.next, fade: (t) => Math.sin((across(t) * Math.PI) / 2) });
        const [left, right] = [place(start), place(end)];
        c.strokeStyle = look.pale;
        c.setLineDash([3, 4]);
        c.beginPath();
        for (const x of [left, right]) c.moveTo(x, 4), c.lineTo(x, height - 4);
        c.stroke();
        c.setLineDash([]);
        c.lineWidth = 2;
        for (const [stroke, from, to] of [[look.mixOut, 8, height - 8], [look.mixIn, height - 8, 8]] as const) {
          const half = (left + right) / 2;
          c.strokeStyle = stroke;
          c.beginPath();
          c.moveTo(left, from);
          c.bezierCurveTo(half, from, half, to, right, to);
          c.stroke();
        }
      }
      return picture;
    });
  }, [current, next, planned, draft, total, width, height, scale, view.from, view.to, fine, look]);

  const x = total > 0 ? place(Math.min(total, position)) : 0;
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    const [bright, dim] = pictures.current;
    if (!bright?.width || !current) return;
    const split = Math.round(Math.max(0, Math.min(width, x)) * scale);
    if (split > 0) c.drawImage(bright, 0, 0, split, bright.height, 0, 0, split, bright.height);
    if (split < dim.width) c.drawImage(dim, split, 0, dim.width - split, dim.height, split, 0, dim.width - split, dim.height);
    if (x < -1 || x > width + 1) return; // the music is somewhere that isn't showing
    c.scale(scale, scale);
    c.fillStyle = look.needle;
    c.fillRect(x - 1, 20, 2, height - 22);
    const label = `${clock(position)} / ${clock(current.seconds)}`;
    c.font = '650 13px "Segoe UI", system-ui, sans-serif';
    const wide = c.measureText(label).width + 18;
    const left = Math.min(width - wide, Math.max(0, x - wide / 2));
    c.fillStyle = look.ink;
    c.beginPath();
    c.roundRect(left, 0, wide, 21, 4);
    c.fill();
    c.fillStyle = look.ground;
    c.fillText(label, left + 9, 15);
  });

  /** The buttons zoom in on the music, if it's in view. */
  const shown = position >= view.from && position <= view.to ? position : undefined;
  const seek = (seconds: number) => current && engine.press({ do: "seek", number: now.number, seconds });
  const click = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 0) seek(view.from + ((e.clientX - e.currentTarget.getBoundingClientRect().left) / width) * long);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
    if (step) seek(position + step);
    if (e.key === "+" || e.key === "=") zooming.zoom(2, shown);
    if (e.key === "-") zooming.zoom(0.5, shown);
  };

  let heading = "";
  let detail = "";
  if (current) {
    if (now.busy) heading = "Changing song…";
    else if (draft?.held) heading = `${Math.round(draft.end - draft.start)} seconds, from ${clock(draft.start)}`;
    else if (mix && position >= mix.mixStart) heading = "Mixing now";
    else if (mix) heading = `Mix starts in ${clock(Math.ceil(mix.mixStart - position))}`;
    else if (next) heading = "Getting the next song ready…";
    else if (now.playing) heading = "Nothing after this";
    if (mix && !now.busy) detail = draft?.held ? "Let go to put it here" : howItMixes(mix, waiting, now.byHand);
  }

  return (
    <section {...useArea("decks", "decks")} aria-label="Live mix">
      <div className="headers">
        <Deck song={current} side="now" title={now.playing || !current ? "Now playing" : "Paused"} icon="live" />
        <div className="mix">
          {heading}
          <p>
            {detail}
            {now.byHand && mix && !now.busy && !draft?.held && (
              <button className="reset" title="Let the Groovebox choose where to mix these two" onClick={() => engine.press({ do: "autoFade" })}>
                Reset
              </button>
            )}
          </p>
        </div>
        <Deck song={next} side="next" title="Coming next" icon="next" />
      </div>
      <div className="waveRow">
        <div className={zoomed ? "waveBox zoomed" : "waveBox"} ref={waves}>
        <canvas
          ref={canvas}
          className="wave"
          width={width * scale}
          height={height * scale}
          role="slider"
          tabIndex={0}
          aria-label="Position in the song"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(position)}
          aria-valuetext={clock(position)}
          onPointerDown={click}
          onKeyDown={keys}
        />
        {current && next && planned && mix && !now.busy && (draft || position < planned.mixStart - NOTICE) && (draft?.held || (mix.mixEnd > view.from && mix.mixStart < view.to)) && (
          <FadeHandles
            fade={{ start: mix.mixStart, end: mix.mixEnd }}
            bar={planned.bpmA ? 240 / planned.bpmA : 1}
            position={position}
            seconds={current.seconds}
            scale={width / long}
            from={view.from}
            onDraft={(fade) => setDraft(fade && { ...fade, held: true })}
            onMove={(fade, part) => {
              setDraft({ ...fade, held: false });
              engine.press({ do: "fade", current: current.id, next: next.id, start: fade.start, length: part === "all" ? null : fade.end - fade.start });
            }}
            onSeek={seek}
          />
        )}
        <ZoomBar zooming={zooming} total={total} />
      </div>
      <ZoomButtons zooming={zooming} at={shown} off={!current} />
      </div>
      {!current && <p className="ready">Double-click a song, or press play</p>}
    </section>
  );
}

type HandleProps = {
  fade: Fade;
  /** How far an arrow key moves it, in seconds. */
  bar: number;
  position: number;
  seconds: number;
  /** Pixels for each second. */
  scale: number;
  /** The time at the left edge. */
  from: number;
  /** It's being dragged, or with `null`, it was let go without moving. */
  onDraft: (fade: Fade | null) => void;
  onMove: (fade: Fade, part: Part) => void;
  onSeek: (seconds: number) => void;
};

const HANDLES: { part: Part; name: string; hint: string }[] = [
  { part: "all", name: "Move the fade", hint: "Drag to move the fade" },
  { part: "start", name: "Start of the fade", hint: "Drag to stretch the fade" },
  { part: "end", name: "End of the fade", hint: "Drag to stretch the fade" },
];

/** The middle of the fade slides it, and each end stretches it. */
function FadeHandles({ fade, bar, position, seconds, scale, from, onDraft, onMove, onSeek }: HandleProps) {
  const drag = useRef<{ part: Part; x: number; from: Fade; to: Fade | null } | null>(null);
  const cancel = () => {
    if (drag.current?.to) onDraft(null);
    drag.current = null;
  };
  // If the fade goes while it's held, such as when another song is next, that's the end of it.
  const leave = useRef(cancel);
  leave.current = cancel;
  useEffect(() => () => leave.current(), []);

  const grab = (e: PointerEvent<HTMLButtonElement>, part: Part) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { part, x: e.clientX, from: fade, to: null };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || (!d.to && Math.abs(e.clientX - d.x) < 3)) return;
    d.to = moved(d.from, d.part, (e.clientX - d.x) / scale, position, seconds);
    onDraft(d.to);
  };
  const drop = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d?.to) onMove(d.to, d.part);
    // A plain click in the fade goes to that place, as it does everywhere else.
    else if (d?.part === "all") onSeek(fade.start + (e.clientX - e.currentTarget.getBoundingClientRect().left) / scale);
  };
  const keys = (e: KeyboardEvent, part: Part) => {
    const step = { ArrowLeft: -bar, ArrowRight: bar }[e.key];
    if (e.key === "Escape") cancel();
    if (!step) return;
    e.preventDefault();
    onMove(moved(fade, part, step, position, seconds), part);
  };

  return (
    <div className="fade" style={{ left: (fade.start - from) * scale, width: (fade.end - fade.start) * scale }}>
      {HANDLES.map(({ part, name, hint }) => (
        <button
          key={part}
          className={`on-${part}`}
          role="slider"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={Math.round(seconds)}
          aria-valuenow={Math.round(part === "end" ? fade.end : fade.start)}
          aria-valuetext={clock(part === "end" ? fade.end : fade.start)}
          title={hint}
          onPointerDown={(e) => grab(e, part)}
          onPointerMove={move}
          onPointerUp={drop}
          onPointerCancel={cancel}
          onKeyDown={(e) => keys(e, part)}
        />
      ))}
    </div>
  );
}

function Deck({ song, side, title, icon }: { song: OnDeck | null; side: "now" | "next"; title: string; icon: "live" | "next" }) {
  return (
    <div className={side === "next" ? "deck right" : "deck"}>
      {song && (
        <>
          <div className={`meta ${side}`}>
            <Icon name={icon} />
            <strong>{title}</strong>
            <span>{song.bpm ? `${Math.round(song.bpm)} BPM` : "– BPM"}</span>
          </div>
          <div className="track">
            <b title={song.title}>{song.title}</b>
            <span>{song.artist}</span>
          </div>
        </>
      )}
    </div>
  );
}
