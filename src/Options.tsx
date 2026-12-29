import { useEffect, useRef, useState } from "react";
import { useArea } from "./Area";
import { SIZES, WRITING, type Writing } from "./bigness";
import { engine, type Cable, type Progress, type View } from "./engine";
import { Choice, Dial, GRAB, GrabLength, GRID, GridChoice, percent } from "./Controls";
import { checkedKeys } from "./actions";
import { KeysChoice } from "./ShortcutsPage";
import { ThemePanel, type ThemeProps } from "./ThemePanel";

type Switch = { name: string; hint: string; on: boolean; flip: Partial<View> };
type Props = { theming: Omit<ThemeProps, "view" | "attempt" | "onChange">; view: View; cable: Cable; progress: Progress; onCopies: () => void; attempt: (work: Promise<unknown>) => void; onChange: (part: Partial<View>) => void; onKeys: () => void; onClose: () => void };

/** Choices that are made once and left alone. It takes the place of the songs. */
export function Options({ theming, view, cable, progress, onCopies, attempt, onChange, onKeys, onClose }: Props) {
  const [turntables, arm, names] = [!!view.turntables, view.arm ?? true, view.names ?? true];
  const groups: { name: string; choices: Switch[] }[] = [
    {
      name: "Turntables",
      choices: [
        { name: "Show the turntables", hint: "It’s in the Menu at the top too.", on: turntables, flip: { turntables: !turntables } },
        { name: "Moving arm", hint: "It works its way in from the outside edge as a song plays.", on: arm, flip: { arm: !arm } },
      ],
    },
    {
      name: "Visuals",
      choices: [{ name: "Show visuals’ names", hint: "The name of each visual and who made it, as it comes on.", on: names, flip: { names: !names } }],
    },
  ];
  return (
    <section {...useArea("options", "songs online settings")}>
      <div className="heading">
        <h2 className="showing">Options</h2>
        <button className="box" onClick={onClose}>
          Done
        </button>
      </div>
      <div className="scroll">
        <ThemePanel {...theming} view={view} attempt={attempt} onChange={onChange} />
        <Size writing={view.writing ?? WRITING} onChange={(writing) => onChange({ writing })} />
        <KeysChoice keys={checkedKeys(view.keys)} onOpen={onKeys} />
        <section>
          <h3>Your songs</h3>
          <div className="row">
            <span>
              Find BPMs by itself
              <small>It’s work for a slow PC. When this is off, only songs you play, or right-click and ask for, are done.</small>
            </span>
            <button className="switch" role="switch" aria-label="Find BPMs by itself" aria-checked={!progress.paused} onClick={() => attempt(engine.pauseBeats(!progress.paused))} />
          </div>
          <div className="row">
            <span>
              Songs you have more than once
              <small>Takes out the extra ones, all in one go. Your files stay where they are.</small>
            </span>
            <button className="box" onClick={onCopies}>
              Remove duplicates…
            </button>
          </div>
        </section>
        {groups.map((group) => (
          <section key={group.name}>
            <h3>{group.name}</h3>
            {group.choices.map(({ name, hint, on, flip }) => (
              <div className="row" key={name} onClick={() => onChange(flip)}>
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
                <button className="switch" role="switch" aria-label={name} aria-checked={on} onClick={(e) => (e.stopPropagation(), onChange(flip))} />
              </div>
            ))}
          </section>
        ))}
        <Apps cable={cable} attempt={attempt} />
        <section>
          <h3>Groovebox Grabber</h3>
          <div className="row">
            <span>
              How much a grab takes
              <small>The last 2 minutes are always kept in memory, and go when you close the Groovebox.</small>
            </span>
            <GrabLength value={view.grab ?? GRAB} onChange={(grab) => onChange({ grab })} />
          </div>
          <div className="row">
            <span>
              Grid on samples
              <small>The upright lines over a sample. The ends can snap to them.</small>
            </span>
            <GridChoice value={view.grid ?? GRID} onChange={(grid) => onChange({ grid })} />
          </div>
        </section>
      </div>
    </section>
  );
}

/** How big the writing and buttons are, in every window. */
function Size({ writing, onChange }: { writing: Writing; onChange: (writing: Writing) => void }) {
  const { own, grow, size } = writing;
  return (
    <section>
      <h3>Size of writing and buttons</h3>
      <div className="row">
        <span>
          {own ? "Always the size I choose" : "Grow with the window"}
          <small>{own ? "It’s the same in every window, unless you zoom one or it’s too small." : "They get bigger as you make a window bigger, so they’re easy to read on a TV."}</small>
        </span>
        <Choice name="Size of writing and buttons" value={own ? "own" : "grow"} all={[["grow", "Automatic"], ["own", "My own size"]]} onChange={(to) => onChange({ ...writing, own: to === "own" })} />
      </div>
      <div className="row">
        <span>
          {own ? "How big" : "How much they grow"}
          <small>{own ? "100% is the usual size." : "At 0% they stay the usual size. At 100% they grow as much as the window does."} It changes when you let go. To zoom one window, hold Ctrl and turn the mouse wheel. There are keys for it too, in Keyboard shortcuts.</small>
        </span>
        {own ? (
          <LetGo key="size" name="How big" value={size} min={SIZES.least} max={SIZES.most} plain={WRITING.size} onChange={(size) => onChange({ ...writing, size })} />
        ) : (
          <LetGo key="grow" name="How much they grow" value={grow} min={0} max={1} plain={WRITING.grow} onChange={(grow) => onChange({ ...writing, grow })} />
        )}
      </div>
    </section>
  );
}

/** A slider that only counts once it's let go of, or it would move from under the mouse as everything changed size. */
function LetGo({ name, value, min, max, plain, onChange }: { name: string; value: number; min: number; max: number; plain: number; onChange: (x: number) => void }) {
  const [now, setNow] = useState(value);
  useEffect(() => setNow(value), [value]);
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(() => {});
  done.current = () => now !== value && onChange(now);
  useEffect(() => {
    // The browser's own "change" comes when a slider is let go of. React's comes all the way along.
    const slider = box.current!;
    const change = () => setTimeout(() => done.current());
    slider.addEventListener("change", change);
    slider.addEventListener("dblclick", change);
    // The wheel has no letting go, so it counts once it's been still for a moment.
    let still = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      clearTimeout(still);
      still = window.setTimeout(() => done.current(), 500);
    };
    slider.addEventListener("wheel", wheel, { passive: true });
    return () => {
      clearTimeout(still);
      slider.removeEventListener("wheel", wheel);
      slider.removeEventListener("change", change);
      slider.removeEventListener("dblclick", change);
    };
  }, []);
  return (
    <div className="letGo" ref={box}>
      <Dial name={name} value={now} min={min} max={max} step={0.05} plain={plain} show={percent} onChange={setNow} />
    </div>
  );
}

/** The built-in cable, and which apps come through it. */
function Apps({ cable, attempt }: Pick<Props, "cable" | "attempt">) {
  return (
    <section>
      <h3>Sound from other apps</h3>
      <div className="row">
        <span>
          Play other apps through the Groovebox
          <small>Your browser, TV and films get the equaliser and volume here. Nothing else needs installing.</small>
        </span>
        <button className="switch" role="switch" aria-label="Play other apps through the Groovebox" aria-checked={cable.on} onClick={() => attempt(engine.cable(!cable.on))} />
      </div>
      {cable.on && (
        <>
          <div className="apps">
            {cable.apps.map(({ id, name, on, playing, trouble }) => (
              <div className="row" key={id + name}>
                <span>
                  {name}
                  <small className={on && trouble ? "wrong" : undefined}>{!on ? "Plays as usual" : trouble || (playing ? "Playing through the Groovebox" : "Ready")}</small>
                </span>
                <button className="switch" role="switch" aria-label={`Play ${name} through the Groovebox`} aria-checked={on} onClick={() => attempt(engine.cableApp(id, !on))} />
              </div>
            ))}
            {!cable.apps.length && <p className="muted">Play something in another app, and it’ll show here.</p>}
          </div>
          <p className="muted">
            The sound comes out a moment later than usual. If lips look out of step, or a game feels slow, switch that app off here. Each app’s own volume goes back to how it was when you turn this off or close the Groovebox.
          </p>
        </>
      )}
    </section>
  );
}
