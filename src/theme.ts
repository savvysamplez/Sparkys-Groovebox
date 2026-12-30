// The themes. A theme is only a few choices, and every colour in the app is worked out from them here.
// The first one, Groovebox, is also written out at the top of styles.css, and a test keeps the two the same.

import { SIXTEEN } from "./look.ts";

/** The colours that can be chosen one by one, under Every colour. */
export const PARTS = [
  ["panel", "Panels"], ["ink", "Writing"], ["quiet", "Quiet writing"],
  ["line", "Edges"], ["button", "Buttons"], ["wave", "Sound waves"],
  ["head", "Playhead"], ["danger", "Delete"], ["meter", "Sound meter"],
] as const;
export type Part = (typeof PARTS)[number][0];

export type Theme = {
  name: string;
  /** What everything lies on, what's playing and chosen, and what's next and switched on. */
  ground: string;
  main: string;
  second: string;
  /** These three go from 0 to 1. */
  contrast: number;
  colour: number;
  corners: number;
  /** Picked by hand to suit the background, so they're dropped when that changes. */
  suited?: { panel: string; ink: string; quiet: string };
  /** What the user chose under Every colour. */
  every?: Partial<Record<Part, string>>;
  sixteen?: string[];
};

/** Where the sliders start. They change nothing there. */
export const PLAIN = { contrast: 0.5, colour: 0.5, corners: 0.4 };

const ready = (name: string, ground: string, panel: string, ink: string, quiet: string, main: string, second: string): Theme => ({ name, ground, main, second, ...PLAIN, suited: { panel, ink, quiet } });

export const READY: Theme[] = [
  ready("Groovebox", "#111317", "#1a1d23", "#eef0f4", "#b0b7c4", "#7cbcff", "#ffb066"),
  ready("Ember", "#161110", "#211a18", "#f6eeea", "#c4b3ab", "#ffa65c", "#7fd8cc"),
  ready("Forest", "#0e1412", "#17201c", "#ebf3ee", "#a9bbb1", "#66d69b", "#f5c451"),
  ready("Grape", "#13111a", "#1e1a28", "#f1eef7", "#b8b0c9", "#c2a3ff", "#ffb27a"),
  ready("Mono", "#121212", "#1c1c1c", "#f0f0f0", "#b3b3b3", "#f0f0f0", "#ffc247"),
  ready("High contrast", "#000000", "#0d0d0d", "#ffffff", "#d6d6d6", "#6fd0ff", "#ffd000"),
  ready("Daylight", "#e9ebef", "#f9fafb", "#181b21", "#525a67", "#1561b0", "#a34a00"),
];
export const GROOVEBOX = READY[0];

// ---- Sums with colours ----

const [WHITE, BLACK] = ["#ffffff", "#000000"];
const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb: number[]) => "#" + rgb.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("");
/** This much of the first, and the rest of the second. */
export const mix = (a: string, b: string, much: number) => {
  const other = parts(b);
  return hexOf(parts(a).map((x, i) => x * much + other[i] * (1 - much)));
};
/** How bright it looks, from 0 to 1. */
const bright = (hex: string) => {
  const [r, g, b] = parts(hex).map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How well one can be read on the other. 4.5 is enough for writing, and 3 for shapes. */
export const contrast = (a: string, b: string) => {
  const [dark, light] = [bright(a), bright(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};
/** White reads better on it than black. */
export const isDark = (hex: string) => contrast(hex, WHITE) >= contrast(hex, BLACK);

/** A middling background leaves nothing that reads well on it, so it's taken a little darker or lighter. */
function settled(ground: string) {
  const [from, to, need] = isDark(ground) ? [WHITE, BLACK, 9] : [BLACK, WHITE, 11];
  let hex = ground;
  for (let much = 0.04; much < 1 && contrast(hex, from) < need; much += 0.04) hex = mix(to, ground, much);
  return hex;
}

const worst = (hex: string, on: string[]) => Math.min(...on.map((other) => contrast(hex, other)));
/** Nudged towards white or black until it can be read on all of these. */
export function readable(hex: string, on: string[], need = 4.5) {
  if (worst(hex, on) >= need) return hex;
  const to = isDark(on[0]) ? WHITE : BLACK;
  for (let much = 0.04; much < 1; much += 0.04) {
    const next = mix(to, hex, much);
    if (worst(next, on) >= need) return next;
  }
  return to;
}
/** Calmer below the middle, and brighter above it. */
function lively(hex: string, colour: number) {
  const much = colour * 2 - 1;
  const rgb = parts(hex);
  const grey = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
  return hexOf(rgb.map((x) => grey + (x - grey) * (1 + much * (much < 0 ? 0.8 : 0.6))));
}
/** A richer, darker one of the same colour. */
const deep = (hex: string, much: number) => mix(hexOf(parts(hex).map((x) => (x * x) / 255)), hex, much);

// ---- Every colour in the app ----

export type Colours = ReturnType<typeof coloursOf>;

export function coloursOf(theme: Theme) {
  const { every = {} } = theme;
  const ground = settled(theme.ground);
  const dark = isDark(ground);
  const top = dark ? WHITE : BLACK;
  /** From -1, which is soft, to 1. */
  const strong = theme.contrast * 2 - 1;
  const stronger = (hex: string, by: number) => (strong > 0 ? mix(top, hex, strong * by) : mix(ground, hex, -strong * 0.3));

  const panel = every.panel ?? theme.suited?.panel ?? (dark ? mix(WHITE, ground, 0.045) : mix(WHITE, ground, 0.7));
  const under = [ground, panel];
  const plainInk = theme.suited?.ink ?? mix(top, mix(theme.main, ground, 0.5), dark ? 0.9 : 0.86);
  // It's read on buttons and chosen things too, so it needs some to spare.
  const writing = readable(stronger(plainInk, 1), under, 7);
  const ink = every.ink ?? writing;
  /** Something with writing on it, which fades into the background until that can be read. */
  const behind = (hex: string) => {
    let faded = hex;
    for (let much = 0.95; much > 0 && contrast(writing, faded) < 4.6; much -= 0.05) faded = mix(hex, ground, much);
    return faded;
  };
  const quiet = every.quiet ?? readable(stronger(theme.suited?.quiet ?? mix(plainInk, ground, 0.72), 0.6), under, 5.5);
  const main = readable(lively(theme.main, theme.colour), under);
  const second = readable(lively(theme.second, theme.colour), under);

  const line = every.line ?? mix(quiet, panel, 0.18 + strong * (strong > 0 ? 0.3 : 0.08));
  const button = every.button ?? mix(quiet, panel, 0.1);
  const wave = every.wave ?? main;
  const meter = every.meter ?? "#2ee86b";
  const danger = every.danger ?? readable(dark ? "#ff9c94" : "#b3241c", under);
  const tint = (hex: string, much: number) => behind(dark ? mix(deep(hex, 0.6), ground, much) : mix(hex, ground, much * 0.7));
  const well = dark ? mix(BLACK, ground, 0.17) : mix(BLACK, ground, 0.04);

  return {
    // Behind things
    ground,
    well,
    low: mix(panel, ground, 0.5),
    panel,
    raised: mix(button, panel, 0.6),
    button,
    buttonOn: behind(mix(quiet, button, 0.1)),
    buttonOver: behind(mix(quiet, button, 0.15)),
    // Edges and lines, from the faintest
    hair: mix(line, panel, 0.5),
    faint: mix(line, panel, 0.78),
    line,
    edge: mix(quiet, line, 0.16),
    rim: mix(quiet, line, 0.26),
    mark: mix(quiet, line, 0.45),
    // Writing, from the quietest
    faded: readable(mix(quiet, line, 0.75), under, 4),
    quiet,
    pale: mix(ink, quiet, 0.35),
    clear: mix(ink, quiet, 0.8),
    ink,
    top,
    // What's playing and chosen, then what's next and switched on
    main,
    mainOver: mix(top, main, 0.28),
    onMain: contrast(ground, main) >= contrast(ink, main) ? ground : ink,
    chosen: tint(main, 0.3),
    chosenOver: tint(main, 0.38),
    nowRow: tint(main, 0.16),
    second,
    onSecond: contrast(ground, second) >= contrast(ink, second) ? ground : ink,
    nextRow: tint(second, 0.16),
    nextChosen: tint(second, 0.28),
    nextOver: tint(second, 0.34),
    // The rest
    wave,
    head: every.head ?? second,
    needle: every.head ?? top,
    cue: readable("#ffe14d", [well], 3),
    danger,
    lost: tint(danger, 0.17),
    lostEdge: mix(danger, ground, 0.75),
    meter,
    meterSoft: mix(quiet, meter, 0.35),
  };
}

/** Which of the three main choices had to be moved to keep things readable. */
export function nudged(theme: Theme) {
  const { ground, main, second } = coloursOf(theme);
  return { ground: ground !== theme.ground, main: main !== lively(theme.main, theme.colour), second: second !== lively(theme.second, theme.colour) };
}

/** What can't be read well, out of those chosen under Every colour. */
export function hardToRead(theme: Theme): Part[] {
  const c = coloursOf(theme);
  const on: Record<Part, [string, string[], number]> = {
    panel: [c.ink, [c.panel], 4.5], ink: [c.ink, [c.ground, c.panel, c.button], 4.5], quiet: [c.quiet, [c.ground, c.panel], 4.5],
    line: [c.line, [], 0], button: [c.ink, [c.button], 4.5], wave: [c.wave, [c.ground, c.well], 3],
    head: [c.head, [c.ground, c.well], 3], danger: [c.danger, [c.panel, c.raised], 4.5], meter: [c.meter, ["#040a06"], 3],
  };
  return PARTS.map(([part]) => part).filter((part) => theme.every?.[part] && worst(on[part][0], on[part][1]) < on[part][2]);
}

/** The same colours as names for the stylesheet, such as `--buttonOn`, with how round the corners are. */
export function namesOf(theme: Theme): Record<string, string> {
  const names = Object.fromEntries(Object.entries(coloursOf(theme)).map(([name, hex]) => [`--${name}`, hex]));
  sixteenOf(theme).forEach((hex, i) => (names[`--pad${i}`] = hex));
  return { ...names, "--round": String(+(theme.corners / PLAIN.corners).toFixed(2)) };
}

/** One of the sample colours as it's shown in this theme, so that it's never lost against the background. */
export const shownIn = (theme: Theme, hex: string) => readable(hex, [coloursOf(theme).well, settled(theme.ground)], 3);
export const sixteenOf = (theme: Theme) => SIXTEEN.map((hex, i) => shownIn(theme, theme.sixteen?.[i] ?? hex));

/** For the parts that are drawn as pictures. */
export function drawingsOf(theme: Theme) {
  const c = coloursOf(theme);
  const dark = isDark(c.ground);
  /** The bass is behind, then the middle, then the treble. */
  const bands = (hex: string) => [dark ? mix(deep(hex, 1), c.ground, 0.65) : mix(hex, c.ground, 0.45), hex, mix(dark ? WHITE : BLACK, hex, 0.8)];
  return {
    ...c,
    played: c.wave,
    ahead: dark ? mix(deep(c.wave, 0.3), c.ground, 0.78) : mix(c.wave, c.ground, 0.6),
    next: c.second,
    nextAhead: dark ? mix(deep(c.second, 0.3), c.ground, 0.78) : mix(c.second, c.ground, 0.6),
    mixOut: mix(c.top, c.wave, 0.2),
    mixIn: mix(c.top, c.second, 0.2),
    decks: [bands(c.wave), bands(c.second)],
    // The little display stays dark, as on a real one.
    lit: c.meter,
    peak: mix(WHITE, c.meter, 0.75),
    unlit: mix(c.meter, BLACK, 0.23),
    sample: (hex: string) => shownIn(theme, hex),
    sixteen: sixteenOf(theme),
  };
}
export type Drawings = ReturnType<typeof drawingsOf>;

// ---- Changing one ----

/** Changing a ready-made one starts a copy with a name of its own. */
export function changed(theme: Theme, part: Partial<Theme>, saved: Theme[]): Theme {
  const next = { ...theme, ...part };
  if (part.ground && part.ground !== theme.ground) delete next.suited;
  if (READY.some((r) => sameName(r.name, next.name))) {
    let name = `My ${next.name}`;
    for (let n = 2; saved.some((s) => sameName(s.name, name)); n++) name = `My ${next.name} ${n}`;
    next.name = name;
  }
  return next;
}
export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const isReady = (name: string) => READY.some((r) => sameName(r.name, name));

const fromWheel = (turn: number, rich: number, light: number) => {
  const part = (n: number) => {
    const k = (n + (turn * 12) + 12) % 12;
    return 255 * (light - rich * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return hexOf([part(0), part(8), part(4)]);
};
/** A new one out of the hat. The second colour is well away from the main one. */
export function surprise(chance: () => number = Math.random): Theme {
  const between = (from: number, to: number) => from + chance() * (to - from);
  const [turn, main, light] = [chance(), chance(), chance() < 0.2];
  return {
    name: "Surprise",
    ground: light ? fromWheel(turn, between(0.1, 0.4), between(0.9, 0.95)) : fromWheel(turn, between(0.05, 0.35), between(0.05, 0.11)),
    main: light ? fromWheel(main, between(0.6, 0.9), between(0.3, 0.42)) : fromWheel(main, between(0.6, 1), between(0.62, 0.78)),
    second: light ? fromWheel((main + between(0.3, 0.7)) % 1, between(0.6, 0.9), between(0.3, 0.42)) : fromWheel((main + between(0.3, 0.7)) % 1, between(0.6, 1), between(0.62, 0.78)),
    ...PLAIN,
    corners: between(0.1, 0.8),
  };
}

// ---- Keeping them ----

const isHex = (x: unknown): x is string => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x);
const between = (x: unknown, otherwise: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : otherwise);

/** Makes sure of something that came from a file, or gives nothing if it isn't a theme. */
export function checked(from: unknown, name?: string): Theme | null {
  if (!from || typeof from !== "object") return null;
  const t = from as Record<string, unknown>;
  if (!isHex(t.ground) || !isHex(t.main) || !isHex(t.second)) return null;
  const called = (name ?? (typeof t.name === "string" ? t.name : "")).trim().slice(0, 60) || "A theme";
  const theme: Theme = { name: called, ground: t.ground, main: t.main, second: t.second, contrast: between(t.contrast, PLAIN.contrast), colour: between(t.colour, PLAIN.colour), corners: between(t.corners, PLAIN.corners) };
  const suited = t.suited as Theme["suited"] | undefined;
  if (suited && isHex(suited.panel) && isHex(suited.ink) && isHex(suited.quiet)) theme.suited = { panel: suited.panel, ink: suited.ink, quiet: suited.quiet };
  if (t.every && typeof t.every === "object") {
    const every = Object.fromEntries(PARTS.flatMap(([part]) => (isHex((t.every as Record<string, unknown>)[part]) ? [[part, (t.every as Record<string, string>)[part]]] : [])));
    if (Object.keys(every).length) theme.every = every;
  }
  if (Array.isArray(t.sixteen) && t.sixteen.length === SIXTEEN.length && t.sixteen.every(isHex)) theme.sixteen = [...t.sixteen];
  return theme;
}

export const toText = (theme: Theme) => JSON.stringify({ groovebox: "theme", ...theme }, null, 2);
export function fromText(text: string, name?: string): Theme | null {
  try {
    return checked(JSON.parse(text), name);
  } catch {
    return null;
  }
}
