// Playing the synth on a track with the computer's keys, in the studio and in any of its panels that have a window.
// Which key is which note is in notes.ts.

import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import type { Board, Op } from "./desk";
import { engine } from "./engine";
import { Icon } from "./icons";
import { HIGHEST, keyDoes, LOWEST, makeFingers, rangeName, shifted, synthPlaces } from "./notes";
import { tip } from "./Tip";
import { useSettings } from "./using";

type Act = (op: Op) => void;

/** Has the keys play in this window for as long as they're switched on. With `plugins`, they do in the plugins' own
 * windows as well, which only one of ours should see to. */
export function useSynthKeys(board: Board | null, act: Act, plugins = false) {
  const { stKeyLoud } = useSettings();
  const low = board?.keys ?? null;
  const places = low === null ? [] : synthPlaces(board!.tracks.find((t) => t.id === board!.shown));
  const latest = useRef({ low: 0, loud: 1, act });
  latest.current = { low: low ?? 0, loud: stKeyLoud, act };
  const on = low !== null;
  const where = places.join();
  useEffect(() => {
    if (!on) return;
    const ids = where ? where.split(",").map(Number) : [];
    const fingers = makeFingers((note, loud) => engine.playNote(ids, note, loud));
    /** Whether it's one of these keys, and does what it's for. */
    const press = (code: string) => {
      const does = keyDoes(code, latest.current.low);
      if (does === null || does === "nothing") return;
      if ("octave" in does) latest.current.act({ do: "octave", by: does.octave });
      else if (ids.length > 0) fingers.down(code, does.note, latest.current.loud);
    };
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if ((e.target as Element).closest?.("input:not([type=range]), textarea, select, dialog") || document.querySelector("dialog[open], .menu")) return;
      if (keyDoes(e.code, latest.current.low) === null) return;
      // None of these get to the shortcuts.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) press(e.code);
    };
    const up = (e: KeyboardEvent) => fingers.up(e.code);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", fingers.allUp);
    const far = plugins ? listen<[code: string, down: boolean]>("finger", ({ payload: [code, down] }) => (down ? press(code) : fingers.up(code))) : null;
    return () => {
      void far?.then((off) => off());
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", fingers.allUp);
      fingers.allUp();
    };
  }, [on, where, plugins]);
}

/** The switch for it at the top of the studio, and while it's on, how high they play. */
export function SynthKeys({ low, of, any, onSwitch, act }: { low: number | null; /** The track they play. */ of: string; /** It has a synth. */ any: boolean; onSwitch: () => void; act: Act }) {
  return (
    <span className="synthKeys" role="group" aria-label="Playing with the computer’s keys">
      <button aria-label="Keyboard" aria-pressed={low !== null} {...tip("Keyboard", low === null ? "Play the synth on the track you’ve picked with the computer’s keys" : "The computer’s keys are playing notes. Click to have their shortcuts back", "synthKeys")} onClick={onSwitch}>
        <Icon name="keyboard" />
      </button>
      {low !== null && (
        <>
          <button className="box" aria-label="Down an octave" disabled={low <= LOWEST} {...tip("Down an octave", "The − key does this too")} onClick={() => act({ do: "octave", by: -1 })}>
            <Icon name="minus" />
          </button>
          <b {...tip("What the keys play", "Z to / are white keys, with the black ones in the row above. Q to ] are the same an octave higher, with the numbers for the black ones")}>{rangeName(low)}</b>
          <button className="box" aria-label="Up an octave" disabled={shifted(low, 1) === low || low >= HIGHEST} {...tip("Up an octave", "The + key does this too")} onClick={() => act({ do: "octave", by: 1 })}>
            <Icon name="plus" />
          </button>
          <small role="status">{any ? `Playing ${of}` : `No synth on ${of} yet`}</small>
        </>
      )}
    </span>
  );
}
