import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clock, engine, type Mix, type Now, type OnDeck } from "./engine";
import { Icon } from "./icons";

const PLAYED = "#7cbcff";
const AHEAD = "#508bca";
const NEXT = "#ffb066";

function howItMixes(mix: Mix, waiting: boolean) {
  if (mix.kind === "echoOut") return "Tempos are too far apart, so it echoes out";
  if (mix.kind !== "beatMatch") return waiting ? "A short fade, unless the beats are found in time" : "A short fade, as there’s no beat to match";
  const change = Math.abs(mix.change ?? 0);
  if (change < 0.05) return "Beat matched, same speed";
  return `Beat matched, ${change.toFixed(1)}% ${(mix.change ?? 0) > 0 ? "faster" : "slower"}`;
}

/** Draws one song's loudness as bars, from `from` to `to` seconds on the timeline. */
function drawSong(
  c: CanvasRenderingContext2D,
  size: { width: number; height: number; total: number },
  song: { outline: number[]; from: number; to: number; offset: number; colour: string; fade: (t: number) => number },
) {
  const { width, height, total } = size;
  const middle = height / 2;
  c.fillStyle = song.colour;
  const step = 2.5;
  for (let x = Math.ceil(((song.from / total) * width) / step) * step; x < (song.to / total) * width; x += step) {
    const at = (time: number) => Math.max(0, Math.floor((time - song.offset) * 10));
    const [first, last] = [at((x / width) * total), at(((x + step) / width) * total)];
    let level = 0;
    for (let i = first; i <= last; i++) level = Math.max(level, song.outline[i] ?? 0);
    const bar = Math.max(1, Math.pow(level / 255, 0.8) * (middle - 4) * song.fade((x / width) * total));
    c.fillRect(x, middle - bar, 1.8, bar * 2);
  }
}

/** `waiting` means the beats of one of these songs are still to be found. */
export function Decks({ now, position, waiting }: { now: Now; position: number; waiting: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { current, next, mix } = now;
  const total = mix?.total ?? current?.seconds ?? 0;

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    watcher.observe(canvas.current!);
    return () => watcher.disconnect();
  }, []);

  // The picture is drawn once for each plan, bright and dim, so moving along it is cheap.
  const pictures = useRef<HTMLCanvasElement[]>([]);
  const { width, height } = size;
  const scale = window.devicePixelRatio || 1;
  useEffect(() => {
    pictures.current = [PLAYED, AHEAD].map((colour) => {
      const picture = document.createElement("canvas");
      picture.width = width * scale;
      picture.height = height * scale;
      const c = picture.getContext("2d");
      if (!c || !current || total === 0 || width === 0) return picture;
      c.scale(scale, scale);
      const box = { width, height, total };
      const [start, end] = mix ? [mix.mixStart, Math.max(mix.mixEnd, mix.mixStart + 0.1)] : [total, total + 1];
      const across = (t: number) => Math.min(1, Math.max(0, (t - start) / (end - start)));
      if (mix) {
        const [left, right] = [(start / total) * width, (end / total) * width];
        const wash = c.createLinearGradient(left, 0, right, 0);
        wash.addColorStop(0, "#7cbcff24");
        wash.addColorStop(1, "#ffb06624");
        c.fillStyle = wash;
        c.fillRect(left, 4, right - left, height - 8);
      }
      c.fillStyle = "#525966";
      c.fillRect(0, height / 2 - 0.5, width, 1);
      drawSong(c, box, {
        outline: current.outline, from: 0, to: Math.min(end, current.seconds), offset: 0, colour,
        fade: (t) => Math.cos((across(t) * Math.PI) / 2),
      });
      if (mix && next) {
        // Past the mix the next song is back at its own speed, so it's lined up from there.
        const offset = total - next.seconds;
        drawSong(c, box, { outline: next.outline, from: start, to: total, offset, colour: NEXT, fade: (t) => Math.sin((across(t) * Math.PI) / 2) });
        const [left, right] = [(start / total) * width, (end / total) * width];
        c.strokeStyle = "#cdd3db";
        c.setLineDash([3, 4]);
        c.beginPath();
        for (const x of [left, right]) c.moveTo(x, 4), c.lineTo(x, height - 4);
        c.stroke();
        c.setLineDash([]);
        c.lineWidth = 2;
        for (const [stroke, from, to] of [["#96cbff", 8, height - 8], ["#ffc28a", height - 8, 8]] as const) {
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
  }, [current, next, mix, total, width, height, scale]);

  const x = total > 0 ? Math.min(1, position / total) * width : 0;
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    const [bright, dim] = pictures.current;
    if (!bright?.width || !current) return;
    const split = Math.round(x * scale);
    if (split > 0) c.drawImage(bright, 0, 0, split, bright.height, 0, 0, split, bright.height);
    if (split < dim.width) c.drawImage(dim, split, 0, dim.width - split, dim.height, split, 0, dim.width - split, dim.height);
    c.scale(scale, scale);
    c.fillStyle = "white";
    c.fillRect(x - 1, 20, 2, height - 22);
    const label = `${clock(position)} / ${clock(current.seconds)}`;
    c.font = '650 13px "Segoe UI", system-ui, sans-serif';
    const wide = c.measureText(label).width + 18;
    const left = Math.min(width - wide, Math.max(0, x - wide / 2));
    c.fillStyle = "#eef0f4";
    c.beginPath();
    c.roundRect(left, 0, wide, 21, 4);
    c.fill();
    c.fillStyle = "#111317";
    c.fillText(label, left + 9, 15);
  });

  const seek = (seconds: number) => current && engine.press({ do: "seek", number: now.number, seconds });
  const click = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 0) seek(((e.clientX - e.currentTarget.getBoundingClientRect().left) / width) * total);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
    if (step) seek(position + step);
  };

  let heading = "";
  let detail = "";
  if (current) {
    if (now.busy) heading = "Changing song…";
    else if (mix && position >= mix.mixStart) heading = "Mixing now";
    else if (mix) heading = `Mix starts in ${clock(Math.ceil(mix.mixStart - position))}`;
    else if (next) heading = "Getting the next song ready…";
    else if (now.playing) heading = "Nothing after this";
    if (mix && !now.busy) detail = howItMixes(mix, waiting);
  }

  return (
    <section className="decks" aria-label="Live mix">
      <div className="headers">
        <Deck song={current} side="now" title={now.playing || !current ? "Now playing" : "Paused"} icon="live" />
        <div className="mix">
          {heading}
          <p>{detail}</p>
        </div>
        <Deck song={next} side="next" title="Coming next" icon="next" />
      </div>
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
      {!current && <p className="ready">Double-click a song, or press play</p>}
    </section>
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
