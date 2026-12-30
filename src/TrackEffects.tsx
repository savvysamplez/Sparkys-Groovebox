// What each of the studio's tracks shows of the user's own plugins on it, and how those are doing. RackPanel.tsx has
// the panel with all of them.

import { listen } from "@tauri-apps/api/event";
import { createContext, useEffect, useState } from "react";
import { engine, type EffectsNow } from "./engine";
import type { Track } from "./groove";
import { allShown, countText, type Insert, type Shown } from "./inserts";
import { Icon } from "./icons";
import type { Order } from "./plugins";
import { tip } from "./Tip";

/** What's known of the plugins on this PC, and how the user likes them sorted. */
export const PluginsContext = createContext<{ effects: EffectsNow; order: Order; onOrder: (order: Order) => void } | null>(null);

/** How the effects on a track are doing. */
export function useShown(): (track: Track | undefined) => Shown {
  const [all, setAll] = useState<Shown[]>([]);
  useEffect(() => {
    let heard = false;
    let over = false;
    const stop = listen<Shown[]>("inserts", (e) => ((heard = true), setAll(e.payload)));
    void stop.then(() => engine.insertsNow()).then((now) => heard || over || setAll(now), () => {});
    return () => {
      over = true;
      void stop.then((off) => off());
    };
  }, []);
  return (track) => allShown(track, all);
}

/** On each track: how many effects it has, and a click shows them. */
export function EffectsButton({ of, effects, shown, open, onClick }: { of: string; effects: Insert[]; shown: Shown; open: boolean; onClick: () => void }) {
  const wrong = effects.some((e) => shown.trouble[e.key]);
  const text = wrong ? `${countText(effects)}. Something is wrong with one` : shown.busy ? "Opening them…" : effects.length > 0 ? countText(effects) : "Your own plugins, on just this track";
  return (
    <button className={["box fxCount", effects.length > 0 && "has", wrong && "wrong", effects.length > 0 && !effects.some((e) => e.on) && "resting"].filter(Boolean).join(" ")} aria-label={`Effects on ${of}: ${effects.length}`} aria-expanded={open} {...tip("Effects", text)} onClick={onClick}>
      <Icon name="effects" />
      {effects.length > 0 && <b>{effects.length}</b>}
    </button>
  );
}

/** The effects by name, on a track that's tall enough. */
export function EffectNames({ of, effects, shown, onOpen, onAdd }: { of: string; effects: Insert[]; shown: Shown; onOpen: (key: number) => void; onAdd: () => void }) {
  return (
    <div className="fxNames" role="group" aria-label={`Effects on ${of}`}>
      {effects.map((e) => (
        <button key={e.key} className={["fxName", !e.on && "resting", shown.trouble[e.key] && "wrong"].filter(Boolean).join(" ")} title={shown.trouble[e.key] ? `${e.name}: ${shown.trouble[e.key]}` : `${e.name}${e.on ? "" : ", turned off"}. Click to open its window`} onClick={() => onOpen(e.key)}>
          {e.name}
        </button>
      ))}
      <button className="fxName more" aria-label={`Add an effect to ${of}`} {...tip("Add an effect", "Pick one of your own plugins for this track")} onClick={onAdd}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
