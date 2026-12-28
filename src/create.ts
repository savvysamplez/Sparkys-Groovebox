// Turns a few plain choices into a Milkdrop file, and back again.

import { BOXES, FORMULA, findTrouble, writeFormula, writeLines, type Own } from "./maths.ts";

export const SHAPES = ["none", "triangle", "square", "hexagon", "circle"] as const;
export const LINES = ["none", "line", "twoLines", "circle", "burst", "scribble"] as const;
export const FOLLOWS = ["nothing", "zoom", "spin", "ripple", "line", "shapes", "glow", "effects", "picture"] as const;
export const PLACES = ["inside", "onTop"] as const;
export const FRACTALS = ["julia", "trefoil", "ship", "newton", "rosette", "triangle", "carpet", "snowflake", "tree"] as const;
export const MIRRORS = [0, 4, 6, 8, 12] as const;

/** Any of these can be on together. Each works on what the ones before it made, so they join up. */
export const EFFECTS = ["liquid", "currents", "fractal", "mandelbrot", "wormhole", "horizon", "globe", "glass", "relief", "edges", "rays", "clouds", "rainbow"] as const;
export type Effect = (typeof EFFECTS)[number];

/** Sliders go from 0 to 1, and the ones that work both ways from -1 to 1. */
export type Look = {
  zoom: number;
  spin: number;
  swirl: number;
  ripple: number;
  drift: number;
  trails: number;
  line: (typeof LINES)[number];
  lineSize: number;
  lineBright: number;
  shape: (typeof SHAPES)[number];
  /** A second kind, which goes round inside the first the other way. */
  shape2: (typeof SHAPES)[number];
  shapeCount: number;
  shapeSize: number;
  shapeSpread: number;
  stars: number;
  /** The name of the user's own picture, or nothing. */
  picture: string;
  /** Part of the visual, so it's mirrored and leaves trails, or on top of it all. */
  picturePlace: (typeof PLACES)[number];
  pictureSize: number;
  /** How far from the middle. */
  pictureSpread: number;
  pictureSpin: number;
  /** How much of its own colour it keeps. */
  pictureColour: number;
  pictureStrength: number;
  /** The background, the middle and the brightest parts. */
  colours: [string, string, string];
  glow: number;
  mirror: (typeof MIRRORS)[number];
  bass: (typeof FOLLOWS)[number];
  mids: (typeof FOLLOWS)[number];
  treble: (typeof FOLLOWS)[number];
  follow: number;
  /** "own" is the user's own formula. */
  fractalKind: (typeof FRACTALS)[number] | "own";
  /** A second kind that grows in and out of the first. */
  fractalKind2: (typeof FRACTALS)[number] | "own" | "none";
  /** Maths the user has written. */
  own: Own;
} & Record<Effect, number>;
export type Slider = { [K in keyof Look]: Look[K] extends number ? K : never }[Exclude<keyof Look, "mirror">];

export const BOTH_WAYS: ReadonlySet<string> = new Set(["zoom", "spin", "swirl", "pictureSpin"]);
export const SLIDERS: Slider[] = [
  "zoom", "spin", "swirl", "ripple", "drift", "trails", "lineSize", "lineBright",
  "shapeCount", "shapeSize", "shapeSpread", "stars",
  "pictureSize", "pictureSpread", "pictureSpin", "pictureColour", "pictureStrength", "glow", "follow", ...EFFECTS,
];

const PLAIN: Look = {
  zoom: 0.2, spin: 0, swirl: 0, ripple: 0, drift: 0, trails: 0.6,
  line: "line", lineSize: 0.4, lineBright: 0.7,
  shape: "none", shape2: "none", shapeCount: 0.3, shapeSize: 0.4, shapeSpread: 0.5, stars: 0,
  picture: "", picturePlace: "inside", pictureSize: 0.5, pictureSpread: 0.5, pictureSpin: 0.15, pictureColour: 0.8, pictureStrength: 0.6,
  colours: ["#0b1a5c", "#2fb4ff", "#fff2c2"], glow: 0.4, mirror: 0,
  bass: "zoom", mids: "spin", treble: "line", follow: 0.5,
  liquid: 0, currents: 0, fractal: 0, fractalKind: "julia", fractalKind2: "none", mandelbrot: 0, wormhole: 0, horizon: 0, globe: 0, glass: 0, relief: 0, edges: 0, rays: 0, clouds: 0, rainbow: 0,
  own: { curve: "", place: "", frame: "", formula: FORMULA },
};

export const STARTS: Record<string, Look> = {
  Tunnel: { ...PLAIN, zoom: 0.6, spin: 0.25, trails: 0.75, line: "circle", shape: "hexagon", shapeCount: 0, shapeSize: 0.7, shapeSpread: 0, colours: ["#14053f", "#c0379a", "#ffd27a"] },
  Kaleidoscope: { ...PLAIN, zoom: 0.2, spin: 0.2, ripple: 0.2, trails: 0.75, shape: "triangle", shapeCount: 0.35, shapeSize: 0.4, shapeSpread: 0.7, mirror: 6, colours: ["#06264a", "#12b5a6", "#fff0b8"] },
  Smoke: { ...PLAIN, zoom: 0.07, ripple: 0.8, drift: 0.4, trails: 0.92, line: "scribble", lineBright: 0.5, glow: 0.7, bass: "ripple", colours: ["#0a0f2a", "#5b6bd8", "#f1e4ff"] },
  Stars: { ...PLAIN, zoom: 0.3, trails: 0.3, line: "none", stars: 0.6, glow: 0.8, treble: "glow", colours: ["#02030d", "#4c86ff", "#ffffff"] },
  Whirlpool: { ...PLAIN, zoom: -0.2, swirl: 0.8, ripple: 0.15, trails: 0.9, lineSize: 0.7, colours: ["#002a33", "#00a3c7", "#e9fff4"] },
  Rings: { ...PLAIN, zoom: 0.35, trails: 0.7, line: "none", shape: "circle", shapeCount: 0.6, shapeSize: 0.35, shapeSpread: 0.65, bass: "shapes", treble: "glow", colours: ["#2a0633", "#ff5a4e", "#ffe9a8"] },
  Flower: { ...PLAIN, zoom: 0.17, spin: -0.33, trails: 0.75, line: "circle", lineSize: 0.7, shape: "square", shapeCount: 0.2, shapeSize: 0.5, shapeSpread: 0.35, mirror: 8, colours: ["#2b0a2e", "#e84f8a", "#fff3d6"] },
  Ribbon: { ...PLAIN, zoom: 0.1, ripple: 0.3, drift: 1, trails: 0.88, line: "twoLines", lineSize: 0.6, colours: ["#101a08", "#5fc24a", "#fdffc9"] },
  Lava: { ...PLAIN, zoom: 0.15, ripple: 0.4, trails: 0.9, line: "circle", shape: "circle", shapeCount: 0.4, shapeSize: 0.45, shapeSpread: 0.6, liquid: 0.45, relief: 0.7, clouds: 0.3, bass: "shapes", mids: "effects", colours: ["#2a0802", "#d8400f", "#ffb648"] },
  Fractal: { ...PLAIN, zoom: 0.1, spin: 0.2, line: "circle", shape: "circle", shapeCount: 0.3, shapeSize: 0.3, shapeSpread: 0.5, fractal: 0.8, relief: 0.6, bass: "shapes", mids: "effects", colours: ["#04211a", "#d6a429", "#fff8e0"] },
  Wormhole: { ...PLAIN, zoom: 0.3, trails: 0.7, line: "circle", shape: "circle", shapeCount: 0.5, shapeSize: 0.35, shapeSpread: 0.65, wormhole: 1, rainbow: 0.7, bass: "shapes", mids: "effects", colours: ["#120a2e", "#7a4dff", "#7dffe0"] },
  Planet: { ...PLAIN, zoom: 0.1, ripple: 0.5, trails: 0.85, line: "scribble", shape: "hexagon", shapeCount: 0.4, shapeSize: 0.4, shapeSpread: 0.7, stars: 0.3, globe: 0.7, clouds: 0.6, relief: 0.4, bass: "shapes", mids: "effects", colours: ["#0d1220", "#2fb4ff", "#ffffff"] },
  Cathedral: { ...PLAIN, zoom: 0.3, spin: 0.2, trails: 0.85, line: "circle", shape: "hexagon", shapeCount: 0.4, shapeSize: 0.6, shapeSpread: 0.7, mirror: 6, glow: 0.5, glass: 0.6, rays: 0.6, rainbow: 0.7, bass: "effects", colours: ["#2b0a2e", "#e84f8a", "#fff3d6"] },
  Mandelbrot: { ...PLAIN, zoom: 0.2, spin: 0.2, trails: 0.8, line: "circle", shape: "circle", shapeCount: 0.3, shapeSize: 0.5, shapeSpread: 0.5, mandelbrot: 1, rainbow: 0.6, bass: "shapes", mids: "effects", colours: ["#02030d", "#4c86ff", "#ffffff"] },
  Snowflake: { ...PLAIN, zoom: 0.05, spin: 0.1, trails: 0.6, line: "circle", shape: "hexagon", shapeCount: 0, shapeSize: 0.5, shapeSpread: 0, fractal: 0.9, fractalKind: "snowflake", relief: 0.5, clouds: 0.4, bass: "shapes", mids: "effects", colours: ["#0d1220", "#8aa0b8", "#ffffff"] },
  Forest: { ...PLAIN, zoom: 0, trails: 0.4, line: "none", shape: "circle", shapeCount: 0.3, shapeSize: 0.12, shapeSpread: 0.6, fractal: 1, fractalKind: "tree", rays: 0.4, clouds: 0.4, bass: "effects", colours: ["#101a08", "#5fc24a", "#fdffc9"] },
  Pyramids: { ...PLAIN, zoom: 0.05, trails: 0.6, line: "circle", shape: "triangle", shapeCount: 0.2, shapeSize: 0.6, shapeSpread: 0.3, mirror: 6, fractal: 0.9, fractalKind: "triangle", relief: 0.5, rainbow: 0.7, clouds: 0.5, bass: "shapes", mids: "effects", colours: ["#2a0633", "#ff5a4e", "#ffe9a8"] },
  Aurora: { ...PLAIN, zoom: 0.05, drift: 0.5, trails: 0.92, line: "twoLines", lineSize: 0.6, currents: 0.8, horizon: 0.5, clouds: 0.5, rays: 0.4, bass: "effects", colours: ["#07203a", "#12b5a6", "#e9fff4"] },
};

/** A picture's name says how big it is: pic_logo_640x480_1a2b3c4d. It's also its file name. */
export const PICTURE = /^pic_(?:[a-z0-9]+_){0,8}?([1-9]\d{0,3})x([1-9]\d{0,3})_[0-9a-f]{8}$/;

/** The user's own picture and maths, to put into another look. */
export const ownIn = (look: Look): Partial<Look> =>
  Object.fromEntries(Object.entries(look).filter(([name]) => name.startsWith("picture") || name === "own"));

/** Works in another starting look with the one that's there, keeping its colours. */
export function mixIn(look: Look, name: string): Look {
  const atLeast = (part: Partial<Record<Slider, number>>): Partial<Look> =>
    Object.fromEntries(Object.entries(part).map(([k, v]) => [k, Math.max(look[k as Slider], v)]));
  const shape = (add: Look["shape"]): Partial<Look> => {
    if (look.shape === "none") {
      const { shapeCount, shapeSize, shapeSpread } = STARTS[name];
      return { shape: add, shapeCount, shapeSize, shapeSpread };
    }
    return look.shape === add ? {} : { shape2: add, ...atLeast({ shapeSpread: 0.4, shapeCount: 0.2 }) };
  };
  const { line, shape: its, ...from } = STARTS[name];
  const effects = Object.fromEntries(EFFECTS.filter((e) => from[e] > 0).map((e) => [e, from[e]]));
  const parts: Record<string, () => Partial<Look>> = {
    Tunnel: () => ({ ...atLeast({ zoom: 0.6, trails: 0.7 }), ...shape("hexagon") }),
    Kaleidoscope: () => ({ mirror: look.mirror || 6, ...shape("triangle"), ...atLeast({ trails: 0.75 }) }),
    Smoke: () => atLeast({ ripple: 0.7, drift: 0.4, trails: 0.88, glow: 0.6 }),
    Stars: () => atLeast({ stars: 0.6, zoom: 0.2 }),
    Whirlpool: () => ({ swirl: 0.8, ...atLeast({ trails: 0.85 }) }),
    Rings: () => ({ ...shape("circle"), ...atLeast({ shapeCount: 0.6 }) }),
    Flower: () => ({ mirror: look.mirror || 8, ...shape("square") }),
    Ribbon: () => ({ line: "twoLines", ...atLeast({ drift: 0.7, lineSize: 0.5 }) }),
  };
  // The ones that are made of effects bring those, and something to draw if there's little of that.
  const effect = () => ({
    ...atLeast(effects), ...(from.fractal > 0 && (look.fractal === 0 ? { fractalKind: from.fractalKind } : look.fractalKind !== from.fractalKind && { fractalKind2: from.fractalKind })), ...(look.shape === "none" && shape(its)), ...(look.line === "none" && look.shape === "none" && { line }), mirror: look.mirror || from.mirror,
  });
  return { ...look, ...(parts[name] ?? effect)() };
}

const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Whether a visual began as the first of the starting looks it's made from. It may have been a saved one or a lesson. */
const beganWith = (start: Look, from: string[]) => alike(start, STARTS[from[0]]);

/** Whether a starting look can be taken out and leave something behind. */
export const canTakeOut = (start: Look, from: string[], name: string) => from.includes(name) && (from.length > 1 || !beganWith(start, from));

/** Takes one of the starting looks back out. What the others brought stays, and so do the user's own changes. */
export function takeOut(look: Look, start: Look, from: string[], name: string) {
  const mixed = (start: Look, from: string[]) => from.slice(beganWith(start, from) ? 1 : 0).reduce((all, add) => (add in STARTS ? mixIn(all, add) : all), start);
  const rest = from.filter((other) => other !== name);
  const first = beganWith(start, from) && from[0] === name ? STARTS[rest[0]] : start;
  const [had, has] = [mixed(start, from), mixed(first, rest)];
  const next: Look = { ...look };
  const put = <K extends keyof Look>(part: K) => (next[part] = has[part]);
  for (const part of Object.keys(has) as (keyof Look)[]) {
    if (alike(had[part], has[part])) continue;
    // If only this look brought it, it goes, even if the user has turned it up or down since.
    if (alike(look[part], had[part]) || has[part] === 0 || has[part] === "none") put(part);
  }
  // The music can't move what isn't there any more.
  for (const sound of ["bass", "mids", "treble"] as const) {
    if ((next[sound] === "shapes" && next.shape === "none") || (next[sound] === "effects" && !EFFECTS.some((e) => next[e] > 0))) put(sound);
  }
  return { look: next, start: first, from: rest };
}

const PALETTES: Look["colours"][] = [
  ["#14053f", "#c0379a", "#ffd27a"], ["#06264a", "#12b5a6", "#fff0b8"], ["#0a0f2a", "#5b6bd8", "#f1e4ff"],
  ["#02030d", "#4c86ff", "#ffffff"], ["#002a33", "#00a3c7", "#e9fff4"], ["#2a0633", "#ff5a4e", "#ffe9a8"],
  ["#2b0a2e", "#e84f8a", "#fff3d6"], ["#101a08", "#5fc24a", "#fdffc9"], ["#1c0b02", "#e8741e", "#ffe6b0"],
  ["#07203a", "#f2709c", "#ffe0c2"], ["#120a2e", "#7a4dff", "#7dffe0"], ["#210909", "#c92a2a", "#ffc48a"],
  ["#04211a", "#d6a429", "#fff8e0"], ["#0d1220", "#8aa0b8", "#ffffff"],
];

// ---- Writing the file ----

const LINE_MODES = { none: 0, circle: 0, scribble: 2, burst: 5, line: 6, twoLines: 7 };
const SIDES = { none: 3, triangle: 3, square: 4, hexagon: 6, circle: 48 };
const MARK = "// Sparkys Groovebox look: ";

/** Where each kind of fractal gets each dot from. The picture is copied into itself this way over and over. */
const FRACTAL_MAPS: Record<(typeof FRACTALS)[number], string[]> = {
  julia: ["z = float2(z.x*z.x - z.y*z.y, 2*z.x*z.y) + float2(-0.62 + 0.14*cos(q7*0.13), 0.42*sin(q7*0.17));"],
  trefoil: ["z = float2(z.x*z.x*z.x - 3*z.x*z.y*z.y, 3*z.x*z.x*z.y - z.y*z.y*z.y)*1.3 + 0.42*float2(cos(q7*0.15), sin(q7*0.15));"],
  ship: ["z = abs(z);", "z = float2(z.x*z.x - z.y*z.y, 2*z.x*z.y) + float2(-0.85 + 0.2*cos(q7*0.11), -0.25 + 0.2*sin(q7*0.14));"],
  newton: [
    "z = z*1.4; float zz = max(dot(z, z), 0.02);",
    "z = z*0.6667 + float2(z.x*z.x - z.y*z.y, -2*z.x*z.y)/(3*zz*zz);",
    "z = float2(z.x*cos(q7*0.1) - z.y*sin(q7*0.1), z.x*sin(q7*0.1) + z.y*cos(q7*0.1))*0.8;",
  ],
  rosette: [
    "float za = floor(atan2(z.y, z.x)/1.2566 + 0.5)*1.2566; z -= 0.44*float2(cos(za), sin(za));",
    "float zt = za + 0.8 + 0.5*sin(q7*0.12); z = 2.05*float2(z.x*cos(zt) + z.y*sin(zt), z.y*cos(zt) - z.x*sin(zt));",
  ],
  // These are made of smaller copies of themselves, so it finds which copy the dot is in.
  triangle: ["float za = floor(atan2(z.x, -z.y)/2.0944 + 0.5)*2.0944;", "z = 2*(z - 0.36*float2(sin(za), -cos(za)));"],
  carpet: ["float2 zi = clamp(floor(z*2.3 + 0.5), -1, 1);", "z = (z - zi*0.43)*3;"],
  snowflake: [
    "float za = atan2(z.y, z.x) + 0.15*sin(q7*0.1); za = abs(frac(za/1.0472) - 0.5)*1.0472;",
    "z = length(z)*float2(cos(za), sin(za)) - float2(0.4, 0);",
    "z = 2.5*float2(z.x*0.866 + z.y*0.5, z.y*0.866 - z.x*0.5);",
  ],
  // The trunk goes from 0.66 up to 0.28, and each branch is the whole tree again.
  tree: [
    "float trunk = saturate(1.5 - abs(z.x)*45)*saturate((z.y - 0.26)*40)*saturate((0.68 - z.y)*40);",
    "ret = max(ret, trunk*0.8);",
    "z.x = abs(z.x); z.y -= 0.28;",
    "float zt = 0.5 + 0.12*sin(q7*0.4);",
    "z = 1.33*float2(z.x*cos(zt) + z.y*sin(zt), z.y*cos(zt) - z.x*sin(zt)) + float2(0, 0.66);",
  ],
};

const num = (value: number) => value.toFixed(4);
const colour = (hex: string) => `float3(${[1, 3, 5].map((at) => num(parseInt(hex.slice(at, at + 2), 16) / 255)).join(", ")})`;

/** The Milkdrop file for a look. The look itself goes in too, so it can be changed later. */
const MADE_BY = "// Made by: ";

/** Who made a visual, if the file says. */
export const madeBy = (text: string) => plainName(/^\/\/ Made by: (.*)$/m.exec(text)?.[1] ?? "");
const plainName = (name: string) => name.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 60).trim();

export function writeMilk(look: Look, by = ""): string {
  const inside = look.picture !== "" && look.picturePlace === "inside";
  const repaint = inside || look.liquid > 0 || look.currents > 0 || look.fractal > 0;
  const version = EFFECTS.some((e) => look[e] > 0) ? 3 : 2;
  const lines = ["MILKDROP_PRESET_VERSION=201", `PSVERSION=${version}`, `PSVERSION_WARP=${repaint ? version : 0}`, `PSVERSION_COMP=${version}`, "[preset00]"];
  const put = (values: Record<string, number>, before = "") => {
    // Milkdrop's names say what kind of value they have: n and b are whole numbers.
    for (const [name, value] of Object.entries(values)) {
      const whole = /^[nb][A-Z]/.test(name) || /^(enabled|sides|additive|thickOutline|textured|num_inst|samples|sep)$/.test(name);
      lines.push(`${before}${name}=${whole ? Math.round(value) : num(value)}`);
    }
  };
  const code = (before: string, parts: string[]) => parts.forEach((part, i) => lines.push(`${before}${i + 1}=${part}`));

  /** The parts of the music that push something, as a sum. */
  const push = (what: Look["bass"]) => {
    const parts = [look.bass === what && "q1", look.mids === what && "q2", look.treble === what && "q3"].filter(Boolean);
    return parts.length > 0 ? `(${parts.join("+")})*${num(look.follow)}` : "";
  };
  const pushed = (what: Look["bass"], sum: (by: string) => string) => (push(what) ? [sum(push(what))] : []);

  const decay = 0.88 + 0.112 * look.trails;
  const shapes = [look.shape, look.shape2].map((shape, slot) => ({
    shape,
    count: Math.round(1 + 11 * look.shapeCount),
    size: (0.02 + 0.36 * look.shapeSize) * (slot === 0 ? 1 : 0.7),
    spread: (slot === 0 ? 0.42 : 0.22) * look.shapeSpread,
  }));
  // Light piles up where shapes overlap and when trails are long, so then each one adds less.
  const overlap = shapes.reduce((sum, s) => sum + (s.shape === "none" ? 0 : s.count * (s.size / (s.size + s.spread)) ** 2), 0);
  const light = Math.min(1.3, (25 * (1 - decay)) / Math.max(overlap, 0.1));
  put({
    fRating: 3, fGammaAdj: 1, fDecay: decay, fVideoEchoZoom: 1, fVideoEchoAlpha: 0, nVideoEchoOrientation: 0,
    nWaveMode: LINE_MODES[look.line], bAdditiveWaves: 1, bWaveDots: 0, bWaveThick: 1, bModWaveAlphaByVolume: 0, bMaximizeWaveColor: 0,
    bTexWrap: 0, bDarkenCenter: 0, bRedBlueStereo: 0, bBrighten: 0, bDarken: 0, bSolarize: 0, bInvert: 0,
    fWaveAlpha: look.line === "none" ? 0 : 0.1 + 0.9 * look.lineBright, fWaveScale: 0.2 + 2.2 * look.lineSize, fWaveSmoothing: 0.7, fWaveParam: 0,
    fModWaveAlphaStart: 0.75, fModWaveAlphaEnd: 0.95, fWarpAnimSpeed: 1, fWarpScale: 1.5, fZoomExponent: 1, fShader: 0,
    zoom: 1 + 0.06 * look.zoom, rot: 0.06 * look.spin, cx: 0.5, cy: 0.5, dx: 0, dy: 0, warp: 2 * look.ripple, sx: 1, sy: 1,
    wave_r: 0.7, wave_g: 0.7, wave_b: 0.7, wave_x: 0.5, wave_y: 0.5,
    ob_size: 0, ob_r: 0, ob_g: 0, ob_b: 0, ob_a: 0, ib_size: 0, ib_r: 0, ib_g: 0, ib_b: 0, ib_a: 0,
    nMotionVectorsX: 0, nMotionVectorsY: 0, mv_dx: 0, mv_dy: 0, mv_l: 0, mv_r: 1, mv_g: 1, mv_b: 1, mv_a: 0,
  });

  if (look.stars > 0) {
    put({ enabled: 1, samples: 20 + 440 * look.stars, sep: 0, bSpectrum: 0, bUseDots: 1, bDrawThick: 1, bAdditive: 1, scaling: 1, smoothing: 0, r: 1, g: 1, b: 1, a: 1 }, "wavecode_0_");
    // With shapes, the stars pour out of them and go round with them; without, they come from the middle.
    const [from] = shapes;
    const joined = from.shape !== "none";
    code("wave_0_per_frame", ["t1 = time*0.14; t2 = time*0.35;"]);
    code("wave_0_per_point", [
      "st = sample*97.31; sa = sin(st*127.1)*43758.5; sa = (sa - floor(sa))*6.28319;",
      "sd = sin(st*311.7)*24634.6; sd = sd - floor(sd) + t1; sd = sd - floor(sd); sd = sd*sd;",
      ...(joined ? [`sk = floor(sample*${num(from.count * 0.999)})*${num((Math.PI * 2) / from.count)} + t2;`] : []),
      `x = 0.5 + sd*cos(sa)*0.75${joined ? ` + ${num(from.spread * 0.6)}*cos(sk)` : ""};`,
      `y = 0.5 + sd*sin(sa)${joined ? ` + ${num(from.spread)}*sin(sk)` : ""}; a = min(1, sd*4);`,
    ]);
  }
  shapes.forEach(({ shape, count, size, spread }, slot) => {
    if (shape === "none") return;
    put({
      enabled: 1, sides: SIDES[shape], additive: 1, thickOutline: 1, textured: 0, num_inst: count, x: 0.5, y: 0.5, rad: 0.1,
      ang: 0, tex_ang: 0, tex_zoom: 1, r: 1, g: 1, b: 1, a: 0, r2: 1, g2: 1, b2: 1, a2: 0.1, border_r: 1, border_g: 1, border_b: 1, border_a: 0.4 * Math.sqrt(light),
    }, `shapecode_${slot}_`);
    code(`shape_${slot}_per_frame`, [
      `t = instance/num_inst*6.28319 ${slot === 0 ? "+" : "-"} time*0.35;`,
      `x = 0.5 + ${num(spread * 0.6)}*cos(t); y = 0.5 + ${num(spread)}*sin(t);`,
      `rad = ${num(size)}${push("shapes") && `*(1 + 0.9*${push("shapes")})`}; ang = t*2;`,
      `a2 = ${num(light)}*(0.06 + 0.05*sin(time*0.7 + instance));`,
    ]);
  });

  // The music is smoothed and kept within limits, so nothing jumps or flashes hard.
  // Hi-hats come so fast that they'd flicker, so treble is smoothed the most.
  const smooth = (to: string, from: string, by = 0.2) => `${to} = ${to}*${num(1 - by)} + ${num(by)}*min(max(${from}_att - 1, -0.6), 1);`;
  code("per_frame_", [
    `${smooth("lo", "bass")} ${smooth("mi", "mid")} ${smooth("hi", "treb", 0.07)}`,
    "q1 = lo; q2 = mi; q3 = hi;",
    `q4 = 1${push("glow") && ` + 1.2*${push("glow")}`};`,
    ...pushed("zoom", (by) => `zoom = zoom + 0.05*${by};`),
    ...pushed("spin", (by) => `rot = rot + 0.05*${by};`),
    ...pushed("ripple", (by) => `warp = warp + 1.5*max(0, ${by});`),
    ...(look.picture ? [`q5 = 1${push("picture") && ` + ${num(0.3 - 0.2 * Math.max(look.liquid, look.relief))}*min(max(${push("picture")}, -0.5), 0.8)`};`] : []),
    `q6 = 1${push("effects") && ` + 0.4*min(max(${push("effects")}, -0.5), 1)`}; eff = eff + 0.016*q6; q7 = eff;`,
    ...pushed("line", (by) => `wave_a = wave_a*(1 + 0.9*${by});`),
    ...(look.drift > 0 ? [`dx = ${num(0.01 * look.drift)}*sin(time*0.37); dy = ${num(-0.01 * look.drift)}*(0.6 + 0.4*cos(time*0.23));`] : []),
    ...writeLines("frame", look.own),
  ]);
  code("per_pixel_", [...(look.swirl !== 0 ? [`rot = rot + ${num(0.08 * look.swirl)}*(0.6 - rad);`] : []), ...writeLines("place", look.own)]);
  const curve = writeLines("curve", look.own);
  if (curve.length > 0) {
    put({ enabled: 1, samples: 512, sep: 0, bSpectrum: 0, bUseDots: 0, bDrawThick: 1, bAdditive: 1, scaling: 1, smoothing: 0.5, r: 1, g: 1, b: 1, a: 0.8 }, "wavecode_1_");
    code("wave_1_per_point", curve);
  }

  // ---- The user's picture ----

  const [, wide, high] = PICTURE.exec(look.picture) ?? [];
  /** Reads the picture into `pic`, given where the middle of the screen is. */
  const picture = (from: string) => {
    const shape = Number(wide) / Number(high);
    // Mirrors only show one slice of what's behind them, so it goes in the middle of that.
    const turn = look.mirror > 0 ? num(Math.PI / 2 / look.mirror) : "time*0.2";
    const away = num(0.4 * look.pictureSpread);
    return [
      `    float2 g = ${from}${inside && look.pictureSpread > 0 ? ` - ${away}*min(aspect.x, aspect.y)*float2(cos(${turn}), sin(${turn}))` : ""};`,
      `    float gt = time*${num(1.5 * look.pictureSpin)};`,
      "    g = float2(g.x*cos(gt) + g.y*sin(gt), g.y*cos(gt) - g.x*sin(gt));",
      `    g = g/(min(aspect.y, aspect.x*${num(1 / shape)})*${num(0.1 + 1.1 * look.pictureSize)}*q5*float2(${num(shape)}, 1)) + 0.5;`,
      `    float4 pic = tex2D(sampler_${look.picture}, g);`,
      "    float2 edge = saturate((0.5 - abs(g - 0.5))*150);",
      "    pic.w *= edge.x*edge.y;",
    ];
  };
  if (repaint) {
    // Every dot is painted again from the last picture, so what this does builds up. `q7` is a
    // clock that the music can hurry along.
    const warp = [...(inside ? [`sampler sampler_${look.picture};`] : []), "shader_body", "{", "    float2 at = uv;"];
    if (look.currents > 0) {
      warp.push(
        "    float2 w = (uv_orig - 0.5)*aspect.xy*7;",
        "    float2 flow = float2(sin(w.y*1.3 + q7*0.31) + 0.6*sin(w.y*2.7 - w.x*1.1 + q7*0.47), sin(w.x*1.5 - q7*0.27) + 0.6*sin(w.x*2.3 + w.y*1.7 - q7*0.39));",
        `    at += flow*${num(0.005 * look.currents)}*q6;`,
      );
    }
    if (look.liquid > 0) {
      warp.push(
        "    float2 d = texsize.zw*4;",
        "    float2 slope = float2(GetBlur1(at + float2(d.x, 0)).x - GetBlur1(at - float2(d.x, 0)).x, GetBlur1(at + float2(0, d.y)).x - GetBlur1(at - float2(0, d.y)).x);",
        `    at += (float2(slope.y, -slope.x)*9 - slope*14)*texsize.zw*${num(look.liquid)}*q6;`,
      );
    }
    warp.push("    ret = tex2D(sampler_main, at).xyz;");
    if (look.liquid > 0) {
      // It gets stronger as it goes, so it has to stop at the sides or it leaves streaks there.
      warp.push(`    ret += (ret - GetBlur1(at))*${num(0.06 + 0.24 * look.liquid)};`, "    float2 side = saturate((0.5 - abs(uv_orig - 0.5))*25);", "    ret *= side.x*side.y;");
    }
    // The little that's taken off as well gets rid of marks too faint to fade by themselves.
    warp.push(`    ret = ret*${num(decay)} - 0.002;`);
    if (look.fractal > 0) {
      const { fractalKind: one, fractalKind2: two } = look;
      warp.push(`    ret *= ${num(1 - 0.45 * look.fractal)};`, "    float2 z; float2 on;");
      const kinds = two === "none" || two === one ? [one] : [one, two];
      const kept = num((kinds.length > 1 ? 0.78 : 0.95) * Math.min(1, look.fractal * 1.6)); // two make many more copies
      for (const kind of kinds) {
        warp.push(
          "    {",
          "        z = (uv_orig - 0.5)*aspect.xy*2.6;",
          ...(kind === "own" ? writeFormula(look.own) : FRACTAL_MAPS[kind]).map((line) => "        " + line),
          "        z = z/2.6*aspect.zw + 0.5;",
          "        on = saturate((0.5 - abs(z - 0.5))*60);",
          `        ret = max(ret, (tex2D(sampler_main, z).xyz*${kept} - 0.003)*on.x*on.y);`,
          "    }",
        );
      }
    }
    if (inside) {
      // It's drawn into the trails, so everything that happens to them happens to it too.
      warp.push(
        ...picture("(uv_orig - 0.5)*aspect.xy"),
        "    float grey = dot(pic.xyz, float3(0.33, 0.34, 0.33));",
        `    ret = lerp(ret, lerp(float3(grey, grey, grey), pic.xyz, ${num(look.pictureColour)})*0.75, pic.w*${num(0.02 + 0.5 * look.pictureStrength ** 2)});`,
      );
    }
    code("warp_", [...warp, "}"].map((line) => "`" + line));
  }

  const comp = [...(look.picture && !inside ? [`sampler sampler_${look.picture};`] : []), "shader_body", "{", "    float2 p = (uv - 0.5)*aspect.xy;"];

  // First, where on the picture to look. `s` is the place, with the middle at 0, and `lit` how bright it is there.
  const spaces = look.wormhole > 0 || look.horizon > 0 || look.globe > 0 || look.glass > 0 || look.mandelbrot > 0;
  comp.push("    float2 s = p;", "    float lit = 1;");
  /** Goes to a place that's folded back and forth, so that it has no seams. */
  const goTo = (place: string, much: number) => `    s = lerp(s, (abs(1 - 2*frac(${place}*0.5)) - 0.5)*aspect.xy, ${num(much)});`;
  if (look.glass > 0) {
    const size = num(11 - 5 * look.glass);
    comp.push(
      `    float2 g = s*${size};`,
      "    float2 pane = 0; float near = 9; float next = 9;",
      "    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++)",
      "    {",
      "        float2 id = floor(g) + float2(i, j);",
      "        float2 rnd = frac(sin(float2(dot(id, float2(127.1, 311.7)), dot(id, float2(269.5, 183.3))))*43758.5);",
      "        float2 to = id + 0.5 + 0.38*sin(q7*0.4 + 6.28*rnd) - g;",
      "        float far = dot(to, to);",
      "        if (far < near) { next = near; near = far; pane = rnd - 0.5 + to*0.6; }",
      "        else if (far < next) next = far;",
      "    }",
      `    s += pane*${num(0.22 * look.glass)};`,
      `    lit *= lerp(1, saturate((sqrt(next) - sqrt(near))*9)*1.15, ${num(Math.min(1, look.glass * 1.5))});`,
    );
  }
  if (look.globe > 0) {
    comp.push(
      `    float2 b = s/${num(0.09 + 0.25 * look.globe)};`,
      "    float bb = dot(b, b);",
      "    float ball = saturate((1 - bb)*30);",
      "    float bz = sqrt(saturate(1 - bb));",
      "    float2 gl = abs(1 - 2*frac(float2(atan2(b.x, bz + 0.0001)*0.32 + q7*0.05, asin(clamp(b.y, -1, 1))*0.32 + 0.5)));",
      "    s = lerp(s*0.8, (gl - 0.5)*aspect.xy, ball);",
      "    lit *= lerp(0.3 + 0.5*saturate(1.6 - bb), 0.25 + bz, ball);",
    );
  }
  if (look.horizon > 0) {
    comp.push(
      "    float hz = abs(s.y - 0.03) + 0.012;",
      `    lit *= lerp(1, saturate(hz*7), ${num(look.horizon)});`,
      goTo("(float2(s.x*0.16, 0.05)/hz + float2(0.5, q7*0.16))", look.horizon),
    );
  }
  if (look.wormhole > 0) {
    comp.push(
      "    float2 o = s + 0.08*float2(sin(time*0.3), cos(time*0.23));",
      "    float wr = length(o) + 0.004;",
      `    lit *= lerp(1, saturate(wr*3.4), ${num(look.wormhole)});`,
      goTo("float2(atan2(o.y, o.x)*0.63662 + 0.12/wr, 0.16/wr + q7*0.2)", look.wormhole),
    );
  }
  if (look.mandelbrot > 0) {
    // It slowly goes in and out of a place on the edge, where there's always more to see. The
    // visual is laid along the bands around it, and lies inside it too.
    comp.push(
      "    float deep = exp(-1.9 + 1.9*cos(q7*0.09));",
      "    float2 mc = float2(-0.7436, 0.1318) + s*(2.9*deep);",
      "    float2 mz = 0; float mn = 0;",
      "    for (int m = 0; m < 48; m++) if (dot(mz, mz) < 50) { mz = float2(mz.x*mz.x - mz.y*mz.y, 2*mz.x*mz.y) + mc; mn += 1; }",
      "    float mm = dot(mz, mz);",
      "    float out1 = mm < 50 ? 0 : 1;",
      "    float mu = mn - log2(max(log2(max(mm, 2)), 1));",
      `    lit *= lerp(1, lerp(0.5, 0.75 + 0.35*sin(mu*1.6 - q7*0.6), out1), ${num(look.mandelbrot)});`,
      goTo("(mm < 50 ? mz*0.8 + 0.5 : float2(atan2(mz.y, mz.x)*0.31831, mu*0.35 - q7*0.12))", look.mandelbrot),
    );
  }
  if (look.mirror > 0) {
    comp.push(
      `    float part = ${num((Math.PI * 2) / look.mirror)};`,
      "    float a = abs(frac(atan2(s.y, s.x)/part + time*0.01) - 0.5)*part;",
      "    s = length(s)*float2(cos(a), sin(a));",
    );
  }
  if (look.mirror > 0 || spaces) comp.push("    uv = 0.5 + s*aspect.zw;", "    uv = 1 - abs(1 - 2*frac(uv*0.5));");

  // Then what's there, and its colour.
  comp.push(
    `    float3 c = tex2D(sampler_main, uv).xyz + (GetBlur1(uv)*${num(look.glow)} + GetBlur3(uv)*${num(look.glow * 0.8)})*q4;`,
    // Where everything around is bright, it's turned down so that the detail still shows.
    "    float around = dot(GetBlur3(uv), float3(0.33, 0.34, 0.33));",
    "    float l = 1 - exp(-1.5*dot(c, float3(0.33, 0.34, 0.33))/(1 + 1.6*around*around));",
    `    ret = lerp(${colour(look.colours[0])}, ${colour(look.colours[1])}, saturate(l*2.2));`,
    `    ret = lerp(ret, ${colour(look.colours[2])}, saturate(l*2.2 - 1));`,
  );
  if (look.rainbow > 0) {
    comp.push(
      "    float3 bow = 0.5 + 0.5*cos(6.283*(l*1.3 + length(p)*0.8 - time*0.04 + float3(0, 0.33, 0.67)));",
      // Some colours look lighter than others. Evening that out stops it flickering as they change.
      `    ret = lerp(ret, bow*(0.42/max(dot(bow, float3(0.21, 0.72, 0.07)), 0.12))*(0.06 + 1.1*l), ${num(look.rainbow)});`,
    );
  }
  // Only the user's picture has any colour here, as everything else is drawn in white.
  if (inside) comp.push("    float most = max(c.x, max(c.y, c.z));", "    float bright = saturate((most - min(c.x, min(c.y, c.z)))*4/max(most, 0.3));", "    ret = lerp(ret, saturate(c*1.1), bright);");
  comp.push("    ret *= saturate(l*3 + 0.12);");

  // Last, the light on it.
  if (look.relief > 0) {
    const raised = look.relief * (1 - 0.45 * look.liquid); // on fast liquid, a strong light flickers
    comp.push(
      "    float2 e = texsize.zw*3;",
      "    float3 n = normalize(float3(GetBlur1(uv - float2(e.x, 0)).x - GetBlur1(uv + float2(e.x, 0)).x, GetBlur1(uv - float2(0, e.y)).x - GetBlur1(uv + float2(0, e.y)).x, 0.1));",
      "    float3 lamp = normalize(float3(0.6*cos(time*0.5) - p.x, 0.6*sin(time*0.4) - p.y, 0.45));",
      `    ret *= lerp(1, 0.4 + 0.95*saturate(dot(n, lamp)), ${num(raised)});`,
      `    ret += pow(saturate(dot(n, normalize(lamp + float3(0, 0, 1)))), 24)*saturate(l*4)*${num(0.35 * raised)};`,
    );
  }
  if (look.edges > 0) {
    comp.push(
      "    float2 t = texsize.zw*1.5;",
      "    float rim = saturate(2.5*(length(tex2D(sampler_main, uv + float2(t.x, 0)).xyz - tex2D(sampler_main, uv - float2(t.x, 0)).xyz) + length(tex2D(sampler_main, uv + float2(0, t.y)).xyz - tex2D(sampler_main, uv - float2(0, t.y)).xyz)));",
      `    ret = lerp(ret, ret*0.25 + rim*(0.25 + ret)*lerp(${colour(look.colours[1])}, ${colour(look.colours[2])}, rim)*1.6, ${num(look.edges)});`,
    );
  }
  if (look.clouds > 0) {
    comp.push(
      "    float2 k = p + 0.02*sin(p.yx*9 + time*0.2);",
      "    float sky = tex2D(sampler_noise_mq, k*0.22 + time*0.006).x*0.55 + tex2D(sampler_noise_mq, k*0.5 - time*0.009).x*0.3 + tex2D(sampler_noise_mq, k*1.1 + time*0.012).x*0.15;",
      "    sky = saturate(sky*2.4 - 0.75);",
      `    ret += lerp(${colour(look.colours[0])}, ${colour(look.colours[1])}, sky)*sky*(1 - 0.8*l)*${num(0.8 * look.clouds)};`,
    );
  }
  comp.push("    ret *= lit;");
  if (look.rays > 0) {
    comp.push(
      // Beams from the middle, as bright as what they come out of.
      "    float ray = 0;",
      "    for (int r = 1; r <= 10; r++) ray += dot(GetBlur1(0.5 + p*aspect.zw*(1 - r*0.09)), float3(0.33, 0.34, 0.33));",
      "    float ra = atan2(p.y, p.x);",
      "    float beam = 0.5 + 0.25*sin(ra*9 + q7*0.23) + 0.25*sin(ra*14 - q7*0.31 + 2*sin(ra*3 + q7*0.11));",
      `    ret += saturate(1 - ret)*saturate(ray*0.16)*beam*beam*beam*(1.3 - length(p))*lerp(${colour(look.colours[1])}, ${colour(look.colours[2])}, 0.4)*${num(1.8 * look.rays)}*q6;`,
    );
  }
  comp.push(
    "    ret *= 1 - 0.7*dot(p, p);",
    ...(look.picture && !inside ? [...picture("p"), "    float grey = dot(pic.xyz, float3(0.33, 0.34, 0.33));", `    pic.xyz = lerp(lerp(${colour(look.colours[1])}, ${colour(look.colours[2])}, grey), pic.xyz, ${num(look.pictureColour)});`, `    ret = lerp(ret, pic.xyz, pic.w*${num(0.1 + 0.9 * look.pictureStrength)});`] : []),
    "}",
  );
  code("comp_", comp.map((line) => "`" + line));
  if (plainName(by)) lines.push(MADE_BY + plainName(by));
  // A note in someone's maths starts with // too, and mustn't be taken for this line.
  lines.push(MARK + JSON.stringify(look).replaceAll("//", "\\/\\/"));
  return lines.join("\r\n") + "\r\n";
}

/** Reads a look back out of what was saved. Anything odd in it is put right, as files can be edited. */
export function readLook(text: string): Look | null {
  let saved: Record<string, unknown>;
  try {
    saved = JSON.parse(text.slice(text.lastIndexOf(MARK) + MARK.length).split(/\r?\n/)[0]);
  } catch {
    return null;
  }
  if (!text.includes(MARK) || typeof saved !== "object" || saved === null) return null;
  const look: Look = { ...PLAIN };
  for (const name of SLIDERS) {
    const value = saved[name];
    if (typeof value === "number" && Number.isFinite(value)) look[name] = Math.min(1, Math.max(BOTH_WAYS.has(name) ? -1 : 0, value));
  }
  const choose = <T,>(from: readonly T[], value: unknown, or: T) => (from.includes(value as T) ? (value as T) : or);
  look.line = choose(LINES, saved.line, look.line);
  look.shape = choose(SHAPES, saved.shape, look.shape);
  look.fractalKind = choose([...FRACTALS, "own"], saved.fractalKind, look.fractalKind);
  look.fractalKind2 = choose([...FRACTALS, "own", "none"], saved.fractalKind2, look.fractalKind2);
  look.shape2 = choose(SHAPES, saved.shape2, look.shape2);
  look.picturePlace = choose(PLACES, saved.picturePlace, look.picturePlace);
  if (typeof saved.picture === "string" && PICTURE.test(saved.picture)) look.picture = saved.picture;
  look.mirror = choose(MIRRORS, saved.mirror, look.mirror);
  look.bass = choose(FOLLOWS, saved.bass, look.bass);
  look.mids = choose(FOLLOWS, saved.mids, look.mids);
  look.treble = choose(FOLLOWS, saved.treble, look.treble);
  const own = { ...PLAIN.own, ...(typeof saved.own === "object" ? saved.own : null) };
  if (findTrouble(own) === null) look.own = Object.fromEntries(BOXES.map((box) => [box, own[box]])) as Own;
  const colours = saved.colours;
  if (Array.isArray(colours) && colours.length === 3 && colours.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))) {
    look.colours = colours as Look["colours"];
  }
  return look;
}

// ---- Surprises ----

const any = <T,>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)];

export const otherColours = (now: Look["colours"]) => any(PALETTES.filter((p) => p.join() !== now.join()));

/** A new look, made by shaking up one of the starting ones so that it's likely to be a good one. */
export function surprise(now: Look): Look {
  const look = { ...any(Object.values(STARTS)), ...ownIn(now), colours: otherColours(now.colours) };
  for (const name of SLIDERS) {
    if (name === "follow" || name.startsWith("picture") || (look[name] === 0 && EFFECTS.includes(name as Effect))) continue;
    const low = BOTH_WAYS.has(name) ? -0.9 : 0;
    look[name] = Math.round(Math.min(0.95, Math.max(low, look[name] + (Math.random() - 0.5) * 0.4)) * 100) / 100 + 0; // never -0
  }
  if (Math.random() < 0.4) look.mirror = any(MIRRORS);
  if (Math.random() < 0.4) look.line = any(LINES);
  if (Math.random() < 0.4) look.shape = any(SHAPES);
  if (look.shape !== "none" && Math.random() < 0.25) look.shape2 = any(SHAPES);
  if (look.stars < 0.25) look.stars = Math.random() < 0.15 ? 0.4 : 0; // a few stray ones look like a mistake
  // Something has to be drawn, and drawn often enough to see.
  if (look.line === "none" && look.shape === "none" && look.stars === 0) look.line = "circle";
  look.lineBright = Math.max(0.4, look.lineBright);
  look.trails = Math.max(0.3, look.trails);
  // One or two more effects, but not so many that nothing can be made out.
  for (let more = any([0, 1, 1, 2]); more > 0 && EFFECTS.filter((e) => look[e] > 0).length < 4; more--) look[any(EFFECTS)] = Math.round((0.4 + Math.random() * 0.5) * 100) / 100;
  if (Math.random() < 0.6) look.fractalKind = any(FRACTALS);
  look.fractalKind2 = Math.random() < 0.3 ? any(FRACTALS) : "none";
  look.bass = any(["zoom", "zoom", "shapes", "ripple"]);
  look.mids = EFFECTS.some((e) => look[e] > 0) ? "effects" : any(["spin", "spin", "ripple", "nothing"]);
  look.treble = any(["line", "glow"]);
  if (look.picture) look.bass = "picture";
  return look;
}

const FIRST =
  "Velvet Cosmic Electric Midnight Golden Neon Liquid Funky Crystal Lazy Solar Lunar Purple Burning Frozen Dizzy Secret Magic Silver Disco Stardust Mellow Wild Hazy Glowing Dancing Floating Jelly Sugar Thunder Copper Ruby Emerald Wobbly Sleepy Turbo Paper Plastic Honey Ginger Misty Endless Hidden Lucky Rolling Spinning Super Tropical Painted Whispering";
const SECOND =
  "Marmalade Tornado Jellyfish Lagoon Parade Galaxy Tiger Cathedral Garden Satellite Waterfall Comet Peacock Carousel Volcano Umbrella Mirage Octopus Lantern Dragonfly Avalanche Orchid Boogie Custard Rocket Mermaid Pinwheel Thunderstorm Butterfly Daydream Pancake Phoenix Hurricane Bubbles Aurora Circus Treacle Panther Firefly Blossom Dolphin Rainbow Sunrise Voodoo Whisper Fountain Meteor Ripple Groove Fireworks";
const firsts = FIRST.split(" ");
const seconds = SECOND.split(" ");

/** A name such as Velvet Tornado, that isn't one of these. */
export function randomName(taken: string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let tries = 0; tries < 200; tries++) {
    const name = `${any(firsts)} ${any(seconds)}`;
    if (!used.has(name.toLowerCase())) return name;
  }
  for (let n = 2; ; n++) {
    const name = `${any(firsts)} ${any(seconds)} ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}
