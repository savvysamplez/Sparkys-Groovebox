import { type CSSProperties } from "react";
import { engine, type Now, type Sound } from "./engine";
import { Icon, Logo } from "./icons";

type Props = { now: Now; mixing: boolean; canPlay: boolean; sound: Sound; onSound: (sound: Sound) => void; onToggle: () => void; onVisuals: () => void };

export function Top({ now, mixing, canPlay, sound, onSound, onToggle, onVisuals }: Props) {
  const level = sound.muted ? 0 : Math.round(sound.volume * 100);
  return (
    <header className="top">
      <h1 className="brand">
        <Logo />
        Sparkys Groovebox
      </h1>
      <div className="transport">
        <button className="pause" aria-label={now.playing ? "Pause" : "Play"} disabled={!canPlay} onClick={onToggle}>
          <Icon name={now.playing ? "pause" : "play"} />
        </button>
        <button className="box" disabled={!now.next || mixing || now.busy} onClick={() => engine.press({ do: "mixNow" })}>
          <Icon name="mix" />
          Mix now
        </button>
        <button className="skip" disabled={!now.next && !now.current} onClick={() => engine.press({ do: "skip" })}>
          <Icon name="skip" />
          Skip
        </button>
      </div>
      <div className="volume">
        <button className="visualsButton" onClick={onVisuals}>
          <Icon name="visuals" />
          Visuals
        </button>
        <button aria-label="Mute" aria-pressed={sound.muted} onClick={() => onSound({ ...sound, muted: !sound.muted })}>
          <Icon name={level === 0 ? "muted" : "sound"} />
        </button>
        <input
          type="range"
          aria-label="Volume"
          value={level}
          style={{ "--level": `${level}%` } as CSSProperties}
          onChange={(e) => onSound({ ...sound, muted: false, volume: Number(e.target.value) / 100 })}
        />
        <span>{level}%</span>
      </div>
    </header>
  );
}
