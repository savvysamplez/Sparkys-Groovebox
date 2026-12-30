// Everything that can have a key, the sets of keys to start from, and how the user's own go on top.
// A new action starts with a line here. shortcuts.ts listens for them, and the Options page is where they're changed.

/** Where a key works. "all" is every area of the player, and the visuals have a window of their own. */
export type Place = "all" | "decks" | "studio" | "sampler" | "visuals";

const EVERY: Place[] = ["all", "visuals"];
const BOTH: Place[] = ["studio", "sampler"];

/** The lines for one of the DJ decks. */
const deck = <N extends 1 | 2>(n: N) =>
  ({
    [`play${n}`]: { name: `Play deck ${n}`, in: ["decks"] },
    [`cue${n}`]: { name: `Cue deck ${n}`, in: ["decks"] },
    [`sync${n}`]: { name: `Sync deck ${n}`, in: ["decks"] },
    [`lock${n}`]: { name: `Key lock on deck ${n}`, in: ["decks"] },
    [`loop${n}`]: { name: `Loop on deck ${n}`, in: ["decks"] },
    [`half${n}`]: { name: `Halve the loop on deck ${n}`, in: ["decks"] },
    [`double${n}`]: { name: `Double the loop on deck ${n}`, in: ["decks"] },
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`hot${n}${i}`, { name: `Hot cue ${i} on deck ${n}`, in: ["decks"] }])),
  }) as Record<DeckKey<N>, Line>;
type DeckKey<N extends 1 | 2> = `${"play" | "cue" | "sync" | "lock" | "loop" | "half" | "double"}${N}` | `hot${N}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;

/** `keys` are the Groovebox's own, and `held` is for what goes on while the key is held down. */
type Line = { name: string; in: Place[]; keys?: string[]; held?: boolean };

const LINES = {
  play: { name: "Play or stop", in: EVERY, keys: ["Space"] },
  grab: { name: "Grab", in: ["all"] },
  apps: { name: "Other apps on or off", in: ["all"] },
  mixNow: { name: "Mix into the next song", in: ["all"] },
  skip: { name: "Skip to the next song", in: ["all"] },
  silence: { name: "Mute everything", in: ["all"] },
  search: { name: "Search your songs", in: ["all"], keys: ["Ctrl+F"] },
  songs: { name: "Go to your songs", in: ["all"] },
  studio: { name: "Go to the studio", in: ["all"] },
  sampler: { name: "Go to the sampler", in: ["all"] },
  bands: { name: "Eighteen-band equaliser", in: ["all"] },
  effects: { name: "Effects", in: ["all"] },
  visuals: { name: "Visuals", in: ["all"] },
  library: { name: "Show or fold away the library", in: ["all"] },
  queue: { name: "Show or fold away the queue", in: ["all"] },
  options: { name: "Options", in: ["all"] },
  shortcuts: { name: "Keyboard shortcuts", in: ["all"] },
  bigger: { name: "Make the window’s contents bigger", in: EVERY, keys: ["Ctrl++"], held: true },
  smaller: { name: "Make the window’s contents smaller", in: EVERY, keys: ["Ctrl+-"], held: true },
  usual: { name: "Back to the usual size", in: EVERY, keys: ["Ctrl+0"] },

  ...deck(1),
  ...deck(2),

  undo: { name: "Undo", in: BOTH, keys: ["Ctrl+Z"], held: true },
  save: { name: "Save", in: BOTH, keys: ["Ctrl+S"] },
  loop: { name: "Loop on or off", in: BOTH },
  snap: { name: "Snap on or off", in: BOTH },
  finer: { name: "Finer grid", in: BOTH },
  wider: { name: "Wider grid", in: BOTH },
  left: { name: "Move left", in: BOTH, keys: ["Left"], held: true },
  right: { name: "Move right", in: BOTH, keys: ["Right"], held: true },
  leftSlow: { name: "Move left slowly", in: BOTH, keys: ["Shift+Left"], held: true },
  rightSlow: { name: "Move right slowly", in: BOTH, keys: ["Shift+Right"], held: true },
  leftSlower: { name: "Move left very slowly", in: BOTH, keys: ["Ctrl+Left"], held: true },
  rightSlower: { name: "Move right very slowly", in: BOTH, keys: ["Ctrl+Right"], held: true },
  zoomIn: { name: "Zoom in along the music", in: BOTH, held: true },
  zoomOut: { name: "Zoom out along the music", in: BOTH, held: true },
  zoomAll: { name: "Show all of it", in: BOTH },

  up: { name: "Move up a track", in: ["studio"], keys: ["Up"], held: true },
  down: { name: "Move down a track", in: ["studio"], keys: ["Down"], held: true },
  redo: { name: "Redo", in: ["studio"], keys: ["Ctrl+Y", "Ctrl+Shift+Z"], held: true },
  cutOut: { name: "Cut", in: ["studio"], keys: ["Ctrl+X"] },
  copy: { name: "Copy", in: ["studio"], keys: ["Ctrl+C"] },
  paste: { name: "Paste", in: ["studio"], keys: ["Ctrl+V"] },
  pickAll: { name: "Pick all of them", in: ["studio"], keys: ["Ctrl+A"] },
  split: { name: "Split it in two", in: ["studio"], keys: ["Ctrl+E"] },
  again: { name: "Another one after it", in: ["studio"], keys: ["Ctrl+D"], held: true },
  remove: { name: "Take it off", in: ["studio"], keys: ["Delete"] },
  follow: { name: "Follow the tempo", in: ["studio"] },
  edit: { name: "Open it in the sampler", in: ["studio"] },
  muteTrack: { name: "Mute the track", in: ["studio"] },
  addTrack: { name: "Add a track", in: ["studio"] },
  taller: { name: "Make tracks taller", in: ["studio"], keys: ["Alt++"], held: true },
  shorter: { name: "Make tracks shorter", in: ["studio"], keys: ["Alt+-"], held: true },
  group: { name: "Put tracks in a group", in: ["studio"], keys: ["Ctrl+G"] },
  ungroup: { name: "Take a group apart", in: ["studio"], keys: ["Ctrl+Shift+G"] },
  soloTrack: { name: "Solo the track", in: ["studio"] },
  mixer: { name: "Show or put away the mixer", in: ["studio"], keys: ["Ctrl+M"] },
  transport: { name: "Show or put away the transport", in: ["studio"] },
  master: { name: "Show or put away the master", in: ["studio"] },
  inserts: { name: "Show or put away a track’s rack", in: ["studio"] },
  metronome: { name: "Metronome on or off", in: ["studio"] },
  synthKeys: { name: "The computer’s keys play notes, on or off", in: ["studio"] },
  begin: { name: "Go back to the start", in: ["studio"] },
  fresh: { name: "New", in: ["studio"], keys: ["Ctrl+N"] },
  open: { name: "Open", in: ["studio"], keys: ["Ctrl+O"] },
  finish: { name: "Finish", in: ["studio"] },

  cut: { name: "Cut here", in: ["sampler"] },
  reverse: { name: "Reverse", in: ["sampler"] },
  fill: { name: "Fill pads", in: ["sampler"] },
  letters: { name: "Letters play the pads, on or off", in: ["sampler"] },
  bank: { name: "Keys 1 to 8 play the other bank", in: ["sampler"] },

  full: { name: "Full screen", in: ["visuals"], keys: ["F11", "F"] },
  next: { name: "Next visual", in: ["visuals"], keys: ["N", "Right"] },
  menu: { name: "The visuals’ options", in: ["visuals"], keys: ["F2"] },
} satisfies Record<string, Line>;

export type ActionId = keyof typeof LINES;
export type Action = Line & { id: ActionId };
export const ACTIONS: Action[] = (Object.keys(LINES) as ActionId[]).map((id) => ({ id, ...LINES[id] }));
export const worksIn = (id: ActionId, place: Place) => (LINES[id] as Line).in.includes(place);
export const nameOf = (id: ActionId) => LINES[id].name;
export const isHeld = (id: ActionId) => !!(LINES[id] as Line).held;

/** How they're put together in the list. */
export const GROUPS: { name: string; in: Place[] }[] = [
  { name: "Everywhere", in: ["all"] },
  { name: "DJ decks", in: ["decks"] },
  { name: "Studio and sampler", in: BOTH },
  { name: "Studio", in: ["studio"] },
  { name: "Sampler", in: ["sampler"] },
  { name: "Visuals", in: ["visuals"] },
];
/** Those in both the player and the visuals are with the player's. */
export const inGroup = (group: Place[]) => ACTIONS.filter((a) => (a.in === EVERY ? group[0] === "all" : a.in.join() === group.join()));

type Bound = Partial<Record<ActionId, string[]>>;
export type SetId = "groovebox" | "bitwig" | "ableton" | "reaper" | "cubase";
/** `music` is whether Ctrl and the wheel zooms along a waveform it's over, and not the window. */
type Start = { id: SetId; name: string; keys: Bound; music?: boolean };

/** What to start from. These are only the keys that the makers list themselves (docs/daw-keys has where each
 * came from). The Groovebox's own fill in, where they aren't used for something else. */
export const SETS: Start[] = [
  { id: "groovebox", name: "Groovebox", keys: {} },
  {
    id: "bitwig", name: "Bitwig",
    keys: {
      play: ["Space", "P"], again: ["Ctrl+D"], loop: ["Shift+L"], snap: ["S"], finer: ["."], wider: [","],
      left: ["Left", "Alt+Left"], right: ["Right", "Alt+Right"], leftSlow: ["Shift+Left", "Alt+Shift+Left"], rightSlow: ["Shift+Right", "Alt+Shift+Right"],
      cut: ["Ctrl+E"], split: ["Ctrl+E"], muteTrack: ["Shift+M"], soloTrack: ["Shift+S"], zoomIn: ["+"], zoomOut: ["-"], letters: ["Caps Lock"], synthKeys: ["Caps Lock"],
    },
  },
  {
    id: "ableton", name: "Ableton Live", music: true,
    keys: {
      play: ["Space"], grab: ["F9"], search: ["Ctrl+F"], options: ["Ctrl+,"], library: ["Ctrl+Alt+B"], mixer: ["Ctrl+Alt+M"], soloTrack: ["S"], effects: ["Ctrl+Alt+L"],
      bigger: ["Ctrl++"], smaller: ["Ctrl+-"], undo: ["Ctrl+Z"], save: ["Ctrl+S"], fresh: ["Ctrl+N"], open: ["Ctrl+O"], finish: ["Ctrl+Shift+R"],
      again: ["Ctrl+D"], remove: ["Delete"], loop: ["Ctrl+L"], snap: ["Ctrl+4"], finer: ["Ctrl+1"], wider: ["Ctrl+2"],
      left: ["Left"], right: ["Right"], leftSlow: ["Alt+Left"], rightSlow: ["Alt+Right"], begin: ["Home"],
      redo: ["Ctrl+Y"], cutOut: ["Ctrl+X"], copy: ["Ctrl+C"], paste: ["Ctrl+V"], split: ["Ctrl+E"],
      cut: ["Ctrl+E"], reverse: ["R"], muteTrack: ["0"], addTrack: ["Ctrl+T"], zoomIn: ["+"], zoomOut: ["-"], zoomAll: ["W"], letters: ["M"], full: ["F11"], // not for the studio's notes, as M is one of them
    },
  },
  {
    id: "reaper", name: "Reaper",
    keys: {
      play: ["Space"], grab: ["Ctrl+R"], options: ["Ctrl+P"], shortcuts: ["?"], library: ["Ctrl+Alt+X"], mixer: ["Ctrl+M"], effects: ["Shift+F"],
      undo: ["Ctrl+Z"], save: ["Ctrl+S"], fresh: ["Ctrl+N"], open: ["Ctrl+O"], finish: ["Ctrl+Alt+R"],
      again: ["Ctrl+D"], remove: ["Delete"], loop: ["R"], snap: ["Alt+S"],
      left: ["Numpad 4"], right: ["Numpad 6"], up: ["Numpad 8"], down: ["Numpad 2"], begin: ["Home", "W"],
      redo: ["Ctrl+Shift+Z"], cutOut: ["Ctrl+X"], copy: ["Ctrl+C"], paste: ["Ctrl+V"], split: ["S"],
      cut: ["S"], muteTrack: ["Alt+M"], addTrack: ["Ctrl+T"], zoomIn: ["+", "Up"], zoomOut: ["-", "Down"], zoomAll: ["Ctrl+Page Down"], letters: ["Alt+B"], synthKeys: ["Alt+B"], full: ["F11"],
    },
  },
  {
    id: "cubase", name: "Cubase", music: true,
    keys: {
      play: ["Space"], grab: ["Numpad *"], search: ["Ctrl+F"], library: ["F5"], mixer: ["F3"], soloTrack: ["S"], effects: ["F11"],
      undo: ["Ctrl+Z"], save: ["Ctrl+S"], fresh: ["Ctrl+N"], open: ["Ctrl+O"],
      again: ["Ctrl+D"], remove: ["Delete", "Backspace"], loop: ["Numpad /"], snap: ["J"],
      left: ["Ctrl+Left"], right: ["Ctrl+Right"], begin: ["Numpad ."],
      redo: ["Ctrl+Shift+Z"], cutOut: ["Ctrl+X"], copy: ["Ctrl+C"], paste: ["Ctrl+V"], split: ["Alt+X"],
      cut: ["Alt+X"], muteTrack: ["M"], addTrack: ["T"], zoomIn: ["H"], zoomOut: ["G"], zoomAll: ["Shift+F"], letters: ["Alt+K"], synthKeys: ["Alt+K"],
    },
  },
];

/** What the user has chosen. `mine` goes on top of the set, and an empty list there means no key at all. */
export type Chosen = { set: SetId; mine: Bound; music?: boolean };
export type Keys = Chosen & { saved?: (Chosen & { name: string })[] };
export const PLAIN_KEYS: Keys = { set: "groovebox", mine: {} };

export const setOf = (id: SetId) => SETS.find((s) => s.id === id) ?? SETS[0];
export const zoomsMusic = (keys: Chosen) => keys.music ?? !!setOf(keys.set).music;

function checkedOne(from: unknown): Chosen {
  const { set, mine, music } = (from ?? {}) as Partial<Chosen>;
  const good = Object.entries(mine ?? {}).filter(([id, keys]) => Object.hasOwn(LINES, id) && Array.isArray(keys) && keys.every((k) => typeof k === "string"));
  return { set: setOf(set as SetId).id, mine: Object.fromEntries(good), ...(typeof music === "boolean" && { music }) };
}
/** Makes sure of what was in the settings, which another version may have written. */
export function checkedKeys(from: unknown): Keys {
  const saved = (from as Keys | undefined)?.saved;
  return { ...checkedOne(from), ...(Array.isArray(saved) && { saved: saved.filter((s) => typeof s?.name === "string").map((s) => ({ ...checkedOne(s), name: s.name })) }) };
}

/** Whether both can be reached at once, so they can't have the same key. */
export const meet = (a: ActionId, b: ActionId) => {
  const [here, there]: Place[][] = [LINES[a].in, LINES[b].in];
  // The decks can be worked with any page showing.
  const everywhere = (p: Place) => p === "all" || p === "decks";
  return here.some((p) => there.some((q) => p === q || (everywhere(p) && q !== "visuals") || (everywhere(q) && p !== "visuals")));
};

/** `lost` is what took a key that the set has for something. */
export type KeyMap = { of: Record<ActionId, string[]>; lost: Partial<Record<ActionId, ActionId>> };

/** The keys everything really has: the user's own first, then the set's, and then the Groovebox's where they're free. */
export function keyMap({ set, mine }: Chosen): KeyMap {
  const of = Object.fromEntries(ACTIONS.map(({ id }) => [id, [...(mine[id] ?? [])]])) as KeyMap["of"];
  const lost: KeyMap["lost"] = {};
  const theirs = setOf(set).keys;
  for (const give of [(a: Action) => theirs[a.id], (a: Action) => a.keys]) {
    for (const action of ACTIONS) {
      if (mine[action.id]) continue;
      for (const key of give(action) ?? []) {
        if (of[action.id].includes(key)) continue;
        const taker = ACTIONS.find((other) => of[other.id].includes(key) && meet(other.id, action.id));
        if (!taker) of[action.id].push(key);
        else if (mine[taker.id]) lost[action.id] = taker.id;
      }
    }
  }
  return { of, lost };
}

/** What else has this key where the action works. */
export const usersOf = (map: KeyMap, id: ActionId, key: string) => ACTIONS.filter((a) => a.id !== id && map.of[a.id].includes(key) && meet(a.id, id)).map((a) => a.id);

const alike = (a: string[], b: string[]) => a.length === b.length && a.every((key) => b.includes(key));
/** Gives an action these keys and no others, and takes them from whatever had them. */
export function bind(keys: Keys, id: ActionId, wanted: string[]): Keys {
  const mine: Bound = { ...keys.mine };
  delete mine[id];
  for (const other of Object.keys(mine) as ActionId[]) if (meet(other, id)) mine[other] = mine[other]!.filter((key) => !wanted.includes(key));
  const without = { ...keys, mine };
  // If that's what it has anyway, it isn't a change.
  return alike(keyMap(without).of[id], wanted) ? without : { ...keys, mine: { ...mine, [id]: wanted } };
}
export function putBack(keys: Keys, id: ActionId): Keys {
  const { [id]: _, ...mine } = keys.mine;
  return { ...keys, mine };
}

const HOLDS = ["Ctrl", "Alt", "Shift"];
/** "Ctrl++" is Ctrl and +, so it can't just be split. */
export function partsOf(key: string): string[] {
  const parts: string[] = [];
  for (const hold of HOLDS) {
    if (!key.startsWith(`${hold}+`)) continue;
    parts.push(hold);
    key = key.slice(hold.length + 1);
  }
  return [...parts, key];
}

/** The part of a key press that says what was pressed. */
export type Press = { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; isComposing?: boolean; getModifierState?: (name: string) => boolean };

const NAMES: Record<string, string> = {
  " ": "Space", ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", PageUp: "Page Up", PageDown: "Page Down", Escape: "Esc", CapsLock: "Caps Lock",
  Delete: "Delete", Backspace: "Backspace", Insert: "Insert", Home: "Home", End: "End", Enter: "Enter", Tab: "Tab",
};
const PAD: Record<string, string> = { Add: "+", Subtract: "-", Multiply: "*", Divide: "/", Decimal: "." };

/** What a key press is called, or `null` if it can't be a shortcut, as when it's only Shift. */
export function keyName(e: Press): string | null {
  if (e.metaKey || e.isComposing) return null;
  // Ctrl and Alt together are the same as Alt Gr, which is how some keyboards write a sign.
  const both = !!e.getModifierState?.("AltGraph");
  let shift = e.shiftKey;
  const onPad = /^Numpad(.+)$/.exec(e.code)?.[1];
  let name: string | undefined;
  if (onPad && (e.key.length === 1 || e.key === "Enter")) name = `Numpad ${PAD[onPad] ?? onPad}`; // with Num Lock off they're arrows
  else if (/^Digit\d$/.test(e.code)) name = e.code[5];
  else if (e.key.length === 1 && e.key !== " ") {
    if (/^[a-z]$/i.test(e.key)) name = e.key.toUpperCase();
    else if (/^Key[A-Z]$/.test(e.code)) name = e.code[3];
    else {
      name = { "=": "+", _: "-" }[e.key] ?? e.key;
      shift = false; // it's part of writing the sign
    }
  } else name = /^F\d+$/.test(e.key) ? e.key : NAMES[e.key];
  if (!name) return null;
  return [(e.ctrlKey || both) && "Ctrl", (e.altKey || both) && "Alt", shift && "Shift", name].filter(Boolean).join("+");
}

/** Keys that always do the same, so nobody can shut themselves out. */
export const isFixed = (key: string) => /^(Shift\+)?(Esc|Tab|Enter|Numpad Enter)$|^Alt\+F4$/.test(key);
/** Keys that play a pad, unless they're given something else to do. */
export const isPad = (key: string) => /^(Numpad )?[1-8]$/.test(key);

/** What a key does in these places. While `letters` play the pads, a letter needs Shift too. */
export function actionFor(map: KeyMap, key: string, places: Place[], letters = false): ActionId | null {
  if (letters && /^[A-Z]$/.test(key)) return null;
  const names = [key];
  if (letters && /^Shift\+[A-Z]$/.test(key)) names.push(key.slice(6));
  if (key.includes("Numpad ")) names.push(key.replace("Numpad ", "")); // which does what the usual key does
  for (const name of names) {
    const found = ACTIONS.find((a) => a.in.some((p) => places.includes(p)) && map.of[a.id].includes(name));
    if (found) return found.id;
  }
  return null;
}
