// The areas of the window, and the layouts that are suggested. A new area starts with a line here.

import type { Layout, Sizes } from "./engine";
import type { PanelArea } from "./desk";
import { PLANS, type Look } from "./look.ts";

export type Area = "decks" | "booth" | "lists" | "eq" | "turntables" | "songs" | "online" | "sampler" | "studio" | "bands" | "effects" | "options" | "queue" | PanelArea;
export type Panel = "left" | "right";
/** What's showing in the middle. `null` is the songs. */
export type Page = "online" | "sampler" | "studio" | "bands" | "effects" | "options" | null;

/** `apart` if it's always in a window of its own, and never in the main one, which is the DJ's.
 * `grows` if it can have the window to itself, and `panel` is the side it's in, which can be folded away.
 * `within` if it's a panel of an area that's a window itself. It's docked in there, or in a window of its own.
 * `pops` if it can have a window of its own, which needs a line in `AREAS` in main.rs and in capabilities/areas.json too. */
export const AREAS: Record<Area, { apart?: boolean; within?: Area; grows?: boolean; panel?: Panel; pops?: boolean }> = {
  decks: {},
  /** The DJ decks, in place of the strip at the top. */
  booth: { grows: true },
  lists: { panel: "left" },
  eq: { panel: "left", grows: true },
  turntables: { grows: true },
  songs: { grows: true },
  online: {},
  sampler: { apart: true, pops: true },
  studio: { apart: true, pops: true },
  mixer: { apart: true, within: "studio", pops: true },
  transport: { apart: true, within: "studio", pops: true },
  /** Only the master, which is in the mixer as well. */
  master: { apart: true, within: "studio", pops: true },
  /** The user's own plugins on a track or a group. */
  inserts: { apart: true, within: "studio", pops: true },
  /** The eighteen-band equaliser. */
  bands: { grows: true, pops: true },
  /** The user's own plugins, which open from the mixer. */
  effects: { apart: true, pops: true },
  options: {},
  queue: { panel: "right", grows: true, pops: true },
};

export const PLAIN: Layout = { sizes: {}, folded: [] };
export const areaOf = (page: Page): Area => page ?? "songs";
/** The area that a window is for, if it's one of those. */
export const areaFor = (label: string): Area | null => (Object.hasOwn(AREAS, label) && AREAS[label as Area].pops ? (label as Area) : null);
/** What shows an area in the middle. The queue isn't one of those. */
export const pageOf = (area: Area): Page => (area === "songs" || AREAS[area].panel ? null : (area as Page));

/** Everything that decides which areas can be seen. */
export type Showing = { page: Page; turntables: boolean; folded: Panel[]; big: Area | null; dj?: boolean };

export function isShowing(area: Area, { page, turntables, folded, dj }: Omit<Showing, "big">): boolean {
  const { panel } = AREAS[area];
  if (panel) return !folded.includes(panel);
  if (area === "decks") return true;
  if (area === "booth") return !!dj;
  if (area === "turntables") return turntables && page !== "online";
  return areaOf(page) === area;
}

/** Which area really has the window to itself, and which one the keys work, now that others may have gone. */
export function settle(active: Area, showing: Showing): { big: Area | null; active: Area } {
  const big = showing.big && isShowing(showing.big, showing) ? showing.big : null;
  // The buttons at the top belong to the decks, so those can always be worked.
  const there = active === "decks" || (big ? active === big : isShowing(active, showing));
  return { big, active: there ? active : "decks" };
}

/** `look` is how the sampler looks, if it was showing. */
export type SavedLayout = { name: string; page: Page; turntables?: boolean; big?: Area; folded?: Panel[]; sizes: Sizes; look?: Partial<Look>; /** The areas with a window of their own. If it isn't said, those stay as they are. */ out?: Area[]; /** Opens the visuals too. */ visuals?: boolean };

/** What isn't said is left as the user has it. */
export const SUGGESTIONS: SavedLayout[] = [
  { name: "Mixing", page: null, turntables: true, folded: ["left"], sizes: { turntables: 340 } },
  { name: "Finding songs", page: null, turntables: false, folded: ["right"], sizes: {} },
  { name: "Making a groove", page: "studio", sizes: {} },
  { name: "Three screens", page: null, sizes: {}, out: ["sampler", "studio"] },
  { name: "Shaping the sound", page: "bands", turntables: false, folded: ["right"], sizes: {} },
  { name: "Just listening", page: null, turntables: true, big: "turntables", folded: [], sizes: {} },
];

/** Each opens the sampler. The waveform goes back to the height that suits it. */
export const SAMPLERS: SavedLayout[] = PLANS.map(({ plan, name }) => ({ name, page: "sampler", sizes: { bigWave: undefined }, look: { plan, shelf: undefined, pad: undefined } }));

/** What a layout does to the windows. One that has the sampler or the studio in the main window, as older ones
 * can, opens that instead. `out` is every area that's to have a window of its own, if it says. */
export function windowsOf({ page, big, out }: SavedLayout): { page: Page; big: Area | null; out?: Area[]; opens: Area | null } {
  // Shortcuts had a page of its own once, and a layout may have kept it.
  const area = Object.hasOwn(AREAS, areaOf(page)) ? areaOf(page) : "songs";
  const opens = AREAS[area].apart ? area : null;
  return {
    page: opens ? null : pageOf(area),
    big: big && Object.hasOwn(AREAS, big) && !AREAS[big].apart ? big : null,
    ...(out && { out: [...new Set(opens ? [...out, opens] : out)] }),
    opens,
  };
}

/** How things are now, to be put back later. */
export const saveAs = (name: string, { page, turntables, big, folded }: Showing, sizes: Sizes, look?: Look, windows?: { out: Area[]; visuals: boolean }): SavedLayout => ({
  name, page, turntables, ...(big && { big }), folded, sizes, ...(windows?.out.includes("sampler") && look && { look }), ...windows,
});

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const isTaken = (name: string, all: { name: string }[]) => all.some((one) => same(one.name, name));
/** Puts one with the user's others, in place of any with the same name. */
export const keepNamed = <T extends { name: string }>(all: T[], one: T) =>
  isTaken(one.name, all) ? all.map((other) => (same(other.name, one.name) ? one : other)) : [...all, one];

export const fold = (folded: Panel[], panel: Panel) => (folded.includes(panel) ? folded.filter((p) => p !== panel) : [...folded, panel]);
