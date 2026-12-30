import { useState, type MouseEvent } from "react";
import type { List, ListId, Sound } from "./engine";
import type { Page } from "./layouts";
import { Fold, useArea } from "./Area";
import { Equaliser } from "./Bands";
import { Icon } from "./icons";
import type { SavedSift } from "./sift";

type Props = {
  songCount: number;
  lists: List[];
  showing: ListId | Page;
  /** The filters that were saved, and the one that's in use. */
  filters: SavedSift[];
  filter: string | null;
  onFilter: (filter: SavedSift) => void;
  onRenameFilter: (from: string, to: string) => void;
  onFilterMenu: (e: MouseEvent, filter: SavedSift, rename: () => void) => void;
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

export function Side({ songCount, lists, showing, filters, filter, onFilter, onRenameFilter, onFilterMenu, listening, sound, onShow, onPage, onNewList, onRename, onMenu, onAddFolder, onSound, onPresets }: Props) {
  /** The filter whose name is being typed. */
  const [calling, setCalling] = useState<string | null>(null);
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
          <button aria-current={showing === null && filter === null ? "page" : undefined} onClick={() => onShow(null)} onContextMenu={(e) => onMenu(e, null, () => {})}>
            <Icon name="music" />
            <span className="name">All songs</span>
            <small>{songCount.toLocaleString("en-GB")}</small>
          </button>
          <button aria-current={showing === "online" ? "page" : undefined} onClick={() => onPage("online")}>
            <Icon name="online" />
            <span className="name">Online</span>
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
          {filters.map((one) =>
            calling === one.name ? (
              <NameBox key={`f${one.name}`} start={one.name} label="Name of the filter" onDone={(name) => (setCalling(null), name && name !== one.name && onRenameFilter(one.name, name))} />
            ) : (
              <button key={`f${one.name}`} aria-current={filter === one.name ? "page" : undefined} onClick={() => onFilter(one)} onContextMenu={(e) => onFilterMenu(e, one, () => setCalling(one.name))}>
                <Icon name="search" />
                <span className="name">{one.name}</span>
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

function NameBox({ start, label = "Name of the list", onDone }: { start: string; label?: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(start);
  return (
    <input
      className="naming"
      autoFocus
      value={name}
      maxLength={60}
      aria-label={label}
      placeholder={label}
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
