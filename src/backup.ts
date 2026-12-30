// Every option in one file, to keep safe or take to another PC. Songs, lists and saved work aren't in it.

import type { Sound, Switches, View } from "./engine";
import { checked } from "./theme.ts";

/** What goes in it, and what kind of thing each is. The rest of the view belongs to this PC or its songs. */
const KINDS = {
  shortest: 0, stay: 0, grab: 0, names: true, turntables: true, arm: true, edges: true, padKeys: true, reach: "", snap: "", grid: "",
  sifts: [], sites: [], layouts: [], presets: [], layout: {}, plugins: {}, sampler: {}, writing: {}, keys: {}, theme: {}, set: {},
} as const satisfies Partial<Record<keyof View, unknown>>;
type Tone = Pick<Sound, "eq" | "bands" | "many">;
export type Backup = { view: Partial<View>; switches: Partial<Switches>; sound: Partial<Tone> };

const kind = (x: unknown) => (Array.isArray(x) ? "list" : x === null ? "null" : typeof x);
const object = (x: unknown): Record<string, unknown> => (kind(x) === "object" ? (x as Record<string, unknown>) : {});
/** Only the ones that are the same kind of thing as in `like`. */
const alike = (from: unknown, like: object) => Object.fromEntries(Object.entries(object(from)).filter(([name, value]) => Object.hasOwn(like, name) && kind(value) === kind((like as Record<string, unknown>)[name])));

export function toText(view: View, { afterList: _, ...switches }: Switches, { eq, bands, many }: Sound) {
  return JSON.stringify({ groovebox: "settings", view: alike(view, KINDS), switches, sound: { eq, bands, many } }, null, 2);
}

/** What's in a file, without anything that isn't as it should be. It's `null` if it's some other kind of file. */
export function fromText(text: string, plain: Switches): Backup | null {
  let all: Record<string, unknown>;
  try {
    all = object(JSON.parse(text));
  } catch {
    return null;
  }
  if (all.groovebox !== "settings") return null;
  const view = alike(all.view, KINDS) as Partial<View>;
  const layout = object(view.layout);
  if (kind(layout.sizes) !== "object" || kind(layout.folded) !== "list") delete view.layout;
  const theme = checked(view.theme);
  if (theme) view.theme = theme;
  else delete view.theme;
  const writing = object(view.writing);
  if (typeof writing.own !== "boolean" || typeof writing.grow !== "number" || typeof writing.size !== "number") delete view.writing;
  for (const list of ["sifts", "sites", "layouts", "presets"] as const) if (view[list]?.some((one) => typeof object(one).name !== "string")) delete view[list];
  const { afterList: _, ...like } = plain;
  const switches = alike(all.switches, like) as Partial<Switches>;
  if (!["auto", "plain", "backToBack"].includes(switches.style ?? "auto")) delete switches.style;
  // Going on to a list needs that list, which may not be here.
  if (!["same", "stop"].includes(switches.after ?? "same")) delete switches.after;
  const tone = alike(all.sound, { eq: [], bands: [], many: true }) as Partial<Tone>;
  const gains = (list: number[] | undefined, count: number) => list?.length === count && list.every((x) => typeof x === "number" && Math.abs(x) <= 24);
  if (!gains(tone.eq, 5)) delete tone.eq;
  if (!gains(tone.bands, 18)) delete tone.bands;
  return { view, switches, sound: tone };
}
