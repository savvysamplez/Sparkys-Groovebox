// Works out how big the writing and buttons should be in a window.

/** `grow` is how much they grow with the window, from 0 to 1. If `own` is on, they're always `size` instead. */
export type Writing = { own: boolean; grow: number; size: number };
export const WRITING: Writing = { own: false, grow: 0.7, size: 1 };
export const SIZES = { least: 0.8, most: 2.5 };

/** How big each window is at first, and the smallest it can be, as in `tauri.conf.json` and `AREAS` in main.rs. */
export const WINDOWS: Record<string, { usual: [number, number]; least: [number, number] }> = {
  main: { usual: [1280, 830], least: [1000, 600] },
  sampler: { usual: [1180, 860], least: [900, 520] },
  studio: { usual: [1180, 760], least: [900, 480] },
  bands: { usual: [1000, 480], least: [640, 360] },
  effects: { usual: [1000, 720], least: [700, 440] },
  queue: { usual: [440, 760], least: [320, 460] },
  mixer: { usual: [1180, 420], least: [420, 300] },
  transport: { usual: [760, 64], least: [420, 56] },
  master: { usual: [260, 420], least: [200, 300] },
  inserts: { usual: [980, 360], least: [280, 240] },
};

/** Where 1 is the usual size. `zoom` is how much the user has zoomed this window, on top of the rest. It goes in steps, so things don't creep about as a corner is dragged. */
export function bigness(label: string, { width, height }: { width: number; height: number }, { own, grow, size }: Writing, zoom = 1) {
  const { usual, least } = WINDOWS[label] ?? WINDOWS.main;
  const times = ([w, h]: [number, number]) => Math.min(width / w, height / h);
  const wanted = (own ? size : Math.max(1, times(usual)) ** grow) * zoom;
  // Any bigger and there'd be less room than the smallest window has.
  const most = Math.max(1, times(least));
  return Math.floor(Math.min(wanted, most) * 20 + 1e-6) / 20;
}

/** The steps for zooming, which are much the same as a web browser's. */
export const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** The next zoom that makes a difference, bigger if `way` is 1 and smaller if it's -1. It's the same one if there's no more to go. */
export function nextZoom(label: string, room: { width: number; height: number }, writing: Writing, zoom: number, way: 1 | -1) {
  const now = bigness(label, room, writing, zoom);
  const steps = ZOOMS.filter((z) => (z - zoom) * way > 0);
  if (way < 0) steps.reverse();
  return steps.find((z) => (bigness(label, room, writing, z) - now) * way > 0) ?? zoom;
}
