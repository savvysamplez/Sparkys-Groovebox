// The areas of the window, and the layouts that are suggested. A new area starts with a line here.

import type { Layout, Sizes } from "./engine";
import { PLANS, type Look } from "./look.ts";

export type Area = "decks" | "booth" | "lists" | "eq" | "turntables" | "songs" | "online" | "sampler" | "studio" | "bands" | "effects" | "options" | "shortcuts" | "queue";
export type Panel = "left" | "right";
/** What's showing in the middle. `null` is the songs. */
export type Page = "online" | "sampler" | "studio" | "bands" | "effects" | "options" | "shortcuts" | null;

/** `grows` if it can have the window to itself, and `panel` is the side it's in, which can be folded away.
 * `pops` if it can have a window of its own, which needs a line in `AREAS` in main.rs and in capabilities/areas.json too. */
export const AREAS: Record<Area, { grows?: boolean; panel?: Panel; pops?: boolean }> = {
  decks: {},
  /** The DJ decks, in place of the strip at the top. */
  booth: { grows: true },
  lists: { panel: "left" },
  eq: { panel: "left", grows: true },
  turntables: { grows: true },
  songs: { grows: true },
  online: {},
  sampler: { grows: true, pops: true },
  studio: { grows: true, pops: true },
  /** The eighteen-band equaliser. */
  bands: { grows: true, pops: true },
  /** The user's own plugins. */
  effects: { grows: true, pops: true },
  options: {},
  /** Where the keys are chosen. */
  shortcuts: {},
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
  { name: "Making a groove", page: "studio", turntables: false, folded: ["left", "right"], sizes: {} },
  { name: "Three screens", page: "studio", big: "studio", turntables: false, sizes: {}, out: ["sampler"], visuals: true },
  { name: "Shaping the sound", page: "bands", turntables: false, folded: ["right"], sizes: {} },
  { name: "Just listening", page: null, turntables: true, big: "turntables", folded: [], sizes: {} },
];

/** Each fills the window with the sampler. The waveform goes back to the height that suits it. */
export const SAMPLERS: SavedLayout[] = PLANS.map(({ plan, name }) => ({ name, page: "sampler", big: "sampler", sizes: { bigWave: undefined }, look: { plan, small: false, shelf: undefined, pad: undefined } }));

/** How things are now, to be put back later. */
export const saveAs = (name: string, { page, turntables, big, folded }: Showing, sizes: Sizes, look?: Look, windows?: { out: Area[]; visuals: boolean }): SavedLayout => ({
  name, page, turntables, ...(big && { big }), folded, sizes, ...((page === "sampler" || windows?.out.includes("sampler")) && look && { look }), ...windows,
});

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const isTaken = (name: string, all: { name: string }[]) => all.some((one) => same(one.name, name));
/** Puts one with the user's others, in place of any with the same name. */
export const keepNamed = <T extends { name: string }>(all: T[], one: T) =>
  isTaken(one.name, all) ? all.map((other) => (same(other.name, one.name) ? one : other)) : [...all, one];

export const fold = (folded: Panel[], panel: Panel) => (folded.includes(panel) ? folded.filter((p) => p !== panel) : [...folded, panel]);
