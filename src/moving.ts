// How the visuals follow the music, and which comes next. It draws nothing, so it can be tested.

import { settingsNow } from "./using.ts";

/** The latest sound from no later than `upTo`. Any older than that is thrown away. */
export function ahead(heard: { at: number; sound: Uint8Array<ArrayBuffer> }[], upTo: number) {
  const next = heard.findIndex((h) => h.at > upTo);
  const last = (next < 0 ? heard.length : next) - 1;
  if (last < 0) return null;
  heard.splice(0, last);
  return heard[0].sound;
}

/** What to show next, to be taken from the end. `times` is how often each comes up before they all start again. */
export function bag<T>(all: T[], showing: T | null, mixed: boolean, times: (one: T) => number, random = Math.random): T[] {
  if (!mixed) {
    const after = showing === null ? 0 : all.indexOf(showing) + 1;
    return [...all.slice(after), ...all.slice(0, after)].reverse();
  }
  const left = all.length > 1 ? all.filter((one) => one !== showing) : all;
  const out = left.flatMap((one) => Array.from({ length: times(one) }, () => one));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  // The same one twice in a row looks stuck, so the second goes somewhere it has no twin beside it.
  for (let i = 1; i < out.length; i++) {
    if (out[i] !== out[i - 1]) continue;
    const j = out.findIndex((one, at) => one !== out[i] && out[at - 1] !== out[i] && out[at + 1] !== out[i] && one !== out[i + 1] && one !== out[i - 1]);
    if (j >= 0) [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type Light = { usual: number; low: number };
/** Follows how bright the picture is, from 0 to 1. */
export function lit(was: Light | null, light: number, seconds: number): Light {
  if (!was) return { usual: light, low: light };
  const near = (from: number, over: number) => from + (light - from) * (1 - Math.exp(-seconds / over));
  return { usual: near(was.usual, 0.4), low: light < was.low ? light : near(was.low, 0.6) };
}
/** How much of its brightness a picture may keep. Something steady keeps it all, and a flash loses most of it. */
export function kept({ usual, low }: Light, light: number) {
  const most = (usual + low) / 2 + 0.05;
  return light > most ? most / light : 1;
}

/** How far from its usual 1 a level goes, after the options have had their say. */
export const pushed = (level: number, much: number) => Math.min(10, Math.max(0, 1 + (level - 1) * much));

/** Notices the big hits of bass, from its level in each picture. */
export class Hits {
  private usual = 1;
  hit = false;
  hear(bass: number, seconds: number) {
    this.hit = bass > 1.2 && bass > this.usual * 1.35;
    this.usual += (bass - this.usual) * (1 - Math.exp(-seconds / 0.25));
  }
}

type Drawn = {
  audio: { timeArrayL: Int8Array; timeArrayR: Int8Array };
  audioLevels: { val: Float32Array; att: Float32Array; updateAudioLevels(fps: number, frame: number): void };
};
/** Butterchurn levels everything out by itself, so turning the sound up or down does nothing. This changes
 * what comes out of that instead: the bass, middle and treble that every visual moves with, and its waves. */
export function follow({ audio, audioLevels }: Drawn) {
  const hits = new Hits();
  const usual = audioLevels.updateAudioLevels.bind(audioLevels);
  audioLevels.updateAudioLevels = (fps, frame) => {
    usual(fps, frame);
    const { val, att } = audioLevels;
    hits.hear(val[0], 1 / Math.max(15, fps || 0));
    const { viHit, viBass, viTreble, viCalm } = settingsNow();
    const hit = viHit * (viCalm ? 0.6 : 1);
    if (hit === 1 && viBass === 1 && viTreble === 1) return;
    [viBass, 1, viTreble].forEach((much, i) => {
      val[i] = pushed(val[i], hit * much);
      att[i] = pushed(att[i], hit * much);
    });
    for (const wave of [audio.timeArrayL, audio.timeArrayR]) for (let i = 0; i < wave.length; i++) wave[i] = Math.max(-127, Math.min(127, wave[i] * hit));
  };
  return hits;
}
