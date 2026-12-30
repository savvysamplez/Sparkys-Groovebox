// The user's own plugins, which the DJ's music goes through from the top one down. They open from the mixer.

import type { MouseEvent } from "react";
import { useArea } from "./Area";
import { engine, type EffectsNow } from "./engine";
import { Icon } from "./icons";
import type { Order } from "./plugins";
import { Finder, Rack } from "./Rack";

type Props = {
  effects: EffectsNow;
  /** What's playing isn't the Groovebox's to change. */
  off: boolean;
  order: Order;
  onOrder: (order: Order) => void;
  /** Shows the racks that were saved. */
  onRacks: (e: MouseEvent<HTMLElement>) => void;
};

export function Effects({ effects, off, order, onOrder, onRacks }: Props) {
  const { on, plugins, busy, delay } = effects;
  const set = (key: number, on: boolean) => void engine.effects({ do: "switch", key, on });
  return (
    <section {...useArea("effects", "songs fx")} aria-label="Effects">
      <div className="heading">
        <h2 className="showing">Effects</h2>
        <button className="switch" role="switch" aria-label="Use the effects" title={on ? "Turn all the effects off" : "Turn the effects on"} aria-checked={on} onClick={() => void engine.effects({ do: "on", on: !on })} />
        <button className="box" title="Sets of effects you’ve saved" onClick={onRacks}>
          <Icon name="list" />
          Saved…
        </button>
      </div>
      <div className="fxBody">
        <div className="fxParts">
          <section className="rack" aria-label="In use" aria-busy={busy}>
            {plugins.length === 0 ? (
              <p className="muted">Pick a plugin to add it here. Your songs, and any apps you play through the Groovebox, go through it. The sampler and the studio don’t.</p>
            ) : (
              <Rack
                plugins={plugins} resting={!on} busy={busy}
                onOpen={(key) => void engine.effects({ do: "open", key })}
                onSwitch={set}
                onTry={(key) => set(key, true)}
                onMove={(key, to) => void engine.effects({ do: "move", key, to })}
                onRemove={(key) => void engine.effects({ do: "remove", key })}
              />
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
          <Finder effects={effects} order={order} onOrder={onOrder} busy={busy} onAdd={({ path, id }) => void engine.effects({ do: "add", path, id })} />
        </div>
      </div>
    </section>
  );
}
