// Where the user chooses how the whole app looks. The sums are in theme.ts, and it changes as they choose.

import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { engine, type View } from "./engine";
import { Icon } from "./icons";
import { Naming, type MenuAt, type Question } from "./Popups";
import { changed, checked, coloursOf, fromText, GROOVEBOX, hardToRead, isReady, nudged, PARTS, PLAIN, READY, sameName, sixteenOf, surprise, toText, type Part, type Theme } from "./theme";
import { wear } from "./themed";
import { tip, Tool } from "./Tip";

export type ThemeProps = {
  view: View;
  attempt: (work: Promise<unknown>) => void;
  onChange: (part: Partial<View>) => void;
  onMenu: (menu: MenuAt) => void;
  onAsk: (question: Question) => void;
  say: (text: string) => void;
};
type Now = { theme: Theme; draft: Theme | null };
type Saved = Theme & { path: string };

const same = (a: Theme | null, b: Theme | null) => !!a && !!b && toText(plain(a)) === toText(plain(b));
/** Without where its file is. Going through the check also puts everything in the same order. */
const plain = (theme: Theme) => checked(theme)!;

/** Changes this close together, to the same thing, are undone as one. */
const TOGETHER = 900;
/** What can be undone. It's kept here so that it lasts when Options is closed. */
let past: Now[] = [];

const SLIDERS = [
  ["contrast", "Contrast", "Soft", "Strong"],
  ["colour", "Colour", "Calm", "Bright"],
  ["corners", "Corners", "Square", "Round"],
] as const;
const MAIN = [
  ["ground", "Background", "Everything else follows it"],
  ["main", "Main colour", "What’s playing and chosen"],
  ["second", "Second colour", "What’s next and switched on"],
] as const;

export function ThemePanel({ view, attempt, onChange, onMenu, onAsk, say }: ThemeProps) {
  const [{ theme, draft }, setNow] = useState<Now>(() => ({ theme: checked(view.theme) ?? GROOVEBOX, draft: checked(view.themeDraft) }));
  const [saved, setSaved] = useState<Saved[]>([]);
  const [every, setEvery] = useState(false);
  const [naming, setNaming] = useState(false);
  const last = useRef({ what: "", at: 0 });

  // The settings are written once things have been still for a moment, or when Options closes.
  const unwritten = useRef<Now | null>(null);
  const timer = useRef(0);
  const write = useCallback(() => {
    clearTimeout(timer.current);
    if (unwritten.current) onChange({ theme: unwritten.current.theme, themeDraft: unwritten.current.draft });
    unwritten.current = null;
  }, [onChange]);
  useEffect(() => write, [write]);

  const show = (now: Now) => {
    setNow(now);
    wear(now.theme);
    unwritten.current = now;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(write, 400);
  };
  /** Shows it, and remembers what was there. `what` is what's being changed. */
  const go = (now: Now, what: string) => {
    const at = performance.now();
    if (!what || what !== last.current.what || at - last.current.at > TOGETHER) past = [...past.slice(-49), { theme, draft }];
    last.current = { what, at };
    show(now);
  };
  const edit = (part: Partial<Theme>, what = "") => {
    const next = plain(changed(theme, part, saved));
    go({ theme: next, draft: next }, what);
  };
  const undo = () => {
    const before = past.at(-1);
    past = past.slice(0, -1);
    last.current.what = "";
    if (before) show(before);
  };

  // ---- The ones that are files ----

  const load = useCallback(async () => {
    const all = await engine.themes();
    const good = all.flatMap(({ path, name, text }) => {
      const theme = fromText(text, name);
      return theme ? [{ ...theme, path }] : [];
    });
    setSaved(good);
    return good;
  }, []);
  useEffect(() => attempt(load()), [attempt, load]);

  /** A ready-made one keeps its name to itself. */
  const allowed = (name: string) => (isReady(name) ? `My ${name}` : name);
  const save = async (wanted: string) => {
    const name = allowed(wanted);
    const kept = { ...plain(theme), name };
    const old = saved.find((s) => sameName(s.name, name));
    const path = await engine.saveTheme(name, toText(kept), old?.path ?? null);
    const all = await load();
    // Some letters can't be in a file's name, so it may be called something a little different.
    const now = all.find((s) => s.path === path) ?? kept;
    go({ theme: plain(now), draft: same(draft, theme) ? null : draft }, "");
    say(`${now.name} is saved.`);
  };
  const bring = async () => {
    const path = await open({ title: "Open a theme", filters: [{ name: "Groovebox themes", extensions: ["groovetheme"] }] });
    if (typeof path !== "string") return;
    const file = path.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/, "");
    const theme = fromText(await engine.openTheme(path), file);
    if (!theme) return say("That file isn’t a Groovebox theme.");
    let mine = saved.find((s) => s.path === path);
    if (!mine) {
      // One with the same name isn't lost: the new one gets a number.
      let name = allowed(theme.name.slice(0, 50));
      for (let n = 2; saved.some((s) => sameName(s.name, name)); n++) name = `${allowed(theme.name.slice(0, 50))} ${n}`;
      const kept = await engine.saveTheme(name, toText({ ...theme, name }), null);
      mine = (await load()).find((s) => s.path === kept);
    }
    go({ theme: mine ? plain(mine) : theme, draft }, "");
  };
  const askDelete = (one: Saved) =>
    onAsk({
      title: "Delete this theme?",
      text: `${one.name} will go to the Recycle Bin.`,
      yes: "Delete",
      act: () => attempt(engine.deleteTheme(one.path).then(load)),
    });

  // ---- What shows ----

  const colours = coloursOf(theme);
  const moved = nudged(theme);
  const hard = hardToRead(theme);
  const sixteen = sixteenOf(theme);
  const without = (part: Part) => {
    const { [part]: _, ...rest } = theme.every ?? {};
    return rest;
  };
  const picture = (one: Theme, note?: string, own?: Saved) => (
    <button
      key={own?.path ?? note ?? one.name}
      className="themeTile"
      aria-pressed={note ? same(one, theme) : same(one, theme) && !same(draft, theme)}
      onClick={() => same(one, theme) || go({ theme: plain(one), draft }, "")}
      onContextMenu={
        own &&
        ((e) => {
          e.preventDefault();
          onMenu({
            x: e.clientX, y: e.clientY,
            items: [
              { name: "Show my themes in their folder", act: () => attempt(engine.openMyThemes()) },
              "line",
              { name: "Delete…", danger: true, act: () => askDelete(own) },
            ],
          });
        })
      }
    >
      <Small theme={one} />
      <span>
        {one.name}
        {(note || own) && <small>{note ?? "mine"}</small>}
      </span>
    </button>
  );

  return (
    <section className="theming" aria-label="Theme">
      <header>
        <h2>
          <Icon name="theme" />
          Theme
        </h2>
        <Tool icon="undo" name="Undo" off={!past.length} onClick={undo} />
        <Tool icon="dice" name="Surprise me" hint="A new theme out of the hat." onClick={() => { const next = plain(surprise()); go({ theme: next, draft: next }, ""); }} />
        <Tool icon="save" name="Save this theme" hint="It’s one small file in My Themes, so you can send it to a friend." onClick={() => setNaming(true)} />
        <Tool icon="open" name="Open a theme" hint="One you’ve been sent." onClick={() => attempt(bring())} />
      </header>

      <h4>Choose one</h4>
      <div className="themeTiles">
        {READY.map((one) => picture(one))}
        {saved.map((one) => picture(one, undefined, one))}
        {draft && picture(draft, "not saved")}
      </div>

      <h4>Make it yours</h4>
      <div className="themePicks">
        {MAIN.map(([part, name, hint]) => (
          <label key={part}>
            <input type="color" value={theme[part]} onChange={(e) => e.target.value !== theme[part] && edit({ [part]: e.target.value }, part)} />
            <span>
              {name}
              <small>{moved[part] ? "Moved a little, so everything can be read" : hint}</small>
            </span>
          </label>
        ))}
      </div>
      <div className="themeSliders">
        {SLIDERS.map(([part, name, low, high]) => (
          <label key={part}>
            <span>{name}</span>
            <small>{low}</small>
            <input
              type="range" min={0} max={1} step={0.01} value={theme[part]}
              style={{ "--level": `${theme[part] * 100}%` } as CSSProperties}
              onChange={(e) => edit({ [part]: Number(e.target.value) }, part)}
              onDoubleClick={() => theme[part] !== PLAIN[part] && edit({ [part]: PLAIN[part] })}
            />
            <small>{high}</small>
          </label>
        ))}
      </div>

      <div className="fold themeFold">
        <button aria-expanded={every} onClick={() => setEvery(!every)}>
          <Icon name="more" />
          <b>Every colour</b>
        </button>
        {every && (
          <>
            <div className="themeParts">
              {PARTS.map(([part, name]) => (
                <div key={part}>
                  <label>
                    <input type="color" value={colours[part]} onChange={(e) => e.target.value !== colours[part] && edit({ every: { ...theme.every, [part]: e.target.value } }, part)} />
                    <span>
                      {name}
                      {hard.includes(part) && <small className="wrong">Hard to read</small>}
                    </span>
                  </label>
                  {theme.every?.[part] && <Tool icon="undo" name="Put it back" hint="It follows the main choices again." onClick={() => edit({ every: without(part) })} />}
                </div>
              ))}
            </div>
            <div className="themeSixteen">
              <span>
                Your sixteen
                <small>For samples and pads</small>
              </span>
              {sixteen.map((hex, i) => (
                <input key={i} type="color" aria-label={`Colour ${i + 1}`} {...tip(`Colour ${i + 1}`)} value={hex} onChange={(e) => e.target.value !== hex && edit({ sixteen: sixteen.map((old, n) => (n === i ? e.target.value : old)) }, `sixteen${i}`)} />
              ))}
              {theme.sixteen && <Tool icon="undo" name="Put them back" onClick={() => edit({ sixteen: undefined })} />}
            </div>
          </>
        )}
      </div>
      {naming && (
        <Naming
          title="Save this theme"
          label="Its name"
          yes="Save"
          start={allowed(theme.name)}
          text={(name) => (isReady(name) ? `${name} is a ready-made one, so yours will be called ${allowed(name)}.` : saved.some((s) => sameName(s.name, name)) ? "It’ll take the place of the one you have with that name." : "It’ll be with the others, under Choose one.")}
          onName={(name) => attempt(save(name))}
          onClose={() => setNaming(false)}
        />
      )}
    </section>
  );
}

/** What the app looks like in a theme, small. */
function Small({ theme }: { theme: Theme }) {
  const c = coloursOf(theme);
  const style = Object.fromEntries((["ground", "panel", "line", "ink", "quiet", "wave", "button", "nextRow", "second", "main"] as const).map((name) => [`--${name}`, c[name]]));
  return (
    <span className="themeSmall" style={style as CSSProperties} aria-hidden="true">
      <u />
      <s>
        <b />
        <b />
        <b />
      </s>
      <span>
        <em />
        <i />
        <i className="on" />
        <i />
        <i className="chosen" />
      </span>
    </span>
  );
}
