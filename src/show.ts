// Draws the visuals. This is only loaded when they're first opened.

import butterchurn, { type Preset, type Visualizer } from "butterchurn";
import { engine } from "./engine";
import { convertMilk } from "./milk";
import builtIn from "./visuals.json";

export type Source = "all" | "mine" | "builtIn";
/** The number of a built-in visual, or where one of the user's own is. */
type Pick = number | string;

/** Drawing any bigger than this is hard work for a laptop, and hardly looks different. */
const MOST_PIXELS = 1600 * 900;
/** 60 pictures a second, whatever the screen can do. */
const GAP = 1000 / 60 - 3;

const fileName = (path: string) => path.replace(/^.*[\\/]/, "").replace(/\.milk$/i, "");

export class Show {
  private drawer: Visualizer;
  private sound = new Uint8Array(2048).fill(128);
  private middle = new Uint8Array(1024);
  private asking = false;
  private last = 0;
  private timer = 0;
  private stopped = false;
  private failed = false;
  private choosing = 0;
  private loading: Promise<unknown> = Promise.resolve();
  private showing: Pick | null = null;
  private waiting: Pick[] = [];
  private broken = new Set<Pick>();
  private mine: string[] = [];
  private source: Source = "all";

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
    this.timer = requestAnimationFrame(this.frame);
  }

  private size() {
    const ratio = window.devicePixelRatio;
    const [width, height] = [window.innerWidth * ratio, window.innerHeight * ratio];
    const shrink = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)));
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
    if (time - this.last < GAP) return;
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
        .then((sound) => (this.sound = new Uint8Array(sound)), () => {})
        .finally(() => (this.asking = false));
    }
    const left = this.sound.subarray(0, 1024);
    const right = this.sound.subarray(1024);
    for (let i = 0; i < 1024; i++) this.middle[i] = (left[i] + right[i]) >> 1;
    try {
      this.drawer.render({ audioLevels: { timeByteArray: this.middle, timeByteArrayL: left, timeByteArrayR: right } });
    } catch {
      if (this.showing !== null) this.drop(this.showing);
      this.showing = null;
      void this.next(0);
    }
  };

  /** Chooses which visuals to pick from. */
  from(mine: string[], source: Source) {
    this.mine = mine;
    this.source = source;
    this.waiting = [];
  }

  /** The next one, going through them all in a random order before any comes round again. */
  private pick(): Pick | undefined {
    if (this.waiting.length === 0) {
      const all: Pick[] = [];
      if (this.source !== "builtIn") all.push(...this.mine);
      if (this.source !== "mine" || this.mine.length === 0) all.push(...builtIn.keys());
      const good = all.filter((p) => !this.broken.has(p));
      this.waiting = good.length > 1 ? good.filter((p) => p !== this.showing) : good;
      for (let i = this.waiting.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.waiting[i], this.waiting[j]] = [this.waiting[j], this.waiting[i]];
      }
    }
    return this.waiting.pop();
  }

  private drop(pick: Pick) {
    this.broken.add(pick);
    // A big pack can have hundreds that don't work, which nobody needs to hear about.
    if (typeof pick === "string" && this.mine.length <= 10) this.say(`“${fileName(pick)}” can’t be shown here, so it was skipped.`);
  }

  async next(blend = 2.5) {
    const mine = ++this.choosing;
    const overtaken = () => this.stopped || mine !== this.choosing;
    for (let tries = 0; tries < 20; tries++) {
      const pick = this.pick();
      if (pick === undefined) {
        if (this.source !== "mine") return;
        this.say("None of your visuals can be shown here, so the built-in ones are on.");
        this.source = "builtIn";
        continue;
      }
      try {
        const preset = typeof pick === "number" ? (builtIn[pick].preset as unknown as Preset) : await convertMilk(await engine.visual(pick));
        if (overtaken()) return;
        // One at a time, so it's clear which one a problem belongs to.
        const load = this.loading.then(() => {
          if (overtaken()) return;
          this.failed = false;
          return this.drawer.loadPreset(preset, blend);
        });
        this.loading = load.catch(() => {});
        await load;
        if (overtaken()) return;
        if (!this.failed) {
          this.showing = pick;
          return;
        }
      } catch {
        if (overtaken()) return;
      }
      this.drop(pick);
      blend = 0; // there's nothing good on the screen to blend from
    }
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.timer);
    this.drawer.loseGLContext();
  }
}
