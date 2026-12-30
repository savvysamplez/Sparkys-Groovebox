// Cutting a sound into pieces, and putting them on the pads.

import type { Cut, Edit, Pad } from "./engine.ts";
import { SHORTEST, toSample } from "./snippet.ts";

export const PADS = 16;
/** Pads in a bank. The keys 1 to 8 play one bank at a time. */
export const BANK = 8;

/** Where Fill pads cuts: at the drum hits, into so many even parts, or where the user has cut. */
export type Way = "hits" | "mine" | 4 | 8 | 16;

/** How a pad is before it's changed. `start` is what the user wants new ones to be like. */
export const plainPad = (path: string, start?: Partial<Pad>): Pad => ({
  path, part: null, piece: null, pitch: 0, volume: 1, reverse: false, fadeIn: 0, fadeOut: 0, repeat: "off", blend: 0.005, hold: false, keep: false, ...start,
});

export type Piece = {
  /** Counting from 1, in the order they're heard. */
  number: number;
  /** Where it is in the sound, in seconds. */
  from: number;
  to: number;
  /** Where that comes to in the finished sample. */
  part: [number, number];
};

/** Sums with times are a hair out, and that mustn't lose a piece. */
const LEAST = SHORTEST - 1e-6;
const inside = (edit: Edit, cuts: number[]) => cuts.filter((c) => c - edit.from >= LEAST && edit.to - c >= LEAST).sort((a, b) => a - b);

/** The pieces that the part that's kept is cut into. With no cuts in it, that's one. */
export function piecesOf(edit: Edit, cuts: number[]): Piece[] {
  const edges = [edit.from, ...inside(edit, cuts), edit.to];
  const pieces = edges.slice(1).map((to, i) => {
    const from = edges[i];
    const [a, b] = [toSample(edit, from), toSample(edit, to)];
    return { from, to, part: [Math.min(a, b), Math.max(a, b)] as [number, number] };
  });
  if (edit.reverse) pieces.reverse();
  return pieces.map((piece, i) => ({ number: i + 1, ...piece }));
}

/** Cuts the part that's kept into even parts, or fewer if they'd be too short. */
export function evenCuts(edit: Edit, count: number): number[] {
  const long = edit.to - edit.from;
  const parts = Math.max(1, Math.min(count, Math.floor(long / LEAST)));
  return Array.from({ length: parts - 1 }, (_, i) => edit.from + ((i + 1) / parts) * long);
}

/** Adds a cut, or says why it can't. */
export function addCut(edit: Edit, cuts: number[], at: number): number[] | string {
  if (at <= edit.from || at >= edit.to) return "That’s outside the part you’re keeping. Click on the wave where you want the cut.";
  const old = inside(edit, cuts);
  if ([edit.from, ...old, edit.to].some((c) => Math.abs(c - at) < LEAST)) return "There’s a cut there already.";
  if (old.length >= PADS - 1) return `It’s in ${PADS} pieces already, which is as many as there are pads.`;
  return [...old, at].sort((a, b) => a - b);
}

/** Longer than any sample, for one that's kept to its end. */
export const WHOLE = 3600;

/** What a pad does to its file that the studio can do too, or nothing if it plays all of it as it is. */
export function cutOfPad({ part, reverse, volume }: Pad): Cut | undefined {
  if (!part && !reverse && volume === 1) return undefined;
  const [from, to] = part ?? [0, WHOLE];
  return { from, to, reverse, speed: 1, fade: 0, gain: volume };
}
/** Whether a pad does things that the studio can't. */
export const padExtras = ({ pitch, fadeIn, fadeOut, repeat }: Pad) => pitch !== 0 || fadeIn > 0 || fadeOut > 0 || repeat === "backAndForth";

/** What has to be done to a file to make the sound that's open in the sampler, and nothing if it's the
 * same already. It's `null` if that can't be done, so it needs saving first. `baked` is what had been
 * done to the sound that's open when that file was saved. */
export function cutOfWork(baked: { edit: Edit; gain: number } | null, edit: Edit, gain: number): Cut | null | undefined {
  if (!baked) return null;
  const { from, to, reverse, speed, fade } = baked.edit;
  if (baked.gain === gain && JSON.stringify(baked.edit) === JSON.stringify(edit)) return undefined;
  const plain = !reverse && speed === 1 && fade === 0 && baked.gain === 1;
  if (!plain || edit.from < from - 0.001 || edit.to > to + 0.001) return null;
  return { from: Math.max(0, edit.from - from), to: edit.to - from, reverse: edit.reverse, speed: edit.speed, fade: edit.fade, gain };
}

/** The pads that Fill pads uses: all of them, the empty ones, or the bank the keys play. */
export type FillOn = "all" | "empty" | "bank";
/** Whether it can use this one. A pad that already has a piece of the same file counts as empty. */
export const isFree = (pad: Pad | null, slot: number, on: FillOn = "all", bank = 0, path?: string) =>
  !pad?.keep && (on === "all" || (on === "bank" ? Math.floor(slot / BANK) === bank : !pad || (!!pad.part && pad.path === path)));
export const freePads = (pads: (Pad | null)[], on?: FillOn, bank?: number, path?: string) => pads.filter((p, i) => isFree(p, i, on, bank, path)).length;

export type Filling = { on?: FillOn; bank?: number; start?: Partial<Pad> };
/** Puts the pieces on every pad that's free, and takes old pieces off the ones that are left over. */
export function fillPads(pads: (Pad | null)[], path: string, pieces: Piece[], { on, bank, start }: Filling = {}): { pads: (Pad | null)[]; first: number; used: number } {
  let used = 0;
  let first = -1;
  const filled = pads.map((old, i) => {
    if (!isFree(old, i, on, bank, path)) return old;
    const piece = pieces[used];
    if (!piece) return old?.part ? null : old;
    used++;
    if (first < 0) first = i;
    return { ...plainPad(path, start), part: piece.part, piece: piece.number };
  });
  return { pads: filled, first, used };
}

/** Puts back what was on the pads before `path` filled them, but leaves what the user has put on or kept since. */
export const unfillPads = (now: (Pad | null)[], before: (Pad | null)[], path: string | undefined) =>
  now.map((pad, i) => (pad?.keep || before[i]?.keep || (pad && !(pad.path === path && pad.part)) ? pad : before[i]));

const near = (a: number, b: number) => Math.abs(a - b) < 0.003;

const isPiece = (pad: Pad | null, path: string | undefined, { part }: Piece) => !!pad?.part && pad.path === path && near(pad.part[0], part[0]) && near(pad.part[1], part[1]);

/** Numbers the pieces on the pads again, for when the sample was turned round or cut shorter. */
export const numberPads = (pads: (Pad | null)[], path: string, pieces: Piece[]) =>
  pads.map((pad) => {
    const number = pieces.find((p) => isPiece(pad, path, p))?.number;
    return pad && number && number !== pad.piece ? { ...pad, piece: number } : pad;
  });

/** Which pad has this piece, counting from 0. If none has, it goes by its number. */
export function padOf(pads: (Pad | null)[], path: string | undefined, piece: Piece): number {
  const found = pads.findIndex((p) => isPiece(p, path, piece));
  return found < 0 ? piece.number - 1 : found;
}

/** The cuts between the pieces of a file that are on the pads, for when it's opened again. */
export function cutsOnPads(pads: (Pad | null)[], path: string): number[] {
  const edges = pads.flatMap((p) => (p?.path === path && p.part ? p.part : [])).sort((a, b) => a - b);
  const all = edges.filter((e, i) => i === 0 || !near(e, edges[i - 1]));
  // The first and last are the ends of the pieces, unless there's more of the file past them.
  return all.filter((e) => e > 0.003);
}
