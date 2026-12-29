import { type CSSProperties, type MouseEvent } from "react";
import { engine, type Cable, type Now, type Outside, type Sound } from "./engine";
import { SpaceKey } from "./Area";
import { Icon, Logo } from "./icons";
import { ONLY_OURS } from "./Bands";
import { Meter } from "./Meter";
import { tip } from "./Tip";

type Props = { now: Now; outside: Outside; /** What's playing isn't the Groovebox's to change. */ notOurs: boolean; mixing: boolean; canPlay: boolean; sound: Sound; onSound: (sound: Sound) => void; onToggle: () => void; /** Whether the menu is showing. */ menu: boolean; onMenu: (e: MouseEvent<HTMLElement>) => void; onGrab: () => void; /** Which other apps play through the Groovebox. */ cable: Cable; onCable: () => void; /** The decks are being worked by hand. */ dj: boolean; onDj: (on: boolean) => void };

export function Top({ now, outside, notOurs, mixing, canPlay, sound, onSound, onToggle, menu, onMenu, onGrab, cable, onCable, dj, onDj }: Props) {
  const level = sound.muted ? 0 : Math.round(sound.volume * 100);
  const playing = outside.on ? outside.playing : now.playing;
  return (
    <header className="top">
      <div className="title">
        <h1 className="brand">
          <Logo />
          Sparkys Groovebox
        </h1>
        <button className="box tool" aria-label="Menu" aria-haspopup="menu" aria-expanded={menu} {...tip("Menu", "Turntables, layouts, visuals and options")} onClick={onMenu}>
          <Icon name="menu" />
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
        {!dj && <button className="skip" aria-label="Skip" {...tip("Skip", "Go to the next song now")} disabled={outside.on ? !outside.canSkip : !now.next && !now.current} onClick={() => (outside.on ? engine.outside("skip") : engine.press({ do: "skip" }))}>
          <Icon name="skip" />
          <span className="word">Skip</span>
        </button>}
        <button className="box" aria-label="Grab" {...tip("Grab", "Take what just played to the sampler, to cut up and keep")} onClick={onGrab}>
          <Icon name="cut" />
          <span className="word">Grab</span>
        </button>
        <button className="box" aria-label="Other apps" aria-pressed={cable.on} {...tip("Other apps", cable.on ? "Your browser and other apps are playing through the Groovebox. Click to let them play as usual" : "Play your browser and other apps through the Groovebox, so Grab can catch them")} onClick={onCable}>
          <Icon name="through" />
          <span className="word">Other apps</span>
        </button>
        <Meter from={cable.apps.filter((a) => a.on && a.playing && !a.trouble).map((a) => a.name)} />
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
