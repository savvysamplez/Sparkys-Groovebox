// Plugins in a list, and those on this PC to add to it. The DJ's effects and the ones on the studio's tracks both use these.

import { useEffect, useState } from "react";
import { engine, plural, type Effect, type EffectsNow, type FoundEffect } from "./engine";
import { Icon } from "./icons";
import { countOf, makerOf, sortOut, typeOf, type Order } from "./plugins";
import { useReorder } from "./Reorder";

type RackProps = {
  plugins: Effect[];
  /** None of them are in use. */
  resting?: boolean;
  busy?: boolean;
  onOpen: (key: number) => void;
  onSwitch: (key: number, on: boolean) => void;
  /** Has another go at one that was left out. */
  onTry: (key: number) => void;
  onMove: (key: number, to: number) => void;
  onRemove: (key: number) => void;
};
/** The ones in use, which the sound goes through from the top one down. */
export function Rack({ plugins, resting = false, busy = false, onOpen, onSwitch, onTry, onMove, onRemove }: RackProps) {
  const rows = useReorder(plugins.map((p) => p.key), onMove);
  return (
    <ol ref={rows.list} className={resting ? "resting" : undefined}>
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
            <button className="box" disabled={busy || resting} onClick={() => onTry(p.key)}>
              Try again
            </button>
          ) : (
            <>
              <button className="box" disabled={busy || resting} title={resting ? "Turn the effects on to open this" : "Open its own window"} onClick={() => onOpen(p.key)}>
                Open
              </button>
              <button className="switch" role="switch" aria-label={`Use ${p.name}`} title={p.on ? "Turn it off" : "Turn it on"} aria-checked={p.on} onClick={() => onSwitch(p.key, !p.on)} />
            </>
          )}
          <button aria-label={`Remove ${p.name}`} title="Remove it" onClick={() => onRemove(p.key)}>
            <Icon name="close" />
          </button>
        </li>
      ))}
    </ol>
  );
}

/** They're only looked for the first time this opens. */
let looked = false;

type FinderProps = { effects: EffectsNow; order: Order; onOrder: (order: Order) => void; busy?: boolean; /** Goes straight to typing. */ typing?: boolean; /** Only the synths, and not the effects. */ synths?: boolean; onAdd: (plugin: FoundEffect) => void };
/** The plugins on this PC. */
export function Finder({ effects: { found: all, unusable, looking }, order, onOrder, busy = false, typing = false, synths = false, onAdd }: FinderProps) {
  const found = all.filter((f) => !!f.synth === synths);
  const what = synths ? "synth" : "plugin";
  const [search, setSearch] = useState("");
  const [[type, maker], setOnly] = useState(["", ""]);
  useEffect(() => {
    if (!looked) void engine.effects({ do: "look", again: false });
    looked = true;
  }, []);
  const groups = sortOut(found, { search, type, maker }, order);
  return (
    <section className="finder" aria-label="Plugins on this PC">
      <label className="search">
        <Icon name="search" />
        <input type="search" placeholder={`Find a ${what}`} aria-label={`Find a ${what}`} autoFocus={typing} value={search} onChange={(e) => setSearch(e.target.value)} />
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
            <button key={f.id} className="box" title={`Add ${f.name}, by ${makerOf(f)}`} disabled={busy} onClick={() => onAdd(f)}>
              <span className="name">{f.name}</span>
            </button>
          ))}
        </div>
      ))}
      {!looking && groups.length === 0 && (
        <p className="muted">{found.length > 0 ? "None match that." : `No ${synths ? "synths" : "effects"} were found. The Groovebox can use VST3 and CLAP ones, once they’re installed on this PC.`}</p>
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
