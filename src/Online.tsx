// Music from outside the player: sites that open in a window of their own, and whatever
// else Windows is playing.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { engine, type Outside, type Site } from "./engine";
import { drawings } from "./themed";
import { useArea } from "./Area";
import { Icon } from "./icons";
import { SITES, siteFrom } from "./sites";
import { useSettings } from "./using";

type Props = {
  outside: Outside;
  mine: Site[];
  onMine: (sites: Site[]) => void;
  onOpen: (site: Site, browser: boolean) => void;
  onListen: (on: boolean) => void;
  onForget: () => void;
};

export function Online({ outside, mine, onMine, onOpen, onListen, onForget }: Props) {
  /** Clicking one opens it in the web browser. */
  const away = useSettings().sitesIn === "browser";
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);
  const add = (e: FormEvent) => {
    e.preventDefault();
    const site = siteFrom(typed);
    setWrong(!site);
    if (!site) return;
    if (![...SITES, ...mine].some((s) => s.address === site.address)) onMine([...mine, site]);
    setTyped("");
  };
  const tile = (site: Site, own: boolean) => (
    <div className="site" key={site.address}>
      <button className="box" title={site.address} onClick={() => onOpen(site, away)}>
        <span className="name">{site.name}</span>
      </button>
      <button aria-label={`Open ${site.name} in ${away ? "the Groovebox" : "your web browser"}`} title={`Open in ${away ? "the Groovebox" : "your web browser"} instead`} onClick={() => onOpen(site, !away)}>
        <Icon name="popOut" />
      </button>
      {own && (
        <button aria-label={`Remove ${site.name}`} title="Remove" onClick={() => onMine(mine.filter((s) => s !== site))}>
          <Icon name="close" />
        </button>
      )}
    </div>
  );
  return (
    <section {...useArea("online", "songs online")}>
      <div className="heading">
        <h2 className="showing">Online</h2>
      </div>
      <div className="scroll">
        <div className="windows">
          <div>
            <b>Listen to Windows</b>
            <p className="muted">The visuals move to whatever this PC is playing: a radio station, YouTube, or any other app.</p>
          </div>
          <button className="switch" role="switch" aria-checked={outside.on} aria-label="Listen to Windows" onClick={() => onListen(!outside.on)} />
        </div>
        <h3>Music sites</h3>
        <p className="muted">
          {away ? "Each opens in your web browser. Use the arrow to open one in a window of the Groovebox’s own instead." : "Each opens in its own window, where you sign in to your own account. If a site won’t let you sign in there, use the arrow to open it in your web browser."}
        </p>
        <div className="sites">
          {SITES.map((s) => tile(s, false))}
          {mine.map((s) => tile(s, true))}
        </div>
        <form onSubmit={add}>
          <input
            className="naming"
            aria-label="Address of another site"
            placeholder="Add another site, such as www.example.com"
            value={typed}
            onChange={(e) => (setTyped(e.target.value), setWrong(false))}
          />
          <button className="box" disabled={!typed.trim()}>
            Add site
          </button>
        </form>
        {wrong && <p className="wrong">That doesn’t look like a web address.</p>}
        <button className="forget muted" onClick={onForget}>
          Sign out of all sites…
        </button>
      </div>
    </section>
  );
}

/** Takes the place of the decks while the player is listening to something else. */
export function Listening({ outside, onStop }: { outside: Outside; onStop: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let [timer, last, asking] = [0, 0, false];
    const frame = (time: number) => {
      timer = requestAnimationFrame(frame);
      if (asking || time - last < 30) return;
      [last, asking] = [time, true];
      engine
        .heard()
        .then((sound) => canvas.current && draw(canvas.current, new Uint8Array(sound)), () => {})
        .finally(() => (asking = false));
    };
    timer = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(timer);
  }, []);
  const { title, artist, playing } = outside;
  return (
    <section {...useArea("decks", "decks")} aria-label="Listening to Windows">
      <div className="headers">
        <div className="deck">
          <div className="meta now">
            <Icon name="live" />
            <strong>Listening to Windows</strong>
          </div>
          <div className="track">
            <b title={title}>{title || (playing ? "Something is playing" : "Play something, and it’ll show here")}</b>
            <span>{artist}</span>
          </div>
        </div>
        <button className="box" onClick={onStop}>
          Stop listening
        </button>
      </div>
      <canvas ref={canvas} className="wave" aria-hidden="true" />
    </section>
  );
}

/** Draws this moment's sound as a line. */
function draw(canvas: HTMLCanvasElement, sound: Uint8Array) {
  const scale = window.devicePixelRatio || 1;
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  const c = canvas.getContext("2d")!;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, width, height);
  c.strokeStyle = drawings().wave;
  c.lineWidth = 1.6;
  c.beginPath();
  for (let i = 0; i < 1024; i++) {
    const level = (sound[i] + sound[i + 1024]) / 256 - 1;
    c.lineTo((i / 1023) * width, height / 2 - level * (height / 2 - 3));
  }
  c.stroke();
}
