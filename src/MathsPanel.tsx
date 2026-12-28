import { useEffect, useRef, type CSSProperties } from "react";
import { writeMilk, type Look } from "./create";
import { Icon } from "./icons";
import { LESSONS, lessonLook } from "./lessons";
import { BOXES, FORMULA, findTrouble, functionsFor, type Box, type Own } from "./maths";

type Tab = "lessons" | Box | "file";
const TABS: Record<Tab, string> = { lessons: "Lessons", curve: "Curve", place: "Movement", frame: "Every frame", formula: "Fractal", file: "Whole file" };

const MUSIC: [string, string][] = [
  ["time", "seconds since it started"],
  ["bass, mid, treb", "how loud each part of the music is, about 1"],
  ["bass_att, mid_att, treb_att", "the same, but smoother"],
];
const HELP: Record<Box, { what: string; example: string; names: [string, string][] }> = {
  curve: {
    what: "Draws a curve of your own. This runs for each of its 512 dots.",
    example: "n = sample*2*pi\nx = 0.5 + 0.2*cos(n)\ny = 0.5 + 0.2*sin(n)",
    names: [["x, y", "where the dot goes. 0.5 is the middle"], ["a", "how bright it is, from 0 to 1"], ["sample", "which dot it is, from 0 to 1"], ["value1, value2", "the sound, left and right"], ...MUSIC],
  },
  place: {
    what: "Moves the picture. This runs for places all over the screen, so each can move its own way.",
    example: "zoom = 1.02\nrot = 0.03*sin(rad*10 - time)",
    names: [["zoom", "1 is still, 1.02 grows"], ["rot", "turning"], ["dx, dy", "sliding across and down"], ["sx, sy", "stretching, 1 is still"], ["cx, cy", "the middle that it turns round"], ["warp", "rippling"], ["rad, ang", "how far from the middle, and which way"], ["x, y", "the place, from 0 to 1"], ...MUSIC],
  },
  frame: {
    what: "Runs once for every picture. Names you make up here work in the other places too.",
    example: "beat = beat*0.9 + bass_att*0.1\nzoom = 1 + 0.02*beat",
    names: [["zoom, rot, dx, dy", "move the whole picture"], ["wave_x, wave_y", "where the sound line is"], ["wave_a", "how bright the sound line is"], ...MUSIC],
  },
  formula: {
    what: "Says which place each dot, z, is copied from. It’s done over and over, which makes the fractal.",
    example: FORMULA,
    names: [["z", "the dot’s place, 0 in the middle"], ["c", "a number that slowly wanders"], ["i", "goes after the up part, like 0.5i"], ["time", "seconds since it started"], ["bass, mid, treb", "how loud each part of the music is, about 1"]],
  },
};

const inUse = (own: Own, box: Box) => (box === "formula" ? own.formula !== FORMULA : own[box].trim() !== "");
export const usesMaths = (own: Own) => BOXES.some((box) => inUse(own, box));

type WritingProps = { box: Box; own: Own; /** What's typed so far, if it doesn't work yet. */ draft: string | undefined; onDraft: (text: string | undefined) => void; onChange: (own: Own) => void };

/** Somewhere to write. Only maths that works is passed on, so a mistake never spoils the picture. */
function Writing({ box, own, draft, onDraft, onChange }: WritingProps) {
  const text = draft ?? own[box];
  const next = { ...own, [box]: text };
  const trouble = findTrouble(next);
  const write = (typed: string) => {
    const now = { ...own, [box]: typed };
    const wrong = findTrouble(now) !== null;
    onDraft(wrong ? typed : undefined);
    if (!wrong) onChange(now);
  };
  // What was wrong with it may have been put right in one of the other places.
  const mended = useRef(() => {});
  mended.current = () => {
    if (draft !== undefined && !trouble) write(draft);
  };
  useEffect(() => {
    mended.current();
  }, []);
  return (
    <div className="writing">
      <textarea aria-label={TABS[box]} spellCheck={false} autoCapitalize="off" autoCorrect="off" placeholder={HELP[box].example} value={text} onChange={(e) => write(e.target.value)} />
      <p role="status" className={trouble ? "wrong" : "muted"}>
        {trouble ? `${trouble.box === box ? "" : `In ${TABS[trouble.box]}: `}${next[trouble.box].includes("\n") ? `Line ${trouble.line}: ` : ""}${trouble.text}` : text.trim() ? "That works." : "Nothing here yet. Type over the example to start."}
      </p>
    </div>
  );
}

/** Where the user is in the panel. It goes along when the panel moves to its own window or back. */
export type Page = {
  tab: Tab;
  at: { lesson: number; step: number };
  /** The step that's been tried, so can be written in. */
  tried: string;
  /** What's typed so far in the places where it doesn't work yet. */
  drafts: Partial<Own>;
};
export const FIRST_PAGE: Page = { tab: "lessons", at: { lesson: 0, step: 0 }, tried: "", drafts: {} };

type Props = {
  look: Look;
  page: Page;
  onPage: (part: Partial<Page>) => void;
  onChange: (part: Partial<Look>, what?: string) => void;
  /** Swaps the visual for the one in a lesson. */
  onTry: (look: Look, title: string) => void;
  /** Moves it to its own window, or back. */
  onMove: () => void;
  /** Only when it's in its own window. The size is a percentage. */
  own?: { size: number; onSize: (by: number) => void; canUndo: boolean; onUndo: () => void };
};

export function MathsPanel({ look, page, onPage, onChange, onTry, onMove, own: alone }: Props) {
  const { tab, at, tried, drafts } = page;
  const setAt = (at: Page["at"]) => onPage({ at });
  const { own } = look;
  // When the maths changes from outside, by Undo for one, that's what's shown.
  const known = useRef(own);
  useEffect(() => {
    if (known.current !== own) onPage({ drafts: {} });
    known.current = own;
  }, [own]);
  const lesson = LESSONS[at.lesson];
  const step = lesson.steps[at.step];
  const here = `${at.lesson}.${at.step}`;

  const write = (box: Box) => (next: Own) => {
    const isOwn = look.fractal > 0 && (look.fractalKind === "own" || look.fractalKind2 === "own");
    known.current = next;
    onChange({ own: next, ...(box === "formula" && !isOwn && { fractal: look.fractal || 0.8, fractalKind: "own" }) }, box);
  };
  const writing = (box: Box, key: string) => (
    <Writing key={key} box={box} own={own} draft={drafts[box]} onDraft={(text) => text !== drafts[box] && onPage({ drafts: { ...drafts, [box]: text } })} onChange={write(box)} />
  );
  const next = () => setAt(at.step + 1 < lesson.steps.length ? { ...at, step: at.step + 1 } : { lesson: at.lesson + 1, step: 0 });
  const back = () => setAt(at.step > 0 ? { ...at, step: at.step - 1 } : { lesson: at.lesson - 1, step: LESSONS[at.lesson - 1].steps.length - 1 });

  return (
    <section className="maths" aria-label="Maths">
      <div className="tabs">
        {(Object.keys(TABS) as Tab[]).map((name) => (
          <button key={name} aria-pressed={tab === name} onClick={() => onPage({ tab: name })}>
            {TABS[name]}
            {name !== "lessons" && name !== "file" && (inUse(own, name) || drafts[name] !== undefined) && <b title={drafts[name] === undefined ? "In use" : "Not right yet"}>•</b>}
          </button>
        ))}
        <button className="clear" aria-label="Take it all out" title="Take it all out" disabled={!usesMaths(own)} onClick={() => onChange({ own: { curve: "", place: "", frame: "", formula: FORMULA } })}>
          <span>Take it all out</span>
        </button>
        {alone && (
          <>
            <button disabled={!alone.canUndo} onClick={alone.onUndo}>
              Undo
            </button>
            <button aria-label="Smaller writing" title="Smaller writing (Ctrl and -)" onClick={() => alone.onSize(-1)}>
              <small>A</small>
            </button>
            <button aria-label="Bigger writing" title="Bigger writing (Ctrl and +)" onClick={() => alone.onSize(1)}>
              <big>A</big>
            </button>
          </>
        )}
        <button className="move" aria-label={alone ? "Put it back under the picture" : "Open in its own window"} title={alone ? "Put it back under the picture" : "Open in its own window, to have it beside the picture or on another screen"} onClick={onMove}>
          <Icon name={alone ? "putBack" : "popOut"} />
        </button>
      </div>
      <div className="mathsPage" style={{ zoom: (alone?.size ?? 100) / 100 } as CSSProperties}>
        {tab === "lessons" ? (
          <div className="lesson">
            <ol>
              {LESSONS.map(({ title }, i) => (
                <li key={title}>
                  <button aria-label={`${i + 1}. ${title}`} title={title} aria-pressed={i === at.lesson} onClick={() => setAt({ lesson: i, step: 0 })}>
                    {i + 1}.<span>{title}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="reading">
              <div key={here}>
                {step.text.split("\n\n").map((part) => (
                  <p key={part}>{part}</p>
                ))}
                {here === "0.0" && <p className="muted">Trying a step swaps your visual for the lesson’s. Undo brings yours back.</p>}
              </div>
              <footer>
                <button className="box" disabled={here === "0.0"} onClick={back}>
                  Back
                </button>
                <button className="box" disabled={at.lesson === LESSONS.length - 1 && at.step === lesson.steps.length - 1} onClick={next}>
                  Next
                </button>
                <small>
                  {at.step + 1} of {lesson.steps.length}
                </small>
                <button
                  className="box main"
                  onClick={() => {
                    onTry(lessonLook(step), lesson.title);
                    onPage({ tried: here });
                  }}
                >
                  {tried === here ? "Start again" : "Try it"}
                </button>
              </footer>
            </div>
            {tried === here ? writing(step.box, here) : <pre>{step.own[step.box]}</pre>}
          </div>
        ) : tab === "file" ? (
          <pre className="whole">{writeMilk(look).replace(/^\/\/.*\s*$/gm, "").trimEnd()}</pre>
        ) : (
          <div className="own">
            {writing(tab, tab)}
            <div className="names">
              <p>{HELP[tab].what}</p>
              <dl>
                {HELP[tab].names.map(([name, means]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{means}</dd>
                  </div>
                ))}
                <div>
                  <dt>{functionsFor(tab).join(", ")}</dt>
                  <dd>functions, with brackets after them</dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
