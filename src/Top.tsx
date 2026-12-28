import { type CSSProperties, type MouseEvent } from "react";
import { engine, type Now, type Outside, type Sound } from "./engine";
import { SpaceKey } from "./Area";
import { Icon, Logo } from "./icons";
import { ONLY_OURS } from "./Bands";

type Props = { now: Now; outside: Outside; /** What's playing isn't the Groovebox's to change. */ notOurs: boolean; mixing: boolean; canPlay: boolean; sound: Sound; onSound: (sound: Sound) => void; onToggle: () => void; turntables: boolean; onTurntables: () => void; options: boolean; onOptions: () => void; onLayouts: (e: MouseEvent<HTMLElement>) => void; onVisuals: () => void; onMake: () => void; onGrab: () => void; /** The decks are being worked by hand. */ dj: boolean; onDj: (on: boolean) => void };

export function Top({ now, outside, notOurs, mixing, canPlay, sound, onSound, onToggle, turntables, onTurntables, options, onOptions, onLayouts, onVisuals, onMake, onGrab, dj, onDj }: Props) {
  const level = sound.muted ? 0 : Math.round(sound.volume * 100);
  const playing = outside.on ? outside.playing : now.playing;
  return (
    <header className="top">
      <div className="title">
        <h1 className="brand">
          <Logo />
          Sparkys Groovebox
        </h1>
        <button aria-label="Turntables" title={turntables ? "Hide the turntables" : "Show the turntables"} aria-pressed={turntables} disabled={dj} onClick={onTurntables}>
          <Icon name="turntable" />
        </button>
        <button aria-label="Options" title="Options" aria-pressed={options} onClick={onOptions}>
          <Icon name="options" />
        </button>
        <button aria-label="Layouts" title="Layouts" aria-haspopup="menu" onClick={onLayouts}>
          <Icon name="layout" />
        </button>
      </div>
      <div className="transport" data-area="decks">
        <button className="pause" aria-label={playing ? "Pause" : "Play"} disabled={!canPlay} onClick={onToggle}>
          <Icon name={playing ? "pause" : "play"} />
          <SpaceKey plays="tune" />
        </button>
        {!dj && <button className="box" disabled={outside.on || !now.next || mixing || now.busy} onClick={() => engine.press({ do: "mixNow" })}>
          <Icon name="mix" />
          Mix now
        </button>}
        {!dj && <button className="skip" aria-label="Skip" title="Go to the next song now" disabled={outside.on ? !outside.canSkip : !now.next && !now.current} onClick={() => (outside.on ? engine.outside("skip") : engine.press({ do: "skip" }))}>
          <Icon name="skip" />
          <span className="word">Skip</span>
        </button>}
        <button className="box" aria-label="Grab" title="Take what just played to the sampler, to cut up and keep" onClick={onGrab}>
          <Icon name="cut" />
          <span className="word">Grab</span>
        </button>
        <div className="modes" role="group" aria-label="Who does the mixing">
          <button aria-pressed={!dj} disabled={outside.on} title={outside.on ? ONLY_OURS : "The songs mix themselves"} onClick={() => dj && onDj(false)}>
            Auto mix
          </button>
          <button aria-pressed={dj} disabled={outside.on} title={outside.on ? ONLY_OURS : "Two decks to mix by hand"} onClick={() => dj || onDj(true)}>
            DJ
          </button>
        </div>
      </div>
      <div className="volume">
        <button className="visualsButton" onClick={onVisuals}>
          <Icon name="visuals" />
          Visuals
        </button>
        <button className="makeButton" aria-label="Make a visual" title="Make a visual" onClick={onMake}>
          <Icon name="make" />
        </button>
        <button aria-label="Mute" disabled={notOurs} title={notOurs ? ONLY_OURS : undefined} aria-pressed={sound.muted} onClick={() => onSound({ ...sound, muted: !sound.muted })}>
          <Icon name={level === 0 ? "muted" : "sound"} />
        </button>
        <input
          type="range"
          disabled={notOurs}
          title={notOurs ? ONLY_OURS : undefined}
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
