// Draws the visuals. This is only loaded when they're first opened.

import butterchurn, { type Preset, type Visualizer } from "butterchurn";
import { madeBy } from "./create";
import { engine } from "./engine";
import { convertMilk } from "./milk";
import { pictureText } from "./pictures";
import { BUILT_IN, OURS } from "./builtIn";
import { isDue } from "./frames";
import { ahead, bag, follow, kept, lit, type Hits, type Light } from "./moving";
import { kindsOn } from "./settings";
import { settingsNow } from "./using";

/** All of them, only the user's, only the built-in ones, only favourites, or one category of the built-in ones. */
export type Source = "all" | "mine" | "builtIn" | "liked" | `built:${string}`;
/** Where one of the user's own is, or for a built-in one its category and number. */
type Pick = string | { set: string; at: number };
type BuiltIn = { name: string; preset: Preset };

/** The built-in visuals, a file for each category. Each is only loaded once something in it comes up. */
const SETS = import.meta.glob<BuiltIn[]>("./visuals/*.json", { import: "default" });
/** Every built-in one has the same `Pick` each time, so they can be told apart. */
const picks = new Map(BUILT_IN.map(({ id, count }) => [id, Array.from({ length: count }, (_, at) => ({ set: id, at }))]));

/** What each is kept as when it's a favourite. */
const nameOf = (pick: Pick) => (typeof pick === "string" ? pick : `${pick.set}:${pick.at}`);

/** What's shown for a picture that's gone. */
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const fileName = (path: string) => path.replace(/^.*[\\/]/, "").replace(/\.milk$/i, "");

export class Show {
  /** Told what's showing now, who made it if that's known, and what it's kept as when it's a favourite. */
  onShowing: (name: string, by: string, id: string) => void = () => {};
  private drawer: Visualizer;
  private sound = new Uint8Array(2048).fill(128);
  /** The latest of it, for when the picture is to move later. */
  private heard: { at: number; sound: Uint8Array<ArrayBuffer> }[] = [];
  private hits: Hits;
  /** How bright it has been, and a tiny copy of the picture to see that with. */
  private light: Light | null = null;
  private tiny: CanvasRenderingContext2D | null = null;
  /** Wants telling at the next big hit of bass. */
  private onHit: (() => void) | null = null;
  private middle = new Uint8Array(1024);
  private asking = false;
  private last = 0;
  private timer = 0;
  private stopped = false;
  /** Only showing the one that's being made. */
  private single = false;
  private wanted: string | null = null;
  private wearing = false;
  private failed = false;
  private choosing = 0;
  private loading: Promise<unknown> = Promise.resolve();
  private showing: Pick | null = null;
  private faded: HTMLCanvasElement | null = null;
  private waiting: Pick[] = [];
  private broken = new Set<Pick>();
  private mine: string[] = [];
  private source: Source = "all";
  private liked: string[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private say: (text: string) => void,
    private gone: () => void,
  ) {
    const [width, height] = this.size();
    canvas.width = width;
    canvas.height = height;
    this.drawer = butterchurn.createVisualizer(null, canvas, { width, height, onlyUseWASM: true });
    // Butterchurn doesn't say when a visual's shaders are no good, so look for it here.
    const { gl } = this.drawer;
    const link = gl.linkProgram.bind(gl);
    gl.linkProgram = (program) => {
      link(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) this.failed = true;
    };
    this.hits = follow(this.drawer.renderer);
    this.timer = requestAnimationFrame(this.frame);
  }

  /** The sharper it is, the harder it is to draw, so it's only as big as the options say. */
  private size() {
    const most = settingsNow().viSharp || Infinity;
    const ratio = window.devicePixelRatio;
    const box = this.canvas.getBoundingClientRect();
    const [width, height] = [box.width * ratio, box.height * ratio];
    const shrink = Math.min(1, Math.sqrt(most / (width * height)));
    return [Math.max(2, Math.round(width * shrink)), Math.max(2, Math.round(height * shrink))];
  }

  resize() {
    const [width, height] = this.size();
    if (width === this.canvas.width && height === this.canvas.height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.drawer.setRendererSize(width, height);
  }

  private frame = (time: number) => {
    if (this.stopped) return;
    this.timer = requestAnimationFrame(this.frame);
    const { viFrames, viLate } = settingsNow();
    if (!isDue(time, this.last, viFrames)) return;
    const gap = time - this.last;
    this.last = time;
    if (this.drawer.gl.isContextLost()) {
      this.stop();
      this.gone();
      return;
    }
    if (!this.asking) {
      this.asking = true;
      engine
        .heard()
        .then((sound) => this.heard.push({ at: performance.now(), sound: new Uint8Array(sound) }), () => {})
        .finally(() => (this.asking = false));
    }
    this.sound = ahead(this.heard, performance.now() - viLate) ?? this.sound;
    this.draw();
    this.shade(gap);
    if (this.hits.hit) this.onHit?.();
  };

  /** Brighter or darker, and without sudden jumps if that's wanted. */
  private shade(gap: number) {
    const { viBright, viCalm } = settingsNow();
    let shown = viBright / 100;
    if (viCalm) {
      this.tiny ??= Object.assign(document.createElement("canvas"), { width: 16, height: 9 }).getContext("2d", { willReadFrequently: true });
      this.tiny!.drawImage(this.canvas, 0, 0, 16, 9);
      const { data } = this.tiny!.getImageData(0, 0, 16, 9);
      let light = 0;
      for (let i = 0; i < data.length; i += 4) light += (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
      light /= data.length / 4;
      this.light = lit(this.light, light, Math.min(gap / 1000, 1));
      shown *= kept(this.light, light);
    } else this.light = null;
    const filter = shown === 1 ? "" : `brightness(${shown.toFixed(3)})`;
    if (this.canvas.style.filter !== filter) this.canvas.style.filter = filter;
  }

  /** Calls it at the next big hit of bass, or after a few seconds if there isn't one. */
  onBeat(act: () => void) {
    const over = () => {
      clearTimeout(timer);
      if (this.onHit === over) this.onHit = null;
      if (!this.stopped) act();
    };
    const timer = setTimeout(over, 4000);
    this.onHit = over;
  }

  /** Gets a visual ready to show, with the user's picture if it has one. */
  private async ready(milk: string) {
    const preset = await convertMilk(milk);
    const { samplers } = this.drawer.renderer.image;
    for (const [, name, width, height] of milk.matchAll(/sampler sampler_(pic_\w*?(\d+)x(\d+)_[0-9a-f]{8});/g)) {
      if (samplers[name]) continue;
      const data = await pictureText(name);
      if (!data && this.single) this.say("The picture for this one isn’t in My Visuals any more.");
      this.drawer.loadExtraImages({ [name]: data ? { data, width: Number(width), height: Number(height) } : { data: NOTHING, width: 1, height: 1 } });
      for (let waits = 0; !samplers[name] && waits < 100 && !this.stopped; waits++) await new Promise((r) => setTimeout(r, 10));
    }
    return preset;
  }

  private draw() {
    const left = this.sound.subarray(0, 1024);
    const right = this.sound.subarray(1024);
    for (let i = 0; i < 1024; i++) this.middle[i] = (left[i] + right[i]) >> 1;
    try {
      this.drawer.render({ audioLevels: { timeByteArray: this.middle, timeByteArrayL: left, timeByteArrayR: right } });
    } catch {
      if (this.single) return;
      if (this.showing !== null) this.drop(this.showing);
      this.showing = null;
      void this.next(0);
    }
  }

  /** Shows one that's being made. When changes come quickly, only the latest is shown. */
  async wear(milk: string) {
    this.single = true;
    this.wanted = milk;
    if (this.wearing) return;
    this.wearing = true;
    try {
      while (this.wanted !== null && !this.stopped) {
        const next: string = this.wanted;
        this.wanted = null;
        await this.drawer.loadPreset(await this.ready(next), 0);
      }
    } finally {
      this.wearing = false;
    }
  }

  /** A small picture of what's showing. */
  picture() {
    this.draw(); // it can only be copied straight after it's drawn
    const small = document.createElement("canvas");
    small.width = 200;
    small.height = 112;
    const { width, height } = this.canvas;
    const scale = Math.max(small.width / width, small.height / height);
    small.getContext("2d")!.drawImage(this.canvas, (small.width - width * scale) / 2, (small.height - height * scale) / 2, width * scale, height * scale);
    return small.toDataURL("image/jpeg", 0.8);
  }

  /** Chooses which visuals to pick from. */
  from(mine: string[], source: Source) {
    this.mine = mine;
    this.source = source;
    this.waiting = [];
  }
  /** Which are favourites. The ones already waiting stay, unless only favourites are wanted. */
  likes(liked: string[]) {
    this.liked = liked;
    if (this.source === "liked") this.waiting = [];
  }
  /** Chooses again, as the options have changed. */
  again() {
    this.waiting = [];
  }

  /** The next one, going through them all before any comes round again. */
  private pick(): Pick | undefined {
    if (this.waiting.length === 0) {
      const s = settingsNow();
      const mixed = s.viOrder === "mixed";
      const kinds = kindsOn(s, [...picks.keys()]);
      const all: Pick[] = [];
      if (this.source !== "builtIn" && !this.source.startsWith("built:")) all.push(...this.mine);
      for (const [id, set] of picks) if (this.source === `built:${id}` || this.source === "liked" || (kinds.includes(id) && (this.source === "all" || this.source === "builtIn")) || (this.source === "mine" && this.mine.length === 0)) all.push(...set);
      const liked = (p: Pick) => this.liked.includes(nameOf(p));
      const good = all.filter((p) => !this.broken.has(p) && (this.source !== "liked" || liked(p)));
      this.waiting = bag(good, this.showing, mixed, (p) => (mixed && this.source !== "liked" && liked(p) ? s.viLiked : 1));
    }
    return this.waiting.pop();
  }

  private drop(pick: Pick) {
    this.broken.add(pick);
    // A big pack can have hundreds that don't work, which nobody needs to hear about.
    if (typeof pick === "string" && this.mine.length <= 10) this.say(`“${fileName(pick)}” can’t be shown here, so it was skipped.`);
  }

  async next(blend = settingsNow().viBlend) {
    const mine = ++this.choosing;
    const overtaken = () => this.stopped || mine !== this.choosing;
    for (let tries = 0; tries < 20; tries++) {
      const pick = this.pick();
      if (pick === undefined) {
        if (this.source !== "mine" && this.source !== "liked") return;
        this.say(`None of your ${this.source === "liked" ? "favourites" : "visuals"} can be shown here, so the built-in ones are on.`);
        this.source = "builtIn";
        continue;
      }
      try {
        const text = typeof pick === "string" ? await engine.visual(pick) : "";
        const own = typeof pick === "string" ? null : (await SETS[`./visuals/${pick.set}.json`]())[pick.at];
        const preset = own ? own.preset : await this.ready(text);
        if (overtaken()) return;
        // One at a time, so it's clear which one a problem belongs to.
        const load = this.loading.then(() => {
          if (overtaken()) return;
          this.failed = false;
          // Ours draw in their own way, which doesn't blend with the others, so one picture fades into the next instead.
          const fades = blend > 0 && [pick, this.showing].some((p) => p !== null && typeof p !== "string" && OURS.includes(p.set));
          if (fades) this.fade(blend);
          return this.drawer.loadPreset(preset, fades ? 0 : blend);
        });
        this.loading = load.catch(() => {});
        await load;
        if (overtaken()) return;
        if (!this.failed) {
          this.showing = pick;
          this.onShowing(own ? own.name : fileName(pick as string), madeBy(text), nameOf(pick));
          return;
        }
      } catch {
        if (overtaken()) return;
      }
      this.drop(pick);
      blend = 0; // there's nothing good on the screen to blend from
    }
  }

  /** Leaves what's on the screen now on top, and lets it fade away. */
  private fade(seconds: number) {
    this.draw(); // it can only be copied straight after it's drawn
    const old = document.createElement("canvas");
    old.width = this.canvas.width;
    old.height = this.canvas.height;
    old.getContext("2d")!.drawImage(this.canvas, 0, 0);
    old.className = "fading";
    this.faded?.remove();
    this.faded = old;
    this.canvas.after(old);
    // The new one can take a moment to get ready, and the fade waits for its first picture.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const going = old.animate([{ opacity: 1 }, { opacity: 0 }], { // Two pictures at once look muddled for longer than this.
          duration: Math.max(Math.min(seconds, 1.5), seconds * 0.6) * 1000, easing: "ease-in-out", fill: "forwards" });
        void going.finished.then(() => old.remove(), () => old.remove());
      }),
    );
  }

  stop() {
    this.stopped = true;
    this.onHit = null;
    this.faded?.remove();
    cancelAnimationFrame(this.timer);
    this.drawer.loseGLContext();
  }
}
