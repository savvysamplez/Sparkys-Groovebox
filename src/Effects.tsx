// The user's own plugins, which everything that plays goes through from the top one down.

import { useEffect, useState, type MouseEvent } from "react";
import { Grow, useArea } from "./Area";
import { engine, plural, type EffectsNow } from "./engine";
import { Icon } from "./icons";
import { countOf, makerOf, sortOut, typeOf, type Order } from "./plugins";
import { useReorder } from "./Reorder";

type Props = {
  effects: EffectsNow;
  /** What's playing isn't the Groovebox's to change. */
  off: boolean;
  order: Order;
  onOrder: (order: Order) => void;
  /** Shows the racks that were saved. */
  onRacks: (e: MouseEvent<HTMLElement>) => void;
  onClose: () => void;
};

/** They're only looked for the first time this opens. */
let looked = false;

export function Effects({ effects, off, order, onOrder, onRacks, onClose }: Props) {
  const { on, plugins, found, unusable, looking, busy, delay } = effects;
  const [search, setSearch] = useState("");
  const [[type, maker], setOnly] = useState(["", ""]);
  useEffect(() => {
    if (!looked) void engine.effects({ do: "look", again: false });
    looked = true;
  }, []);
  const rows = useReorder(plugins.map((p) => p.key), (key, to) => void engine.effects({ do: "move", key, to }));
  const groups = sortOut(found, { search, type, maker }, order);

  return (
    <section {...useArea("effects", "songs fx")} aria-label="Effects">
      <div className="heading">
        <h2 className="showing">Effects</h2>
        <button className="switch" role="switch" aria-label="Use the effects" title={on ? "Turn all the effects off" : "Turn the effects on"} aria-checked={on} onClick={() => void engine.effects({ do: "on", on: !on })} />
        <button className="box" title="Sets of effects you’ve saved" onClick={onRacks}>
          <Icon name="list" />
          Saved…
        </button>
        <button className="box" onClick={onClose}>
          Done
        </button>
        <Grow area="effects" />
      </div>
      <div className="fxBody">
        <div className="fxParts">
          <section className="rack" aria-label="In use" aria-busy={busy}>
            {plugins.length === 0 ? (
              <p className="muted">Pick a plugin to add it here. Songs, samples, grooves and any apps you play through the Groovebox all go through it.</p>
            ) : (
              <ol ref={rows.list} className={on ? undefined : "resting"}>
                {plugins.map((p, i) => (
                  <li key={p.key} data-row className={`${rows.look(p.key, i)}${p.on ? "" : " resting"}`}>
                    {rows.handle(p.key, i, p.name)}
                    <div className="desc">
                      <b title={p.name}>{p.name}</b>
                      <small className={p.trouble ? "wrong" : undefined} title={p.trouble || undefined}>
                        {p.trouble || p.vendor}
                      </small>
                    </div>
                    {p.trouble ? (
                      <button className="box" disabled={busy || !on} onClick={() => void engine.effects({ do: "switch", key: p.key, on: true })}>
                        Try again
                      </button>
                    ) : (
                      <>
                        <button className="box" disabled={busy || !on} title={on ? "Open its own window" : "Turn the effects on to open this"} onClick={() => void engine.effects({ do: "open", key: p.key })}>
                          Open
                        </button>
                        <button className="switch" role="switch" aria-label={`Use ${p.name}`} title={p.on ? "Turn it off" : "Turn it on"} aria-checked={p.on} onClick={() => void engine.effects({ do: "switch", key: p.key, on: !p.on })} />
                      </>
                    )}
                    <button aria-label={`Remove ${p.name}`} title="Remove it" onClick={() => void engine.effects({ do: "remove", key: p.key })}>
                      <Icon name="close" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <p className="muted" role="status">
              {off
                ? "Effects can’t change what you’re listening to now. To use them on other apps, turn on “Play other apps through the Groovebox” in Options."
                : busy
                  ? "Opening your plugins…"
                  : plugins.length > 0 && !on
                    ? "The effects are off."
                    : delay > 0
                      ? `The sound goes from the top one down, and comes out ${Math.round(delay)} thousandths of a second later.`
                      : ""}
            </p>
          </section>
          <section className="finder" aria-label="Plugins on this PC">
            <label className="search">
              <Icon name="search" />
              <input type="search" placeholder="Find a plugin" aria-label="Find a plugin" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            {found.length > 0 && (
              <div className="only">
                <Only name="types" of={countOf(found, typeOf)} value={type} onChange={(type) => setOnly([type, maker])} />
                <Only name="makers" of={countOf(found, makerOf)} value={maker} onChange={(maker) => setOnly([type, maker])} />
                <select className="box" aria-label="Order" value={order.by} onChange={(e) => onOrder({ ...order, by: e.target.value as Order["by"] })}>
                  <option value="type">Sort by type</option>
                  <option value="maker">Sort by maker</option>
                  <option value="newest">Sort by date added</option>
                </select>
                <button className="box flip" aria-label="Turn the list upside down" title={order.flipped ? "Bottom to top. Click for top to bottom" : "Top to bottom. Click for bottom to top"} aria-pressed={order.flipped} onClick={() => onOrder({ ...order, flipped: !order.flipped })}>
                  <Icon name={order.flipped ? "up" : "down"} />
                </button>
              </div>
            )}
            {looking && looking[1] > 0 && (
              <div className="checking">
                <small>{`Checking your plugins: ${looking[0]} of ${looking[1]}. Each is only checked once.`}</small>
                <progress value={looking[0]} max={looking[1]} aria-label="Checking your plugins" />
              </div>
            )}
            {groups.map(({ heading, plugins }) => (
              <div className="shelf" key={heading}>
                <small>{heading}</small>
                {plugins.map((f) => (
                  <button key={f.id} className="box" title={`Add ${f.name}, by ${makerOf(f)}`} disabled={busy} onClick={() => void engine.effects({ do: "add", path: f.path, id: f.id })}>
                    <span className="name">{f.name}</span>
                  </button>
                ))}
              </div>
            ))}
            {!looking && groups.length === 0 && (
              <p className="muted">{found.length > 0 ? "None match that." : "No plugins were found. The Groovebox can use VST3 and CLAP effects, once they’re installed on this PC."}</p>
            )}
            {!looking && (
              <div className="again">
                {unusable.length > 0 && <small title={unusable.join(", ")}>{`${plural(unusable.length, "plugin")} couldn’t be used: ${unusable.join(", ")}.`}</small>}
                <button className="box" onClick={() => void engine.effects({ do: "look", again: true })}>
                  Look again
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

/** Shows only one type or maker, or all of them. */
function Only({ name, of, value, onChange }: { name: string; of: [string, number][]; value: string; onChange: (value: string) => void }) {
  return (
    <select className={value ? "box chosen" : "box"} aria-label={`Show ${name}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{`All ${name}`}</option>
      {of.map(([one, count]) => (
        <option key={one} value={one}>
          {`${one} (${count})`}
        </option>
      ))}
    </select>
  );
}
