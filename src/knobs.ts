// A plugin's own settings, as the pages of knobs that show on it in the rack. All a plugin gives us is a list of
// them, which can be five or a thousand, so this puts the ones that go together on a page of their own.

export type Knob = { id: number; name: string; /** How many steps it has after the first, or 0 if it goes smoothly. */ steps: number; /** What it's at in a new one, from 0 to 1. */ plain: number | null };
/** `pages` are up to eight that the plugin itself says go together. Most don't say. */
export type Knobs = { knobs: Knob[]; pages: { name: string; knobs: number[] }[] };
export type Reading = { knob: number; value: number; text: string };
export type Shows = { readings: Reading[]; choices: { knob: number; all: [number, string][] }[] };
/** What has happened to a plugin's knobs. `touched` was the last one to be turned in its own window, and with `anew` it has others now. */
export type Turned = { id: number; key: number; readings: Reading[]; touched: number | null; anew: boolean };

/** One on a page. `name` is short, as the page says the rest. */
export type Placed = { knob: Knob; name: string };
export type Part = { name: string; knobs: Placed[] };
export type Page = { name: string; parts: Part[] };

/** The page with those that the user chose. */
export const MINE = "My knobs";
const MAIN = "Main";
const REST = "General";

// ---- Their names ----

const SHORT = new Set(["VDF", "VDA", "VCF", "VCA", "VCO", "DCF", "DCA", "DCO", "EG", "LFO", "OSC", "IFX", "MFX", "FX", "EQ", "FM", "AM", "PWM", "HP", "LP", "BP", "HPF", "LPF", "MIDI", "CC", "BPM", "ADSR", "MW", "AT", "DJ"]);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Such as "Wet dry" for "wetDry" and "Track 1 VDF cutoff" for "TRACK1 VDF CUTOFF". Names that are fine stay as they are. */
export function tidyName(title: string): string {
  const spaced = title.replace(/[_\s]+/g, " ").trim();
  if (/[A-Z]{2}/.test(spaced) && !/[a-z]/.test(spaced)) {
    const words = spaced.replace(/\b([A-Z]{4,})(\d+)\b/g, "$1 $2").split(" ");
    return capital(words.map((w) => (SHORT.has(w) ? w : w.toLowerCase())).join(" "));
  }
  const apart = spaced.replace(/([a-z])([A-Z])/g, "$1 $2");
  if (apart === spaced && spaced === title.trim()) return capital(spaced);
  return capital(apart.split(" ").map((w) => (/^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(" "));
}
/** What a plugin says a knob is at, without a row of decimals. */
export function tidyText(text: string, value: number): string {
  const plain = text.replace(/[\u00a0\u202f\s]+/g, " ").trim();
  if (!plain) return `${Math.round(value * 100)}%`;
  return plain.replace(/\d+\.\d{3,}/g, (n) => String(Number(Number(n).toPrecision(3))));
}
/** Ones that are only there for a MIDI keyboard to reach, or for later. */
const isJunk = ({ name }: Knob) => /^(reserved|unused)\s*\d*$/i.test(name) || /^midi\b/i.test(name) || /^(ch(annel)?\s*\d+\s+)?(cc\s*#?\d+|program ?change|pitch ?bend|after ?touch)\b/i.test(name);
export const usable = (knobs: Knob[]) => knobs.filter((k) => !isJunk(k));

// ---- Which go together ----

type Group = { name: string; knobs: Placed[]; /** Such as "Filter" for "Filter 1". */ base: string };
const NUMBER = /^\d+$/;
/** The words that knobs which go together start with, up to a number if there's one near the start. */
function startOf(words: string[]): string[] {
  const n = words.slice(1, 4).findIndex((w) => NUMBER.test(w));
  return n >= 0 ? words.slice(0, n + 2) : words.length > 1 ? words.slice(0, 1) : [];
}
function groupsOf(knobs: Knob[]): Group[] {
  const all = knobs.map((knob) => {
    const name = tidyName(knob.name);
    const words = name.split(" ");
    return { knob, name, words, start: startOf(words) };
  });
  const many = () => {
    const counts = new Map<string, number>();
    for (const { start } of all) counts.set(start.join(" "), (counts.get(start.join(" ")) ?? 0) + 1);
    return counts;
  };
  // "Macro 1" to "Macro 4" are one group and not four.
  const alone = many();
  for (const k of all) if (NUMBER.test(k.start.at(-1) ?? "") && alone.get(k.start.join(" "))! < 2) k.start = k.start.slice(0, -1);
  const counts = many();
  const groups = new Map<string, Group>();
  for (const { knob, name, words, start } of all) {
    const own = start.length > 0 && counts.get(start.join(" "))! >= 3;
    const title = own ? start.join(" ") : REST;
    const rest = words.slice(start.length).join(" ");
    const group = groups.get(title) ?? { name: title, base: own && NUMBER.test(start.at(-1)!) ? start.slice(0, -1).join(" ") : title, knobs: [] };
    group.knobs.push({ knob, name: own && rest && !NUMBER.test(rest) ? capital(rest) : name });
    groups.set(title, group);
  }
  // A long row of the same, such as 64 modulations, isn't what anyone looks for first, and nor is what's left over.
  const list = [...groups.values()];
  const late = (g: Group) => (g.name === REST ? 1 : list.filter((o) => o.base === g.base).length > 12 ? 2 : 0);
  return list.map((g) => [g, late(g)] as const).sort((a, b) => a[1] - b[1]).map(([g]) => g);
}

const find = (group: Group | undefined, name: RegExp) => group?.knobs.find((k) => name.test(k.name));
const STAGES = [/^(.* )?attack( time)?$/i, /^(.* )?decay( time)?$/i, /^(.* )?sustain( level)?$/i, /^(.* )?release( time)?$/i];
/** The four that shape a note, if they're there: a compressor has an attack and a release too, but it isn't that. */
export function stagesOf(knobs: Placed[]): (Placed | undefined)[] | null {
  const all = STAGES.map((stage) => knobs.find((k) => stage.test(k.name)));
  return all[0] && all[3] && (all[1] || all[2]) ? all : null;
}
const IS_SHAPE = /\b(attack|hold|decay|sustain|release)\b/i;
const IS_OUT = /\b(level|volume|pan|mute|solo|send ?\d*|dry|wet|mix|output)\b/i;
/** The same, with those that match first, in the order of `wanted`. */
function firstOnes<T>(all: T[], nameOf: (one: T) => string, wanted: RegExp[]): T[] {
  const place = (one: T) => {
    const at = wanted.findIndex((w) => w.test(nameOf(one)));
    return at < 0 ? wanted.length : at;
  };
  return all.map((one) => [one, place(one)] as const).sort((a, b) => a[1] - b[1]).map(([one]) => one);
}
/** What's on a page, in parts if it's nearly a whole synth. */
export function partsOf(knobs: Placed[]): Part[] {
  const whole = [{ name: "", knobs }];
  if (!stagesOf(knobs)) return whole;
  const shape = knobs.filter((k) => IS_SHAPE.test(k.name));
  const out = knobs.filter((k) => !shape.includes(k) && IS_OUT.test(k.name));
  const sound = firstOnes(knobs.filter((k) => !shape.includes(k) && !out.includes(k)), (k) => k.name, [/\bcutoff$/i, /\bresonance$/i]);
  if (sound.length < 2) return whole;
  return [{ name: "Sound", knobs: sound }, { name: "Shape", knobs: shape }, { name: "Out", knobs: out }].filter((p) => p.knobs.length > 0);
}

/** The first things to reach for on a big synth, from all over it. */
function mainOf(groups: Group[]): Page | null {
  const macros = groups.find((g) => g.name === "Macro")?.knobs.slice(0, 4) ?? [];
  const filter = groups.find((g) => find(g, /^(.* )?cutoff$/i) && find(g, /^(.* )?resonance$/i));
  const shape = groups.find((g) => stagesOf(g.knobs));
  if (!filter || !shape || filter === shape) return null;
  const volume = groups.flatMap((g) => g.knobs).find((k) => /^((master|main|output) )?(volume|level|gain)$/i.test(tidyName(k.knob.name)));
  return {
    name: MAIN,
    parts: [
      { name: "Sound", knobs: [...macros, find(filter, /^(.* )?cutoff$/i)!, find(filter, /^(.* )?resonance$/i)!] },
      { name: "Shape", knobs: stagesOf(shape.knobs)!.filter((k) => !!k) },
      ...(volume ? [{ name: "Out", knobs: [volume] }] : []),
    ],
  };
}

const inPages = (name: string, knobs: Placed[], most: number): Page[] =>
  Array.from({ length: Math.ceil(knobs.length / most) }, (_, i) => ({ name: i === 0 ? name : `${name} (${i + 1})`, parts: partsOf(knobs.slice(i * most, (i + 1) * most)) }));

/** The pages of a plugin's knobs, with up to `most` on each. `mine` are the ones the user chose, if there are any. */
export function pagesOf({ knobs, pages }: Knobs, mine: number[] | undefined, most: number): Page[] {
  const all = usable(knobs);
  const of = new Map(all.map((knob) => [knob.id, { knob, name: tidyName(knob.name) }]));
  const some = (ids: number[]) => ids.flatMap((id) => of.get(id) ?? []);
  const chosen = inPages(MINE, some(mine ?? []), most).map((p) => ({ ...p, parts: [{ name: "", knobs: p.parts.flatMap((part) => part.knobs) }] }));
  const own = pages.map((p) => ({ name: p.name, parts: [{ name: "", knobs: some(p.knobs) }] })).filter((p) => p.parts[0].knobs.length > 0);
  if (all.length <= most) return named([...chosen, ...(all.length > 0 ? inPages("All", some(all.map((k) => k.id)), most) : [])]);
  const groups = groupsOf(all);
  const grouped = groups.filter((g) => g.name !== REST);
  const sorts = grouped.length > 1 && grouped.reduce((n, g) => n + g.knobs.length, 0) >= all.length * 0.6;
  if (!sorts) return named([...chosen, ...own, ...inPages("All", some(all.map((k) => k.id)), most)]);
  const main = own.length === 0 ? mainOf(groups) : null;
  return named([...chosen, ...own, ...(main ? [main] : []), ...(main ? firstOnes(groups, (g) => g.name, [/^osc(illator)?\b/i, /^filter\b/i, /^env(elope)?\b/i, /^lfo\b/i]) : groups).flatMap((g) => inPages(g.name, g.knobs, most))]);
}
/** Each has a name of its own, as it's known by that. */
function named(pages: Page[]): Page[] {
  const used = new Set<string>();
  return pages.map((p) => {
    let name = p.name;
    for (let n = 2; used.has(name); n++) name = `${p.name} (${n})`;
    used.add(name);
    return name === p.name ? p : { ...p, name };
  });
}

/** Knobs in two rows, and how many of the first are big: there's room for that when there are only a few. */
export const rowsOf = (count: number) => (count <= 3 ? { across: count, big: count } : { across: Math.ceil(count / 2), big: count <= 6 ? Math.ceil(count / 2) : 0 });

/** Which of the sixteen colours a plugin has, which is always the same one. */
export function toneFor(name: string, tones = 16): number {
  let n = 7;
  for (const c of name) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  return n % tones;
}

const NUMBERS = /^[+\-−]?\d+([.,]\d+)?\s*[a-z%°]{0,4}$/i;
const YES_NO = /^(off|on|no|yes|false|true|disabled?|enabled?)$/i;
/** Whether it's best as a knob, a list to choose from, or a switch, going by the words for what it can be. */
export function kindOf(knob: Knob, words: string[] | undefined): "knob" | "list" | "switch" {
  if (!words || words.length < 2 || knob.steps < 1) return "knob";
  if (words.length === 2 && words.every((w) => YES_NO.test(w.trim()))) return "switch";
  return words.length > 40 || words.every((w) => NUMBERS.test(w.trim())) ? "knob" : "list";
}
/** The nearest place that it can be at. */
export const snapped = ({ steps }: Pick<Knob, "steps">, value: number) => {
  const to = Math.max(0, Math.min(1, value));
  return steps > 0 ? Math.round(to * steps) / steps : to;
};
/** Whether it goes both ways from its middle, as a balance does. */
export const fromMiddle = ({ plain, steps }: Pick<Knob, "plain" | "steps">) => steps === 0 && plain !== null && Math.abs(plain - 0.5) < 0.005;
