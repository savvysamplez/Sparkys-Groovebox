// The visuals have a window of their own, so they can go on another screen such as a TV.
// The player's window keeps the settings, and the two talk by sending each other messages.

import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useState } from "react";
import type { Now, Outside, Watch } from "./engine";
import { whatsOn } from "./sites";
import type { Source } from "./show";
import { Visuals } from "./Visuals";
import type { Keys } from "./actions";
import type { Writing } from "./bigness";
import { useKeys } from "./shortcuts";
import type { Settings } from "./settings";
import { startWith } from "./using";
import { WindowBar } from "./WindowBar";
import { useWriting } from "./writing";

/** Sent by the player, when this window opens and each time any of it changes. */
export type Showing = {
  /** The user's own visuals that may be shown now. */
  mine: string[];
  source: Source;
  /** What the user chose to watch, out of these. */
  watch: Watch;
  choices: { value: Watch; name: string }[];
  /** Whether there are any files they added, that can be taken off the list. */
  canForget: boolean;
  /** The ones marked as favourites. */
  liked: string[];
  /** Whether to say what each visual is called and who made it. */
  names: boolean;
  /** How long each one stays, in seconds, or 0 for the whole song. */
  stay: number;
  /** How big the writing and buttons are, from Options. */
  writing?: Writing;
  /** The user's shortcuts. */
  keys?: Keys;
  /** What has been changed of the choices in settings.ts. */
  set?: Partial<Settings>;
};

/** Sent to the player. */
export type FromVisuals =
  | { do: "ready" | "make" | "choose" | "forget" | "toggle" }
  | { do: "watch"; watch: Watch }
  | { do: "names"; on: boolean }
  | { do: "like"; id: string; on: boolean }
  | { do: "stay"; stay: number }
  | { do: "add"; paths: string[] }
  | { do: "say"; text: string };

const ask = (what: FromVisuals) => void emitTo("main", "visuals-ask", what);
const close = () => void getCurrentWindow().close();

export function VisualsWindow() {
  const [now, setNow] = useState<Now | null>(null);
  const [outside, setOutside] = useState<Outside | null>(null);
  const [showing, setShowing] = useState<Showing | null>(null);
  const [notice, setNotice] = useState("");
  const [dropping, setDropping] = useState(false);
  const say = useCallback((text: string) => setNotice(text), []);
  useEffect(() => {
    const timer = setTimeout(() => setNotice(""), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const stops = [
      listen<Now>("now", (e) => setNow(e.payload)),
      listen<Outside>("outside", (e) => setOutside(e.payload)),
      listen<Showing>("visuals-showing", (e) => {
        startWith(e.payload.set);
        setShowing(e.payload);
      }),
      listen("close-visuals", close),
      getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type === "enter") setDropping(payload.paths.length > 0);
        if (payload.type === "leave" || payload.type === "drop") setDropping(false);
        if (payload.type === "drop") ask({ do: "add", paths: payload.paths });
      }),
    ];
    void Promise.all(stops).then(() => ask({ do: "ready" }));
    return () => stops.forEach((stop) => stop.then((off) => off()));
  }, []);

  const zoomed = useWriting(showing?.writing);
  useKeys(showing?.keys);

  if (!now || !outside || !showing) return <WindowBar />;
  return (
    <>
      <Visuals
        now={whatsOn(now, outside)}
        {...showing}
        onWatch={(watch) => ask({ do: "watch", watch })}
        onNames={(on) => ask({ do: "names", on })}
        onLike={(id, on) => ask({ do: "like", id, on })}
        onStay={(stay) => ask({ do: "stay", stay })}
        onMake={() => ask({ do: "make" })}
        onAdd={() => ask({ do: "choose" })}
        onForget={() => ask({ do: "forget" })}
        onToggle={() => ask({ do: "toggle" })}
        onClose={close}
        onTrouble={(text) => {
          ask({ do: "say", text }); // this window is about to go
          close();
        }}
        say={say}
      />
      {zoomed && <div className="zoomSaid" role="status">{zoomed}</div>}
      {dropping && <div className="dropping">Drop to add these visuals</div>}
      <div className="notices" role="status">
        {notice && <p>{notice}</p>}
      </div>
    </>
  );
}
