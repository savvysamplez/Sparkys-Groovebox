import { useState, type MouseEvent } from "react";
import type { List, ListId, Sound } from "./engine";
import type { Page } from "./layouts";
import { Fold, useArea } from "./Area";
import { Equaliser } from "./Bands";
import { Icon } from "./icons";

type Props = {
  songCount: number;
  lists: List[];
  showing: ListId | Page;
  /** The equaliser only works on the player's own songs. */
  listening: boolean;
  sound: Sound;
  onShow: (list: ListId) => void;
  onPage: (page: Page) => void;
  onNewList: (name: string) => void;
  onRename: (list: number, name: string) => void;
  onMenu: (e: MouseEvent, list: List | null, rename: () => void) => void;
  onAddFolder: () => void;
  onSound: (sound: Sound) => void;
  onPresets: (e: MouseEvent<HTMLElement>) => void;
};

const PAGES = [["online", "Online"], ["sampler", "Sampler"], ["studio", "Studio"], ["effects", "Effects"]] as const;

export function Side({ songCount, lists, showing, listening, sound, onShow, onPage, onNewList, onRename, onMenu, onAddFolder, onSound, onPresets }: Props) {
  /** The list whose name is being typed, or "new". */
  const [naming, setNaming] = useState<number | "new" | null>(null);
  return (
    <aside className="left">
      <section {...useArea("lists", "library")}>
        <div className="heading">
          <h2>Library</h2>
          <Fold panel="left" name="library" />
        </div>
        <nav aria-label="Library">
          <button aria-current={showing === null ? "page" : undefined} onClick={() => onShow(null)} onContextMenu={(e) => onMenu(e, null, () => {})}>
            <Icon name="music" />
            <span className="name">All songs</span>
            <small>{songCount.toLocaleString("en-GB")}</small>
          </button>
          {PAGES.map(([page, name]) => (
            <button key={page} aria-current={showing === page ? "page" : undefined} onClick={() => onPage(page)}>
              <Icon name={page} />
              <span className="name">{name}</span>
            </button>
          ))}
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
      <Equaliser off={listening} sound={sound} onSound={onSound} onPresets={onPresets} onMany={() => onPage("bands")} />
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
