import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  BOTH_WAYS, EFFECTS, FOLLOWS, FRACTALS, LINES, MIRRORS, PLACES, SHAPES, STARTS, canTakeOut, mixIn, otherColours, ownIn, randomName, readLook, surprise, takeOut, writeMilk, type Effect, type Look, type Slider,
} from "./create";
import { engine, type Made, type Now } from "./engine";
import { Icon } from "./icons";
import { choosePicture, isPicture, keepPicture, pictureText, pictureTitle } from "./pictures";
import { SaveBox, type MenuAt, type Question } from "./Popups";
import { FIRST_PAGE, MathsPanel, usesMaths, type Page } from "./MathsPanel";
import type { FromMaths, MathsShowing } from "./MathsWindow";
import { useShow } from "./useShow";

const PICTURES = import.meta.glob<string>("./looks/*.jpg", { eager: true, import: "default" });

const LINE_NAMES = { none: "None", line: "Straight line", twoLines: "Two lines", circle: "Circle", burst: "Burst", scribble: "Scribble" };
const SHAPE_NAMES = { none: "None", triangle: "Triangle", square: "Square", hexagon: "Hexagon", circle: "Circle" };
const FOLLOW_NAMES = { nothing: "Nothing", zoom: "Zoom", spin: "Spin", ripple: "Ripple", line: "Line brightness", shapes: "Shape size", glow: "Glow", effects: "Effects", picture: "Picture size" };
const EFFECT_NAMES: Record<Effect, string> = {
  liquid: "Liquid", currents: "Currents", fractal: "Fractal", mandelbrot: "Mandelbrot", wormhole: "Wormhole", horizon: "Horizon", globe: "Globe",
  glass: "Glass", relief: "3D light", edges: "Neon edges", rays: "Light rays", clouds: "Clouds", rainbow: "Rainbow",
};
const EFFECT_GROUPS: Record<string, Effect[]> = {
  Fractals: ["fractal", "mandelbrot"],
  Flow: ["liquid", "currents"],
  Space: ["wormhole", "horizon", "globe", "glass"],
  "Light and colour": ["relief", "edges", "rays", "clouds", "rainbow"],
};
const FRACTAL_NAMES = { julia: "Julia", trefoil: "Trefoil", ship: "Burning ship", newton: "Newton", rosette: "Rosette", triangle: "Sierpinski", carpet: "Carpet", snowflake: "Snowflake", tree: "Tree", own: "My formula" };
const PLACE_NAMES = { inside: "In the visual", onTop: "On top of it" };

const START_GROUPS: Record<string, string[]> = {
  Space: ["Tunnel", "Wormhole", "Stars", "Planet"],
  Patterns: ["Kaleidoscope", "Rings", "Flower", "Cathedral"],
  Flowing: ["Smoke", "Whirlpool", "Ribbon", "Lava", "Aurora"],
  Fractals: ["Fractal", "Mandelbrot", "Snowflake", "Forest", "Pyramids"],
};

/** A part of a list that opens and closes. The note says what's in use inside. */
function Fold({ title, note = "", big = false, open: first = false, children }: { title: string; note?: string; big?: boolean; open?: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(first);
  return (
    <section className={big ? "fold big" : "fold"}>
      <button aria-expanded={opened} onClick={() => setOpened(!opened)}>
        <Icon name="more" />
        {title}
        <small className="name">{note}</small>
      </button>
      {opened && children}
    </section>
  );
}

/** Where a look came from. */
type Origin = {
  /** How it was to begin with. */
  start: Look;
  /** The starting looks it was made from, if it was. */
  from: string[];
  file: Made | null;
  /** How it was when it was last saved or opened. */
  clean: Look;
};
/** How strong an effect is when it's first added. */
const ADDED = 0.6;

type Step = { look: Look; origin: Origin };

/** Their own picture and maths stay when they try another starting look. */
const startFrom = (name: string, now?: Look): Step => ({
  look: now ? { ...STARTS[name], ...ownIn(now), ...(now.picture && { bass: now.bass }) } : STARTS[name],
  origin: { start: STARTS[name], from: [name], file: null, clean: STARTS[name] },
});
const same = (a: Look, b: Look) => JSON.stringify(a) === JSON.stringify(b);

// Small pictures of the user's own are kept by the window, as they're only for show.
const smallOf = (path: string) => localStorage.getItem(`picture:${path}`);
const keepSmall = (path: string, picture: string) => {
  try {
    localStorage.setItem(`picture:${path}`, picture);
  } catch {
    // It's full, so this one shows its colours instead.
  }
};

type Props = {
  now: Now;
  made: Made[];
  canPlay: boolean;
  onToggle: () => void;
  /** Looks at the folder again. */
  onChanged: () => Promise<Made[]>;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  onClose: () => void;
  say: (text: string) => void;
};

export function Creator({ now, made, canPlay, onToggle, onChanged, onMenu, onAsk, onClose, say }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const show = useShow(canvas, say, (text) => {
    say(text);
    onClose();
  });
  const [step, setStep] = useState<Step>(() => startFrom("Tunnel"));
  const [past, setPast] = useState<Step[]>([]);
  const [comparing, setComparing] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Where the maths is. "out" is in its own window. */
  const [maths, setMaths] = useState<"closed" | "open" | "out">("closed");
  const [page, setPage] = useState<Page>(FIRST_PAGE);
  /** The panels at the sides fold away, to leave more room for the picture. */
  const [sides, setSides] = useState({ looks: true, settings: true });
  const { look, origin } = step;
  const unsaved = !same(look, origin.clean);

  useEffect(() => screen.current?.focus(), []);
  useEffect(() => show?.resize(), [show, maths, sides]);
  const seen = comparing ? origin.start : look;
  useEffect(() => {
    show?.wear(writeMilk(seen)).catch(() => say("That couldn’t be drawn. Undo should put it right."));
  }, [show, seen, say]);

  // Moving one slider is one thing to undo, however many changes it makes on the way.
  const last = useRef({ what: "", at: 0 });
  const go = (next: Step, what = "") => {
    const at = Date.now();
    if (!what || last.current.what !== what || at - last.current.at > 1000) setPast((all) => [...all.slice(-199), step]);
    last.current = { what, at };
    setStep(next);
    setComparing(false);
  };
  const change = (part: Partial<Look>, what?: string) => go({ look: { ...look, ...part }, origin }, what);
  const undo = () => {
    if (past.length === 0) return;
    setStep(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setComparing(false);
    last.current = { what: "", at: 0 };
  };

  const takeAway = (name: string) => {
    const { look: next, start, from } = takeOut(look, origin.start, origin.from, name);
    go({ look: next, origin: { ...origin, start, from, clean: origin.file ? origin.clean : start } });
  };

  // ---- Maths ----

  const tryLesson = (look: Look, title: string) => go({ look, origin: { start: look, from: [title], file: null, clean: look } });
  const movePage = (part: Partial<Page>) => setPage((now) => ({ ...now, ...part }));
  const popOut = () => void engine.openMaths().then(() => setMaths("out"), (e) => say(String(e)));

  // What was half written is no use once the maths has changed. When the panel's there, it sees to that.
  useEffect(() => {
    if (maths === "closed") movePage({ drafts: {} });
  }, [look.own]);

  // How many changes have come from the window. It says so that what's sent back is never older
  // than what's written there.
  const had = useRef(0);
  const showing = useRef<() => void>(() => {});
  showing.current = () => void emitTo("maths", "maths-showing", { look, page, canUndo: past.length > 0, had: had.current } satisfies MathsShowing);
  useEffect(() => {
    if (maths === "out") showing.current();
  }, [maths, look, past]);
  const fromMaths = useRef<(what: FromMaths) => void>(() => {});
  fromMaths.current = (what) => {
    if (what.do === "ready") {
      had.current = 0;
      showing.current();
    } else if (what.do === "page") movePage(what.page);
    else if (what.do === "undo") undo();
    else if (what.do === "change" || what.do === "try") {
      had.current = what.count;
      if (what.do === "change") change(what.part, what.what);
      else tryLesson(what.look, what.title);
    } else {
      void getCurrentWindow().setFocus();
      if (what.do === "save") setSaving(true);
      else setMaths("open");
    }
  };
  useEffect(() => {
    const over = () => void emitTo("maths", "maths-over");
    const stops = [
      listen<FromMaths>("maths-ask", (e) => fromMaths.current(e.payload)),
      listen("maths-closed", () => setMaths((now) => (now === "out" ? "closed" : now))),
    ];
    return () => {
      stops.forEach((stop) => stop.then((off) => off()));
      over(); // it can't do anything without this
    };
  }, []);
  useEffect(() => {
    if (maths !== "out") void emitTo("maths", "maths-over");
  }, [maths]);

  // ---- The user's picture ----

  const addPicture = async (path: string) => {
    try {
      const picture = await choosePicture(path);
      const { look, origin } = latest.current;
      // The first one moves to the bass, so it's plain to see that it can.
      latest.current.go({ look: { ...look, picture, bass: look.picture ? look.bass : "picture" }, origin });
    } catch (e) {
      say(`${typeof e === "string" ? e.replace(/\.$/, "") : "That picture couldn’t be read"}.`);
    }
  };
  const latest = useRef({ look, origin, go, addPicture });
  latest.current = { look, origin, go, addPicture };
  const findPicture = async () => {
    const path = await open({ title: "Add a picture", filters: [{ name: "Pictures", extensions: ["svg", "png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
    if (path) await addPicture(path);
  };
  useEffect(() => {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const path = payload.type === "drop" && payload.paths.find(isPicture);
      if (path) void latest.current.addPicture(path);
    });
    return () => void stop.then((off) => off());
  }, []);
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let old = false;
    setThumb(null);
    if (look.picture) void pictureText(look.picture).then((text) => old || setThumb(text));
    return () => void (old = true);
  }, [look.picture]);

  // ---- The user's own ----

  const own = useMemo(() => made.flatMap((file) => (file.look ? [{ file, look: readLook(file.look) }] : [])), [made]);
  const categories = useMemo(() => [...new Set(own.map((o) => o.file.category))], [own]);
  const save = async (name: string, category: string, by: string, replace: boolean) => {
    const picture = show?.picture();
    if (look.picture) await keepPicture(look.picture);
    const path = await engine.saveVisual(category, name, writeMilk(look, by), replace ? (origin.file?.path ?? null) : null);
    if (picture) keepSmall(path, picture);
    if (replace && origin.file && origin.file.path !== path) localStorage.removeItem(`picture:${origin.file.path}`);
    const file = (await onChanged()).find((m) => m.path === path) ?? null;
    const saved = { ...origin, file, clean: look };
    // Going back to an earlier step still saves to the same file.
    setPast((all) => all.map((s) => (s.origin === origin ? { ...s, origin: saved } : s)));
    setStep({ look, origin: saved });
    say(`Saved “${file?.name ?? name}” in ${file?.category ?? category}.`);
  };
  const remove = (file: Made) =>
    onAsk({
      title: `Delete ${file.name}?`,
      text: "It’ll go in the Recycle Bin.",
      yes: "Delete",
      act: () =>
        void engine
          .deleteVisual(file.path)
          .then(onChanged)
          .then(() => {
            localStorage.removeItem(`picture:${file.path}`);
            const forget = (s: Step) => (s.origin.file?.path === file.path ? { ...s, origin: { ...s.origin, file: null } } : s);
            setPast((all) => all.map(forget));
            setStep(forget);
          })
          .catch((e) => say(String(e))),
    });
  const openFolder = () => void engine.openMyVisuals().catch((e) => say(String(e)));

  const close = () => {
    if (!unsaved) return onClose();
    onAsk({ title: "Leave without saving?", text: "Your changes to this visual will be lost.", yes: "Leave", act: onClose });
  };
  // The window's own X leaves the creator too, rather than closing the whole player.
  const leave = useRef(close);
  leave.current = close;
  useEffect(() => {
    const stop = listen("leave-creator", () => {
      void engine.creating(true);
      leave.current();
    });
    void stop.then(() => engine.creating(true));
    return () => {
      void stop.then((off) => {
        off();
        void engine.creating(false);
      });
    };
  }, []);
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const on = e.target as HTMLElement;
    if (on.closest("select, dialog")) return;
    const typing = on.closest("textarea");
    if (e.key === "Escape" && typing) typing.blur();
    else if (e.key === "Escape") close();
    else if (e.ctrlKey && e.key === "z" && !typing) undo();
    else if (e.ctrlKey && e.key === "s") setSaving(true);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  // ---- Controls ----

  /** What a double-click goes back to: how this one started, or how strong an effect is when it's added. */
  const usual = (name: Slider) => (EFFECTS.includes(name as Effect) && !origin.start[name] ? ADDED : origin.start[name]);
  const slider = (name: Slider, label: string, low = BOTH_WAYS.has(name) ? -1 : 0) => {
    return (
      <label className="setting">
        {label}
        <input
          type="range"
          min={low}
          max={1}
          step={0.01}
          value={look[name]}
          style={{ "--level": `${((look[name] - low) / (1 - low)) * 100}%` } as CSSProperties}
          onChange={(e) => change({ [name]: Number(e.target.value) }, name)}
          onDoubleClick={() => look[name] !== usual(name) && change({ [name]: usual(name) })}
        />
      </label>
    );
  };
  const choice = <K extends "line" | "shape" | "shape2" | "fractalKind" | "fractalKind2" | "picturePlace" | "bass" | "mids" | "treble">(name: K, label: string, from: readonly Look[K][], names: Record<Look[K], string>) => (
    <label className="setting">
      {label}
      <select className="box" value={look[name]} onChange={(e) => change({ [name]: e.target.value })}>
        {from.map((value) => (
          <option key={value} value={value} disabled={(value === "line" && name !== "line" && look.line === "none") || (value === "shapes" && look.shape === "none") || (value === "effects" && !EFFECTS.some((e) => look[e] > 0)) || (value === "picture" && name !== "picturePlace" && !look.picture)}>
            {names[value]}
          </option>
        ))}
      </select>
    </label>
  );
  const swatch = (at: 0 | 1 | 2, label: string) => (
    <input
      type="color"
      aria-label={label}
      title={label}
      value={look.colours[at]}
      onChange={(e) => change({ colours: look.colours.map((c, i) => (i === at ? e.target.value : c)) as Look["colours"] }, `colour${at}`)}
    />
  );

  return (
    <div ref={screen} className="creator" role="dialog" aria-label="Make a visual" tabIndex={-1}>
      <header>
        <h2>Make a visual</h2>
        <small className="name">{origin.file ? `${origin.file.name}, in ${origin.file.category}${unsaved ? " (changed)" : ""}` : `${origin.from.join(" + ")}, not saved yet`}</small>
        <button className="box" disabled={past.length === 0} onClick={undo}>
          <Icon name="undo" />
          Undo
        </button>
        <button className="box" onClick={() => go({ look: surprise(look), origin })}>
          <Icon name="dice" />
          Surprise me
        </button>
        <button className="box main" onClick={() => setSaving(true)}>
          Save
        </button>
        <button className="box" onClick={close}>
          Close
        </button>
      </header>
      <aside className="looks" hidden={!sides.looks}>
        <h2>Start from</h2>
        {Object.entries(START_GROUPS).map(([group, names], i) => (
          <Fold key={group} title={group} note={names.filter((name) => origin.from.includes(name)).join(", ")} open={i === 0}>
            <div className="grid">
              {names.map((name) => (
                <div key={name}>
                  <button aria-pressed={origin.from.includes(name)} onClick={() => go(startFrom(name, look))}>
                    <img src={PICTURES[`./looks/${name}.jpg`]} alt="" />
                    <span>{name}</span>
                  </button>
                  {!origin.from.includes(name) && (
                    <button
                      className="mixIn"
                      aria-label={`Add ${name} to this one`}
                      title={`Add ${name} to this one`}
                      onClick={() => go({ look: mixIn(look, name), origin: { ...origin, from: [...origin.from, name] } })}
                    >
                      <Icon name="plus" />
                    </button>
                  )}
                  {canTakeOut(origin.start, origin.from, name) && (
                    <button className="mixIn" aria-label={`Take ${name} out`} title={`Take ${name} out`} onClick={() => takeAway(name)}>
                      <Icon name="minus" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Fold>
        ))}
        <h2>
          My creations
          <button aria-label="Open the folder" title="Open the folder" onClick={openFolder}>
            <Icon name="open" />
          </button>
        </h2>
        {own.length === 0 && <p className="muted">The ones you save go here.</p>}
        {categories.map((category) => (
          <Fold key={category} title={category || "Other"} note={origin.file?.category === category ? origin.file.name : ""} open>
            <div className="grid">
              {own
                .filter((o) => o.file.category === category)
                .map(({ file, look: saved }) => {
                  const picture = smallOf(file.path);
                  return (
                    saved && (
                      <button
                        key={file.path}
                        title={file.name}
                        aria-pressed={origin.file?.path === file.path}
                        onClick={() => go({ look: saved, origin: { start: saved, from: [], file, clean: saved } })}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onMenu({
                            x: e.clientX,
                            y: e.clientY,
                            items: [
                              { name: "Open the folder", act: openFolder },
                              { name: "Delete…", danger: true, act: () => remove(file) },
                            ],
                          });
                        }}
                      >
                        {picture ? <img src={picture} alt="" /> : <b style={{ background: `radial-gradient(${saved.colours.toReversed().join()})` }} />}
                        <span>{file.name}</span>
                      </button>
                    )
                  );
                })}
            </div>
          </Fold>
        ))}
      </aside>
      <div className="stage">
        <canvas ref={canvas} />
      </div>
      {(["looks", "settings"] as const).map((side) => {
        const does = `${sides[side] ? "Hide" : "Show"} the ${side === "looks" ? "starting looks" : "settings"}`;
        return (
          <button key={side} className={`edge ${side}Edge`} aria-expanded={sides[side]} aria-label={does} title={does} onClick={() => setSides({ ...sides, [side]: !sides[side] })}>
            <Icon name="more" />
          </button>
        );
      })}
      {maths === "open" && <MathsPanel look={look} page={page} onPage={movePage} onChange={change} onTry={tryLesson} onMove={popOut} />}
      <footer>
        <button className="box" disabled={!canPlay} onClick={onToggle}>
          {now.playing ? "Pause" : "Play"}
        </button>
        <button className="box" aria-pressed={comparing} disabled={same(look, origin.start)} onClick={() => setComparing(!comparing)}>
          Compare with start
        </button>
        <button className="box" aria-pressed={maths !== "closed"} title={maths === "out" ? "Bring its window to the front" : "Write your own equations and fractals, with lessons to get you started"} onClick={() => (maths === "out" ? popOut() : setMaths(maths === "open" ? "closed" : "open"))}>
          Maths{usesMaths(look.own) && " •"}
        </button>
        <span className="name">
          {now.playing && now.current ? (
            <>
              Moving to <b>{now.current.title}</b>
            </>
          ) : (
            "Play a song to see it move to the music"
          )}
        </span>
      </footer>
      <aside className="settings" hidden={!sides.settings}>
        <Fold big title="Effects" open>
          {Object.entries(EFFECT_GROUPS).map(([group, effects]) => {
            const on = effects.filter((effect) => look[effect] > 0);
            return (
              <Fold key={group} title={group} note={on.map((effect) => EFFECT_NAMES[effect]).join(", ")}>
                <div className="effects">
                  {effects.map((effect) => (
                    <button key={effect} className="box" aria-pressed={look[effect] > 0} onClick={() => change({ [effect]: look[effect] > 0 ? 0 : ADDED })}>
                      {EFFECT_NAMES[effect]}
                    </button>
                  ))}
                </div>
                {on.map((effect) => (
                  <Fragment key={effect}>
                    {slider(effect, EFFECT_NAMES[effect], 0.05)}
                    {effect === "fractal" && choice("fractalKind", "Kind", [...FRACTALS, "own"], FRACTAL_NAMES)}
                    {effect === "fractal" && choice("fractalKind2", "And", ["none", ...FRACTALS, "own"], { none: "None", ...FRACTAL_NAMES })}
                  </Fragment>
                ))}
              </Fold>
            );
          })}
        </Fold>
        <Fold big title="Movement">
          {slider("zoom", "Zoom")}
          {slider("spin", "Spin")}
          {slider("swirl", "Swirl")}
          {slider("ripple", "Ripple")}
          {slider("drift", "Drift")}
          {slider("trails", "Trails")}
        </Fold>
        <Fold big title="Sound line" note={LINE_NAMES[look.line]}>
          {choice("line", "Style", LINES, LINE_NAMES)}
          {look.line !== "none" && slider("lineSize", "Size")}
          {look.line !== "none" && slider("lineBright", "Brightness")}
        </Fold>
        <Fold big title="Shapes" note={[look.shape !== "none" && SHAPE_NAMES[look.shape], look.shape !== "none" && look.shape2 !== "none" && SHAPE_NAMES[look.shape2], look.stars > 0 && "Stars"].filter(Boolean).join(", ") || "None"}>
          {choice("shape", "Shape", SHAPES, SHAPE_NAMES)}
          {look.shape !== "none" && slider("shapeCount", "How many")}
          {look.shape !== "none" && slider("shapeSize", "Size")}
          {look.shape !== "none" && slider("shapeSpread", "Spread")}
          {look.shape !== "none" && choice("shape2", "And", SHAPES, SHAPE_NAMES)}
          {slider("stars", "Stars")}
        </Fold>
        <Fold big title="Picture" note={look.picture ? pictureTitle(look.picture) : "None"}>
          {look.picture ? (
            <>
              <div className="ownPicture">
                {thumb ? <img src={thumb} alt="" /> : <i />}
                <span className="name">{pictureTitle(look.picture)}</span>
                <button aria-label="Change the picture" title="Change the picture" onClick={() => void findPicture()}>
                  <Icon name="open" />
                </button>
                <button aria-label="Take the picture out" title="Take the picture out" onClick={() => change({ picture: "", bass: look.bass === "picture" ? "zoom" : look.bass, mids: look.mids === "picture" ? "nothing" : look.mids, treble: look.treble === "picture" ? "nothing" : look.treble })}>
                  <Icon name="close" />
                </button>
              </div>
              {choice("picturePlace", "Goes", PLACES, PLACE_NAMES)}
              {slider("pictureSize", "Size")}
              {look.picturePlace === "inside" && slider("pictureSpread", "Spread")}
              {slider("pictureSpin", "Spin")}
              {slider("pictureColour", "Own colours")}
              {slider("pictureStrength", "Strength")}
            </>
          ) : (
            <button className="box addPicture" title="PNG, JPG or SVG. You can also drop one in." onClick={() => void findPicture()}>
              <Icon name="plus" />
              Add a picture
            </button>
          )}
        </Fold>
        <Fold big title="Colour" note={look.mirror ? `${look.mirror} sides` : ""}>
          <div className="setting">
            Colours
            <div className="swatches">
              {swatch(0, "Background")}
              {swatch(1, "Middle")}
              {swatch(2, "Brightest parts")}
              <button aria-label="Other colours" title="Other colours" onClick={() => change({ colours: otherColours(look.colours) })}>
                <Icon name="dice" />
              </button>
            </div>
          </div>
          {slider("glow", "Glow")}
          <label className="setting">
            Mirror
            <select className="box" value={look.mirror} onChange={(e) => change({ mirror: Number(e.target.value) as Look["mirror"] })}>
              {MIRRORS.map((sides) => (
                <option key={sides} value={sides}>
                  {sides === 0 ? "Off" : `${sides} sides`}
                </option>
              ))}
            </select>
          </label>
        </Fold>
        <Fold big title="Follow the music">
          {choice("bass", "Bass", FOLLOWS, FOLLOW_NAMES)}
          {choice("mids", "Mids", FOLLOWS, FOLLOW_NAMES)}
          {choice("treble", "Treble", FOLLOWS, FOLLOW_NAMES)}
          {slider("follow", "How much")}
        </Fold>
      </aside>
      {saving && (
        <SaveBox
          title="Save this visual"
          suggested={["Chill", "Party", "Trippy", "Space"]}
          remember="category"
          signed
          file={origin.file}
          categories={made.map((m) => m.category).filter(Boolean)}
          newName={() => randomName(made.map((m) => m.name))}
          onSave={save}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}
