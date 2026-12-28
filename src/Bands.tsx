// The equaliser: five bands at the side, or eighteen in the middle.

import { useRef, type MouseEvent } from "react";
import { Grow, useArea } from "./Area";
import type { Sound } from "./engine";
import { Icon } from "./icons";
import { LOUDEST, pull, type Reach } from "./shaping";

export const ONLY_OURS = "This only works on songs in the Groovebox";
const FEW = ["60", "230", "910", "3.6k", "14k"];
const MANY = ["55", "77", "110", "156", "220", "311", "440", "622", "880", "1.2k", "1.8k", "2.5k", "3.5k", "5k", "7k", "10k", "14k", "20k"];

type Props = {
  off: boolean;
  sound: Sound;
  onSound: (sound: Sound) => void;
  /** Shows the settings to choose from. */
  onPresets: (e: MouseEvent<HTMLElement>) => void;
};

function Sliders({ names, gains, reach = "one", onGains }: { names: string[]; gains: number[]; reach?: Reach; onGains: (gains: number[]) => void }) {
  /** How they were before this slider was picked up, and how it has left them. */
  const held = useRef<{ band: number; before: number[]; after: number[] } | null>(null);
  const set = (band: number, gain: number) => {
    const going = held.current?.band === band && held.current.after === gains;
    const before = going ? held.current!.before : gains;
    const after = pull(before, band, gain, reach);
    held.current = { band, before, after };
    onGains(after);
  };
  const pickUp = () => void (held.current = null);
  return (
    <div className="eqgrid">
      {names.map((hz, i) => (
        <label key={hz}>
          <output>{gains[i] > 0 ? `+${gains[i]}` : gains[i]}</output>
          <input type="range" min={-LOUDEST} max={LOUDEST} value={gains[i]} aria-label={`${hz} Hz gain in dB`} onPointerDown={pickUp} onBlur={pickUp} onChange={(e) => set(i, Number(e.target.value))} onDoubleClick={() => (pickUp(), set(i, 0))} />
          <span className="muted">{hz}</span>
        </label>
      ))}
    </div>
  );
}

/** Chooses which set of bands is in use. */
function Which({ sound, onSound, onMany }: Pick<Props, "sound" | "onSound"> & { onMany?: () => void }) {
  return (
    <div className="which" role="radiogroup" aria-label="Bands in use">
      <button role="radio" aria-checked={!sound.many} title="Bass, middle and treble" onClick={() => onSound({ ...sound, many: false })}>
        5 bands
      </button>
      <button role="radio" aria-checked={sound.many} title="Finer control, in the middle of the window" onClick={() => (sound.many || onSound({ ...sound, many: true }), onMany?.())}>
        18 bands
      </button>
    </div>
  );
}

const REACHES: [Reach, string, string][] = [
  ["one", "One", "Only the slider you move"],
  ["near", "Nearby", "The two or so on each side come along, by less"],
  ["wide", "Wide", "A wide curve of them comes along"],
];

const flat = (sound: Sound): Sound => (sound.many ? { ...sound, bands: MANY.map(() => 0) } : { ...sound, eq: FEW.map(() => 0) });

export function Equaliser({ off, sound, onSound, onPresets, onMany }: Props & { onMany: () => void }) {
  return (
    <section {...useArea("eq", "eq")} aria-label="Equaliser" inert={off} title={off ? ONLY_OURS : undefined}>
      <div className="heading">
        <h2>Equaliser</h2>
        <button className="box" onClick={() => onSound(flat(sound))}>
          Flat
        </button>
        <Grow area="eq" />
      </div>
      {sound.many ? (
        <button className="eqgrid shape" aria-label="Change the 18 bands" title="Change the 18 bands" onClick={onMany}>
          {sound.bands.map((gain, i) => (
            <b key={i} style={{ height: `${(Math.max(0.4, Math.abs(gain)) / 24) * 100}%`, [gain > 0 ? "bottom" : "top"]: "50%", left: `${(i / 18) * 100}%` }} />
          ))}
        </button>
      ) : (
        <Sliders names={FEW} gains={sound.eq} onGains={(eq) => onSound({ ...sound, eq })} />
      )}
      <div className="sets">
        <Which sound={sound} onSound={onSound} onMany={onMany} />
        <button aria-label="Presets" title="Presets: settings to choose from, and your own" onClick={onPresets}>
          <Icon name="list" />
        </button>
      </div>
    </section>
  );
}

/** Moving one of these puts them in use. */
export function Bands({ off, sound, onSound, onPresets, reach, onReach, onClose }: Props & { reach: Reach; onReach: (reach: Reach) => void; onClose: () => void }) {
  return (
    <section {...useArea("bands", "songs bands")} aria-label="Equaliser with 18 bands" inert={off} title={off ? ONLY_OURS : undefined}>
      <div className="heading">
        <h2 className="showing">Equaliser</h2>
        <Which sound={sound} onSound={onSound} />
        <button className="box" onClick={() => onSound(flat({ ...sound, many: true }))}>
          Flat
        </button>
        <button className="box" onClick={onClose}>
          Done
        </button>
        <Grow area="bands" />
      </div>
      <div className="reach">
        <span id="reach">Move</span>
        <div className="which" role="radiogroup" aria-labelledby="reach">
          {REACHES.map(([kind, name, title]) => (
            <button key={kind} role="radio" aria-checked={reach === kind} title={title} onClick={() => onReach(kind)}>
              {name}
            </button>
          ))}
        </div>
        <button className="box" onClick={onPresets}>
          <Icon name="list" />
          Presets…
        </button>
      </div>
      <Sliders names={MANY} gains={sound.bands} reach={reach} onGains={(bands) => onSound({ ...sound, bands, many: true })} />
      <p className="units muted">
        {off ? `${ONLY_OURS}.` : sound.many ? "Low notes are on the left and high ones on the right, in hertz. A double-click on a slider puts it back to 0." : "The 5 bands are in use. Move any of these to use them instead."}
      </p>
    </section>
  );
}
