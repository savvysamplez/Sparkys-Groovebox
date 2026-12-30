import { type CSSProperties, type MouseEvent } from "react";
import { engine, type Cable, type Now, type Outside, type Sound } from "./engine";
import { SpaceKey } from "./Area";
import { Icon, Logo } from "./icons";
import type { Area } from "./layouts";
import { ONLY_OURS } from "./Bands";
import { Meter } from "./Meter";
import { tip, Tool } from "./Tip";
import { turnedTo, useTurn } from "./turning";
import { useSettings } from "./using";

type CatchProps = { onGrab: () => void; /** Which other apps play through the Groovebox. */ cable: Cable; onCable: () => void };

/** The buttons for catching what's playing. They're also in the sampler, and in the windows that have no top of their own. */
export function Catch({ cable, onGrab, onCable, word = "Grab" }: CatchProps & { word?: string }) {
  return (
    <>
      <button className="box" aria-label={word} {...tip(word, "Take what just played to the sampler, to cut up and keep", "grab")} onClick={onGrab}>
        <Icon name="cut" />
        <span className="word">{word}</span>
      </button>
      <button className="box" aria-label="Other apps" aria-pressed={cable.on} {...tip("Other apps", cable.on ? "Your browser and other apps are playing through the Groovebox. Click to let them play as usual" : "Play your browser and other apps through the Groovebox, so Grab can catch them")} onClick={onCable}>
        <Icon name="through" />
        <span className="word">Other apps</span>
      </button>
    </>
  );
}

type Props = CatchProps & { now: Now; outside: Outside; /** What's playing isn't the Groovebox's to change. */ notOurs: boolean; mixing: boolean; canPlay: boolean; sound: Sound; onSound: (sound: Sound) => void; onToggle: () => void; /** Whether the menu is showing. */ menu: boolean; onMenu: (e: MouseEvent<HTMLElement>) => void; /** The decks are being worked by hand. */ dj: boolean; /** The visuals' window is open. */ visuals: boolean; onVisuals: () => void; apps: AppsProps };

/** `open` is which of the ones with their own windows are open. */
type AppsProps = { open: Area[]; onDj: () => void; onOpen: (area: "sampler" | "studio") => void };

/** The three programs that the Groovebox is made of. The DJ has the main window, and the others have their own. */
function Apps({ open, onDj, onOpen }: AppsProps) {
  const about = (area: "sampler" | "studio", what: string) => (open.includes(area) ? "Bring its window to the front" : what);
  return (
    <div className="apps" role="group" aria-label="Programs">
      <Tool icon="turntable" name="DJ" hint="The decks, the mixer and your songs" does="songs" onClick={onDj} />
      <Tool icon="sampler" name="Sampler" hint={about("sampler", "Cut up sounds and play them on pads, in a window of its own")} does="sampler" onClick={() => onOpen("sampler")} />
      <Tool icon="studio" name="Studio" hint={about("studio", "Build a groove from your samples, in a window of its own")} does="studio" onClick={() => onOpen("studio")} />
    </div>
  );
}

/** How loud it is to begin with, as in main.rs. A double-click goes back to it. */
const USUAL = 0.8;

export function Top({ now, outside, notOurs, mixing, canPlay, sound, onSound, onToggle, menu, onMenu, onGrab, cable, onCable, dj, visuals, onVisuals, apps }: Props) {
  const level = sound.muted ? 0 : Math.round(sound.volume * 100);
  const playing = outside.on ? outside.playing : now.playing;
  const settings = useSettings();
  // The wheel works anywhere over the speaker, slider or number.
  const loudness = useTurn<HTMLDivElement>(notOurs ? null : (way, slow) => onSound({ ...sound, muted: false, volume: turnedTo({ value: level, min: 0, max: 100, step: 1 }, way, slow) / 100 }));
  return (
    <header className="top">
      <div className="title">
        <h1 className="brand">
          <Logo />
          <span>Sparkys Groovebox</span>
        </h1>
        <button className="box tool" aria-label="Menu" aria-haspopup="menu" aria-expanded={menu} {...tip("Menu", "Turntables, layouts, visuals and options")} onClick={onMenu}>
          <Icon name="menu" />
        </button>
        <Apps {...apps} />
      </div>
      <div className="transport" data-area="decks">
        <button className="pause" aria-label={playing ? "Pause" : "Play"} disabled={!canPlay} onClick={onToggle}>
          <Icon name={playing ? "pause" : "play"} />
          <SpaceKey plays="tune" />
        </button>
        {!dj && <button className="box" aria-label="Mix now" {...tip("Mix now", "Start mixing into the next song", "mixNow")} disabled={outside.on || !now.next || mixing || now.busy} onClick={() => engine.press({ do: "mixNow" })}>
          <Icon name="mix" />
          <span className="mixWord">Mix now</span>
        </button>}
        {!dj && <button className="skip" aria-label="Skip" {...tip("Skip", "Go to the next song now", "skip")} disabled={outside.on ? !outside.canSkip : !now.next && !now.current} onClick={() => (outside.on ? engine.outside("skip") : engine.press({ do: "skip" }))}>
          <Icon name="skip" />
          <span className="word">Skip</span>
        </button>}
        <Catch cable={cable} onGrab={onGrab} onCable={onCable} />
        <Tool icon="visuals" name="Visualiser" hint={visuals ? "Close the Milkdrop visuals" : "Show the Milkdrop visuals, which move to the music"} does="visuals" on={visuals} onClick={onVisuals} />
        {settings.meter && <Meter from={cable.apps.filter((a) => a.on && a.playing && !a.trouble).map((a) => a.name)} />}
      </div>
      <div className="volume" ref={loudness}>
        <button aria-label="Mute" disabled={notOurs} {...(notOurs ? { title: ONLY_OURS } : tip(sound.muted ? "Let it be heard" : "Mute", "Turn the mouse wheel here to change the volume", "silence"))} aria-pressed={sound.muted} onClick={() => onSound({ ...sound, muted: !sound.muted })}>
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
          onDoubleClick={() => onSound({ ...sound, muted: false, volume: USUAL })}
        />
        <span>{level}%</span>
      </div>
    </header>
  );
}
