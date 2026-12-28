import { useState, type MouseEvent } from "react";
import { type List, type ListId, type Sound } from "./engine";
import { Icon } from "./icons";

type Props = {
  songCount: number;
  lists: List[];
  showing: ListId;
  sound: Sound;
  onShow: (list: ListId) => void;
  onNewList: (name: string) => void;
  onRename: (list: number, name: string) => void;
  onMenu: (e: MouseEvent, list: List, rename: () => void) => void;
  onAddFolder: () => void;
  onSound: (sound: Sound) => void;
};

export function Side({ songCount, lists, showing, sound, onShow, onNewList, onRename, onMenu, onAddFolder, onSound }: Props) {
  /** The list whose name is being typed, or "new". */
  const [naming, setNaming] = useState<number | "new" | null>(null);
  return (
    <aside className="left">
      <section className="library">
        <div className="heading">
          <h2>Library</h2>
        </div>
        <nav aria-label="Library">
          <button aria-current={showing === null ? "page" : undefined} onClick={() => onShow(null)}>
            <Icon name="music" />
            <span className="name">All songs</span>
            <small>{songCount.toLocaleString("en-GB")}</small>
          </button>
          {lists.map((list) =>
            naming === list.id ? (
              <NameBox key={list.id} start={list.name} onDone={(name) => (setNaming(null), name && onRename(list.id, name))} />
            ) : (
              <button
                key={list.id}
                aria-current={showing === list.id ? "page" : undefined}
                onClick={() => onShow(list.id)}
                onContextMenu={(e) => onMenu(e, list, () => setNaming(list.id))}
              >
                <Icon name="list" />
                <span className="name">{list.name}</span>
                <small>{list.songs.length.toLocaleString("en-GB")}</small>
              </button>
            ),
          )}
          {naming === "new" ? (
            <NameBox start="" onDone={(name) => (setNaming(null), name && onNewList(name))} />
          ) : (
            <button onClick={() => setNaming("new")}>
              <Icon name="plus" />
              New list
            </button>
          )}
        </nav>
        <button className="box folder" onClick={onAddFolder}>
          <Icon name="folder" />
          Add folder
        </button>
        <p className="hint muted">Or drop folders anywhere</p>
      </section>
      <Equaliser sound={sound} onSound={onSound} />
    </aside>
  );
}

function NameBox({ start, onDone }: { start: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(start);
  return (
    <input
      className="naming"
      autoFocus
      value={name}
      maxLength={60}
      aria-label="Name of the list"
      placeholder="Name of the list"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => onDone(name.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone("");
      }}
    />
  );
}

const BANDS = ["60", "230", "910", "3.6k", "14k"];

function Equaliser({ sound, onSound }: { sound: Sound; onSound: (sound: Sound) => void }) {
  const set = (band: number, gain: number) => onSound({ ...sound, eq: sound.eq.map((g, i) => (i === band ? gain : g)) });
  return (
    <section className="eq" aria-label="Equaliser">
      <div className="heading">
        <h2>Equaliser</h2>
        <button className="box" onClick={() => onSound({ ...sound, eq: BANDS.map(() => 0) })}>
          Flat
        </button>
      </div>
      <div className="eqgrid">
        {BANDS.map((hz, i) => (
          <label key={hz}>
            <output>{sound.eq[i] > 0 ? `+${sound.eq[i]}` : sound.eq[i]}</output>
            <input
              type="range"
              min={-12}
              max={12}
              value={sound.eq[i]}
              aria-label={`${hz} Hz gain in dB`}
              onChange={(e) => set(i, Number(e.target.value))}
              onDoubleClick={() => set(i, 0)}
            />
            <span className="muted">{hz}</span>
          </label>
        ))}
      </div>
      <small className="units">Frequency (Hz) · Gain (dB)</small>
    </section>
  );
}
