// The sixteen pads, the switches for all of them, and the settings of the one that's chosen.

import { memo, type CSSProperties, type ReactNode } from "react";
import { BANK, cutOfPad, padExtras, plainPad } from "./chops";
import { Choice, Dial, percent, time } from "./Controls";
import { pickUp, type Carried } from "./Drag";
import { engine, type Pad, type Pads, type Sample, type Samples } from "./engine";
import { Icon } from "./icons";
import { colourOf, type Colours } from "./look";
import { LETTERS, makeHands } from "./press";
import type { Drawings } from "./theme";
import { useDrawings } from "./themed";
import { padStart } from "./settings";
import { useSettings } from "./using";
import { Tool } from "./Tip";

/** Everything that's holding a pad down, whether it's the mouse, a finger or a key. */
export const hands = makeHands({ press: (pad) => engine.pressPad(pad), release: engine.releasePad });

export const nameOf = (pad: Pad, made: Sample[]) => {
  const name = made.find((m) => m.path === pad.path)?.name ?? pad.path.split(/[\\/]/).at(-1);
  return pad.piece ? `${name} ${pad.piece}` : `${name}`;
};

/** A pad's sound, ready to go to the studio. It's still the same file. */
export function carriedPad(pad: Pad, made: Sample[]): Carried {
  const sample = made.find((m) => m.path === pad.path) ?? { path: pad.path, name: nameOf(pad, made), category: "" };
  return { name: nameOf(pad, made), sample, cut: cutOfPad(pad), pad: true, note: padExtras(pad) ? "The pad’s own pitch, fades and back-and-forth repeat don’t go with it." : undefined };
}

/** How far off a pad the mouse has to go to take its sound along. */
const OFF = 10;

const mine = (look: Drawings, colours: Colours, i: number) => ({ "--mine": look.sample(colourOf(colours, i, look.sixteen)) }) as CSSProperties;

type BanksProps = {
  samples: Samples;
  /** Where each has got to, starting with the sample that's being listened to. */
  places: number[];
  /** The pad that a sample is being held over. */
  over: number | null;
  colours: Colours;
  bank: number;
  /** Whether the letters on the keyboard play the pads. */
  letters: boolean;
  chosen: number;
  onBank: (bank: number) => void;
  onChoose: (pad: number) => void;
  onMenu: (pad: number, x: number, y: number) => void;
};

export function Banks({ samples, places, over, colours, bank, letters, chosen, onBank, onChoose, onMenu }: BanksProps) {
  const drawn = useDrawings();
  const { padWaves, padNames, padLights } = useSettings();
  const { pads, made, pictures } = samples;
  return (
    <div className="banks">
      {["A", "B"].map((letter, b) => (
        <section className="bank" key={letter} aria-label={`Bank ${letter}`}>
          <button className="bankName" aria-pressed={bank === b} title={`Click for the keys 1 to 8 to play bank ${letter}`} onClick={() => onBank(b)}>
            Bank <b>{letter}</b>
            {bank === b && <kbd>1–8</kbd>}
          </button>
          <div className="pads">
            {pads.pads.slice(b * BANK, (b + 1) * BANK).map((pad, n) => {
              const i = b * BANK + n;
              const place = places[i + 1] ?? -1;
              const state = place === -1 || !padLights ? "" : place === -2 ? "waiting" : "playing";
              const name = pad ? nameOf(pad, made) : "Empty";
              return (
                <button
                  key={i}
                  data-pad={i}
                  style={mine(drawn, colours, i)}
                  className={["pad", !pad && "bare", state, over === i && "over", chosen === i && "picked"].filter(Boolean).join(" ")}
                  aria-label={pad ? `Pad ${i + 1}, ${name}` : `Pad ${i + 1}, empty`}
                  title={pad ? `${padNames ? "" : `${name}. `}Click to play it and change its settings, or press ${letters ? `${LETTERS[i]}, or ` : ""}${n + 1} with bank ${letter} on. Drag it off to take it to the studio. Right-click for more` : "Choose a sample for this pad"}
                  // On the way down, so it plays at once.
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    onChoose(i);
                    if (!pad) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    hands.down(`pointer${e.pointerId}`, i + 1);
                  }}
                  onPointerMove={(e) => {
                    if (!pad || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
                    if (e.clientX > left - OFF && e.clientX < right + OFF && e.clientY > top - OFF && e.clientY < bottom + OFF) return;
                    e.currentTarget.releasePointerCapture(e.pointerId); // which lets go of the pad
                    void engine.pressPad(i + 1, true);
                    pickUp(e, carriedPad(pad, made), true);
                  }}
                  onPointerUp={(e) => hands.up(`pointer${e.pointerId}`)}
                  onLostPointerCapture={(e) => hands.up(`pointer${e.pointerId}`)}
                  onClick={(e) => {
                    if (!pad) return onMenu(i, e.clientX, e.clientY);
                    if (e.detail > 0) return; // that was the mouse, which has played it already, as the keys do in App
                    onChoose(i);
                    hands.down("click", i + 1);
                    hands.up("click");
                  }}
                  onContextMenu={(e) => (e.preventDefault(), onChoose(i), onMenu(i, e.clientX, e.clientY))}
                >
                  <span>
                    <b>{i + 1}</b>
                    <span className="name">{padNames || !pad ? name : ""}</span>
                    {pad && pad.repeat !== "off" && <Icon name="loop" />}
                    {pad?.keep && <Icon name="pin" />}
                    {letters && <kbd>{LETTERS[i]}</kbd>}
                  </span>
                  {pictures[i] ? padWaves && <Picture levels={pictures[i]} /> : pad && pictures[i] === null && <small>The file isn’t there</small>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

const Picture = memo(function Picture({ levels }: { levels: number[] }) {
  const columns = levels.length / 2;
  const path = Array.from({ length: columns }, (_, i) => `M${i + 0.5} ${255 - levels[2 * i + 1]}V${256 - levels[2 * i]}`).join("");
  return (
    <svg className="picture" viewBox={`0 0 ${columns} 256`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} />
    </svg>
  );
});

/** What goes for every pad. */
export function AllPads({ pads, letters, onLetters, onChange }: { pads: Pads; letters: boolean; onLetters: (on: boolean) => void; onChange: (part: Partial<Pads>) => void }) {
  return (
    <div className="allPads" role="group" aria-label="All the pads">
      <div className="padSwitches">
        <Tool icon="keyboard" name="Keyboard" does="letters" hint="Play the pads with the letters: Q to I are pads 1 to 8, and A to K are 9 to 16" on={letters} onClick={() => onLetters(!letters)} />
        <Tool icon="onBeat" name="On the beat" hint="Pads wait for the next beat of the music" on={pads.onBeat} onClick={() => onChange({ onBeat: !pads.onBeat })} />
        <Tool icon="oneAtATime" name="One at a time" hint="Each pad cuts off the one before, as chopped drums need" on={pads.alone} onClick={() => onChange({ alone: !pads.alone })} />
        <Tool icon="matchTempo" name="Match tempo" hint="Fits each sample to the speed of the song that’s playing, and leaves its notes alone" on={pads.matchTempo} onClick={() => onChange({ matchTempo: !pads.matchTempo })} />
      </div>
      <Dial name="Pads volume" icon="sound" value={pads.volume} max={1.5} step={0.05} plain={1} show={percent} onChange={(volume) => onChange({ volume })} />
      <Tool icon="stop" name="Stop all" hint="Stops every pad" className="stopAll" onClick={() => engine.pressPad(null, true)} />
    </div>
  );
}

const REPEATS = [["off", "Off"], ["round", "Round and round"], ["backAndForth", "Back and forth"]] as const;
const steps = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${-x}` : "0");

type ChosenProps = { number: number; samples: Samples; colours: Colours; onChange: (part: Partial<Pad>) => void; onMenu: (x: number, y: number) => void };

/** The settings of the pad that's chosen. */
export function ChosenPad({ number, samples, colours, onChange, onMenu }: ChosenProps) {
  const settings = useSettings();
  const drawn = useDrawings();
  const pad = samples.pads.pads[number];
  if (!pad) return <p className="muted">Pad {number + 1} is empty. Click it to choose a sample, or drag one on to it from My samples.</p>;
  const { pitch, volume, fadeIn, fadeOut, repeat, blend } = pad;
  const plain = plainPad("", padStart(settings));
  return (
    <div className="padSettings" style={mine(drawn, colours, number)}>
      <div className="padDials">
        <Dial name="Pitch" icon="pitch" hint="In semitones, so 12 is an octave. Higher is faster too" value={pitch} min={-24} max={24} step={1} plain={plain.pitch} show={steps} onChange={(pitch) => onChange({ pitch })} />
        <Dial name="Volume" icon="sound" label="Volume of this pad" value={volume} max={2} step={0.05} plain={plain.volume} show={percent} onChange={(volume) => onChange({ volume })} />
        <Dial name="Fade in" icon="fadeIn" value={fadeIn} max={5} step={0.001} bend={3} plain={plain.fadeIn} show={time} onChange={(fadeIn) => onChange({ fadeIn })} />
        <Dial name="Fade out" icon="fadeOut" hint="Over its end, or once it’s stopped if it repeats" value={fadeOut} max={5} step={0.001} bend={3} plain={plain.fadeOut} show={time} onChange={(fadeOut) => onChange({ fadeOut })} />
      </div>
      <div className="padSwitches">
        <Tool icon="reverse" name="Reverse" hint="Plays it backwards" on={pad.reverse} onClick={() => onChange({ reverse: !pad.reverse })} />
        <Tool icon="letGo" name="Stop when let go" hint="If this is off, it plays to its end" on={pad.hold} onClick={() => onChange({ hold: !pad.hold })} />
        <Tool icon="pin" name="Keep" hint="Fill pads leaves this pad alone" on={pad.keep} onClick={() => onChange({ keep: !pad.keep })} />
      </div>
      <div className="padRepeat">
        <span>Repeat</span>
        <Choice name="Repeat" value={repeat} all={REPEATS} onChange={(repeat) => onChange({ repeat })} />
        <Dial name="Blend" hint="How long the end takes to run into the start, so the join is smooth" off={repeat === "off"} value={blend} max={0.5} step={0.001} bend={2} plain={plain.blend} show={time} onChange={(blend) => onChange({ blend })} />
      </div>
      <div className="padMore">
        {samples.pads.matchTempo && samples.pictures[number] && samples.tempos[number] === null && <small>There’s no beat saved with this sample, so its tempo can’t be matched.</small>}
        <button className="box" onClick={(e) => onMenu(e.clientX || e.currentTarget.getBoundingClientRect().left, e.clientY || e.currentTarget.getBoundingClientRect().bottom)}>
          More…
        </button>
      </div>
    </div>
  );
}

/** A panel of the sampler, which can be folded away when there isn't much room. */
export function Panel({ name, className, open, onOpen, tools, children }: { name: ReactNode; className: string; open: boolean; onOpen?: (open: boolean) => void; tools?: ReactNode; children: ReactNode }) {
  return (
    <section className={`panel ${className}${open ? "" : " shut"}`}>
      <div className="panelTop">
        <h3>
          {onOpen ? (
            <button className="panelFold" aria-expanded={open} title={open ? "Fold it away" : "Open it"} onClick={() => onOpen(!open)}>
              <Icon name="more" />
              {name}
            </button>
          ) : (
            name
          )}
        </h3>
        {open && tools}
      </div>
      {open && children}
    </section>
  );
}
