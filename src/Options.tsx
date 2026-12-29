import { useArea } from "./Area";
import { engine, type Cable, type View } from "./engine";
import { GRAB, GrabLength, GRID, GridChoice } from "./Controls";
import { ThemePanel, type ThemeProps } from "./ThemePanel";

type Choice = { name: string; hint: string; on: boolean; flip: Partial<View> };
type Props = { theming: Omit<ThemeProps, "view" | "attempt" | "onChange">; view: View; cable: Cable; attempt: (work: Promise<unknown>) => void; onChange: (part: Partial<View>) => void; onClose: () => void };

/** Choices that are made once and left alone. It takes the place of the songs. */
export function Options({ theming, view, cable, attempt, onChange, onClose }: Props) {
  const [turntables, arm, names] = [!!view.turntables, view.arm ?? true, view.names ?? true];
  const groups: { name: string; choices: Choice[] }[] = [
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
