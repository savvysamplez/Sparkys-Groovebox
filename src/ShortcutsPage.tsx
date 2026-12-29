// The page where the user picks a set of keys to start from, and changes any of them.

import { Fragment, useEffect, useRef, useState, type MouseEvent } from "react";
import { useArea } from "./Area";
import { ACTIONS, bind, GROUPS, inGroup, isFixed, isPad, keyMap, keyName, nameOf, partsOf, PLAIN_KEYS, putBack, setOf, SETS, usersOf, zoomsMusic, type ActionId, type Keys, type SetId } from "./actions";
import { Choice } from "./Controls";
import { plural } from "./engine";
import { Icon } from "./icons";
import { isTaken, keepNamed } from "./layouts";
import { Naming, type MenuAt, type Question } from "./Popups";
import { catchKeys } from "./shortcuts";
import { tip } from "./Tip";

type Props = { keys: Keys; onChange: (keys: Keys) => void; onMenu: (menu: MenuAt) => void; onAsk: (question: Question) => void; onClose: () => void; say: (text: string) => void };

/** The keys of a shortcut, each on a cap of its own. */
export function Caps({ of }: { of: string }) {
  return (
    <span className="keyCaps">
      {partsOf(of).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <i>+</i>}
          <kbd>{part}</kbd>
        </Fragment>
      ))}
    </span>
  );
}

const written = (key: string) => partsOf(key).join(" + ");
/** Keys that are for writing with, so they don't look anything up in the search. */
const WRITING = /^Ctrl\+[ACVXYZ]$|^(Shift\+)?(Backspace|Delete|Left|Right|Up|Down|Home|End|Space|Esc|Tab|Enter|Caps Lock|.)$|^Ctrl\+(Shift\+)?(Left|Right|Home|End|Backspace|Delete)$|^Numpad/;

export function Shortcuts({ keys, onChange, onMenu, onAsk, onClose, say }: Props) {
  const map = keyMap(keys);
  const start = setOf(keys.set);
  const plain = keyMap({ set: keys.set, mine: {} });
  /** The one that's getting a key, and the key that goes if it's taking the place of one. */
  const [changing, setChanging] = useState<{ id: ActionId; old: string | null } | null>(null);
  const [trouble, setTrouble] = useState("");
  /** A key that already does something else. */
  const [taken, setTaken] = useState<{ id: ActionId; old: string | null; key: string } | null>(null);
  /** What's in the search: words, or keys that were pressed there. */
  const [look, setLook] = useState({ text: "", key: "" });
  const [naming, setNaming] = useState(false);
  const mine = Object.keys(keys.mine).length;
  const saved = keys.saved ?? [];
  const using = saved.find((s) => s.set === keys.set && zoomsMusic(s) === zoomsMusic(keys) && JSON.stringify(sortedOf(s.mine)) === JSON.stringify(sortedOf(keys.mine)));

  const change = (id: ActionId, old: string | null) => (setTrouble(""), setTaken(null), setChanging({ id, old }));
  const give = (id: ActionId, old: string | null, key: string | null) => {
    const others = map.of[id].filter((k) => k !== old && k !== key);
    const at = old === null ? others.length : map.of[id].indexOf(old);
    onChange(bind(keys, id, key === null ? others : others.toSpliced(at, 0, key)));
    setChanging(null);
    setTaken(null);
  };

  const pressed = useRef((_: string) => {});
  pressed.current = (key) => {
    if (!changing) return;
    const { id, old } = changing;
    if (key === "Esc") return setChanging(null);
    if (isFixed(key)) return setTrouble(`${written(key)} always does the same thing. Try another.`);
    if (map.of[id].includes(key)) return setChanging(null);
    if (usersOf(map, id, key).length === 0 && !(isPad(key) && !ACTIONS.find((a) => a.id === id)!.in.includes("visuals"))) return give(id, old, key);
    setChanging(null);
    setTaken({ id, old, key });
  };
  const listening = changing !== null;
  useEffect(() => {
    if (!listening) return;
    const stop = () => setChanging(null);
    catchKeys((key) => pressed.current(key));
    window.addEventListener("blur", stop);
    return () => {
      catchKeys(null);
      window.removeEventListener("blur", stop);
    };
  }, [listening]);

  const use = (one: Omit<Keys, "saved">) => (setTaken(null), setChanging(null), onChange({ set: one.set, mine: one.mine, ...(one.music !== undefined && { music: one.music }), ...(keys.saved && { saved: keys.saved }) }));
  const showMine = (e: MouseEvent<HTMLElement>) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    const at = { x: left, y: bottom + 4 };
    if (saved.length === 0) return say("You haven’t saved any yet. Change some keys, and then press “Save as my own…”.");
    onMenu({
      ...at,
      items: [
        { name: "My keys", heading: true },
        ...saved.map((s) => ({
          name: s.name,
          on: s === using,
          act: () => (mine > 0 && !using ? onAsk({ title: `Use ${s.name}?`, text: "The changes you’ve made since you last saved will be lost.", yes: "Use it", act: () => use(s) }) : use(s)),
        })),
        "line",
        {
          name: "Delete one…",
          danger: true,
          act: () => onMenu({ ...at, items: [{ name: "Delete which one?", heading: true }, ...saved.map((s) => ({ name: s.name, danger: true, act: () => onChange({ ...keys, saved: saved.filter((other) => other !== s) }) }))] }),
        },
      ],
    });
  };

  const words = look.text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (id: ActionId) => (look.key ? map.of[id].includes(look.key) : words.every((w) => nameOf(id).toLowerCase().includes(w) || map.of[id].some((k) => k.toLowerCase() === w)));
  const groups = GROUPS.map((group) => ({ ...group, all: inGroup(group.in).filter((a) => matches(a.id)) })).filter((group) => group.all.length > 0);

  const line = (id: ActionId) => {
    const own = keys.mine[id] !== undefined;
    const lost = map.lost[id];
    const now = changing?.id === id ? changing : null;
    const note = own
      ? plain.of[id].length > 0 ? `Yours. ${start.name} has ${plain.of[id].map(written).join(" or ")}` : `Yours. ${start.name} has none`
      : lost ? `Its key is yours for “${nameOf(lost)}”` : "";
    return (
      <div key={id} className={["keyLine", own && "own", now && "choosingKey"].filter(Boolean).join(" ")}>
        <span>
          {nameOf(id)}
          {(trouble && now ? trouble : note) && <small>{trouble && now ? trouble : note}</small>}
        </span>
        {now ? (
          <span className="keyChoices">
            <b role="status">Press the keys you want…</b>
            {now.old !== null && (
              <button className="box" onClick={() => give(id, now.old, null)}>
                No key
              </button>
            )}
            <button className="box" onClick={() => setChanging(null)}>
              Cancel
            </button>
          </span>
        ) : (
          <span className="keyChoices">
            {map.of[id].map((key) => (
              <button key={key} aria-label={`${nameOf(id)}: ${written(key)}. Change it`} {...tip("Change this key")} onClick={() => change(id, key)}>
                <Caps of={key} />
              </button>
            ))}
            {map.of[id].length === 0 ? (
              <button className="noKey" aria-label={`${nameOf(id)}: no key. Choose one`} {...tip("Choose a key")} onClick={() => change(id, null)}>
                No key
              </button>
            ) : (
              <button className="another" aria-label={`Another key for ${nameOf(id)}`} {...tip("Add another key")} onClick={() => change(id, null)}>
                <Icon name="plus" />
              </button>
            )}
          </span>
        )}
        {own && !now ? (
          <button className="back" onClick={() => (setTaken(null), onChange(putBack(keys, id)))}>
            Put back
          </button>
        ) : (
          <span />
        )}
      </div>
    );
  };

  return (
    <section {...useArea("shortcuts", "songs online settings keysPage")}>
      <div className="heading">
        <h2 className="showing">Keyboard shortcuts</h2>
        <button className="box" onClick={onClose}>
          Done
        </button>
      </div>
      <div className="scroll">
        <div className="keySets">
          <b>Start from</b>
          <Choice name="Keys to start from" value={(using ? "" : keys.set) as SetId} all={SETS.map((s) => [s.id, s.name] as const)} onChange={(set) => use({ ...keys, set, music: undefined })} />
          <button className="box" aria-pressed={!!using} aria-haspopup="menu" onClick={showMine}>
            {using?.name ?? "My keys"}
          </button>
          <span className="room" />
          <button className="box" disabled={mine === 0 && keys.music === undefined} onClick={() => setNaming(true)}>
            Save as my own…
          </button>
          <button
            className="box"
            disabled={mine === 0 && keys.music === undefined}
            onClick={() => onAsk({ title: "Put all the keys back?", text: `Your changes will go, and it’ll be just as ${start.name} has it. Any you’ve saved are kept.`, yes: "Put them back", act: () => use({ set: keys.set, mine: {} }) })}
          >
            Put all back
          </button>
        </div>
        <div className="keyCols">
          <div className="keyList">
            <input
              type="search"
              className="keyFind"
              aria-label="Search the shortcuts"
              placeholder="Search, or press some keys to see what they do"
              value={look.key ? written(look.key) : look.text}
              onChange={(e) => setLook({ text: look.key ? "" : e.target.value, key: "" })}
              onKeyDown={(e) => {
                const key = keyName(e.nativeEvent);
                if (e.key === "Escape") setLook({ text: "", key: "" });
                if (!key || WRITING.test(key)) return;
                e.preventDefault();
                e.stopPropagation();
                setLook({ text: "", key });
              }}
            />
            {groups.length === 0 && <p className="muted">{look.key ? `${written(look.key)} doesn’t do anything yet.` : "Nothing has that name."}</p>}
            {groups.map((group) => (
              <section key={group.name}>
                <h3>{group.name}</h3>
                {group.all.map((a) => line(a.id))}
              </section>
            ))}
            {!look.key && words.length === 0 && (
              <section>
                <h3>Mouse wheel</h3>
                <div className="keyLine">
                  <span>
                    Ctrl and the wheel zooms
                    <small>{zoomsMusic(keys) ? "Along the music when it’s over a waveform or the studio’s tracks, and the window anywhere else." : "The window, wherever the mouse is. The wheel by itself zooms a waveform."}</small>
                  </span>
                  <Choice name="Ctrl and the wheel zooms" value={zoomsMusic(keys) ? "music" : "window"} all={[["window", "The window"], ["music", "The music"]] as const} onChange={(to) => onChange({ ...keys, music: to === "music" })} />
                </div>
              </section>
            )}
          </div>
          <aside className="keySide">
            {taken && <Taken id={taken.id} pressed={taken.key} others={usersOf(map, taken.id, taken.key)} onAnother={() => change(taken.id, taken.old)} onUse={() => give(taken.id, taken.old, taken.key)} />}
            <div className="keyCard">
              <h4>{mine === 0 ? "No changes yet" : `${plural(mine, "change")} of yours`}</h4>
              <p>{mine === 0 ? "Click any key to change it. Your changes stay when you pick another set." : "Changes stay when you pick another set. The orange keys are yours."}</p>
            </div>
            <div className="keyCard">
              <h4>Playing the pads</h4>
              <p>
                1 to 8 play the pads. While the sampler’s Keyboard switch is on, letters play them too, so hold <kbd>Shift</kbd> with a letter for its shortcut.
              </p>
            </div>
            <div className="keyCard">
              <h4>Always the same</h4>
              <p>
                <kbd>Esc</kbd>, <kbd>Tab</kbd> and <kbd>Enter</kbd> can’t be changed, so you can always get back. The song list, knobs and “Make a visual” keep their own keys too.
              </p>
            </div>
            {keys.set !== "groovebox" && (
              <p className="muted">
                These are {start.name}’s usual keys, for the things the Groovebox can do too. The Groovebox’s own fill the gaps. It isn’t made by or connected with the people who make {start.name}.
              </p>
            )}
          </aside>
        </div>
      </div>
      {naming && (
        <Naming
          title="Save my keys"
          label="Name"
          yes="Save"
          start={using?.name ?? "My keys"}
          text={(name) => (isTaken(name, saved) ? "You have one with that name, and this will take its place." : "It keeps the set you started from and all of your changes.")}
          onClose={() => setNaming(false)}
          onName={(name) => {
            const { saved: _, ...now } = keys;
            onChange({ ...keys, saved: keepNamed(saved, { ...now, name }) });
            say(`${name} is saved. It’s under “My keys”.`);
          }}
        />
      )}
    </section>
  );
}

const sortedOf = (mine: Keys["mine"]) => Object.entries(mine).sort(([a], [b]) => a.localeCompare(b));

/** Asks what to do about keys that already have a use. */
function Taken({ id, pressed, others, onAnother, onUse }: { id: ActionId; pressed: string; others: ActionId[]; onAnother: () => void; onUse: () => void }) {
  return (
    <div className="keyCard taken" role="alert">
      <h4>{written(pressed)} is taken</h4>
      <p>
        {others.length > 0 ? <>It’s for <b>{others.map(nameOf).join(" and ")}</b>.</> : "It plays a pad."} Use it for <b>{nameOf(id)}</b> instead?
      </p>
      <div>
        <button className="box" onClick={onAnother}>
          Choose another
        </button>
        <button className="box main" onClick={onUse}>
          Use it here
        </button>
      </div>
    </div>
  );
}

/** The line in Options that opens the page. */
export function KeysChoice({ keys, onOpen }: { keys: Keys; onOpen: () => void }) {
  const mine = Object.keys(keys.mine).length;
  return (
    <section>
      <h3>Keyboard shortcuts</h3>
      <div className="row">
        <span>
          {keys.set === PLAIN_KEYS.set ? "The Groovebox’s own keys" : `Keys like ${setOf(keys.set).name}`}
          <small>{mine > 0 ? `With ${plural(mine, "change")} of yours. ` : ""}Use the keys you know from Bitwig, Ableton Live, Reaper or Cubase, or choose your own.</small>
        </span>
        <button className="box" onClick={onOpen}>
          Change…
        </button>
      </div>
    </section>
  );
}
