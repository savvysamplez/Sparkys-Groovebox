// Reads the maths that people write for their own visuals, says what's wrong with it in plain
// words, and turns it into what Milkdrop understands. Nothing gets into a file without being
// read here first, so whatever is typed can't break the rest of the visual.

/** The places that maths can go. */
export type Own = { curve: string; place: string; frame: string; formula: string };
export type Box = keyof Own;
export const BOXES: Box[] = ["curve", "place", "frame", "formula"];
export const FORMULA = "z^2 + c";
/** Plenty for a person to write, and never enough to slow the drawing down. */
export const LONGEST: Record<Box, number> = { curve: 2000, place: 2000, frame: 2000, formula: 200 };

type Part =
  | { kind: "number"; value: string }
  | { kind: "name"; name: string; line: number }
  | { kind: "minus" | "not"; of: Part }
  | { kind: "sum"; sign: string; left: Part; right: Part; line: number }
  | { kind: "call"; name: string; of: Part[]; line: number };
type Line = { to: string; is: Part; line: number };

export class Mistake extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(message);
    this.line = line;
  }
}

const MUSIC = ["bass", "mid", "treb", "bass_att", "mid_att", "treb_att"];
const MOVES = ["zoom", "rot", "warp", "cx", "cy", "dx", "dy", "sx", "sy"];
/** What each place can change, and what it can only look at. */
export const NAMES: Record<Box, { set: string[]; read: string[] }> = {
  curve: { set: ["x", "y", "a"], read: ["sample", "value1", "value2", "time", ...MUSIC, "pi"] },
  place: { set: MOVES, read: ["x", "y", "rad", "ang", "time", ...MUSIC, "pi"] },
  frame: { set: [...MOVES, "wave_x", "wave_y", "wave_a"], read: ["time", ...MUSIC, "pi"] },
  formula: { set: [], read: ["z", "c", "i", "time", "bass", "mid", "treb", "pi"] },
};
/** The functions, and how many numbers each one takes. */
const FUNCTIONS: Record<string, number> = {
  sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, atan2: 2, sqrt: 1, sqr: 1, pow: 2, exp: 1, log: 1,
  abs: 1, min: 2, max: 2, sign: 1, floor: 1, if: 3, above: 2, below: 2, equal: 2,
};
const FORMULA_FUNCTIONS: Record<string, number> = { sin: 1, cos: 1, exp: 1, sqrt: 1, sqr: 1, abs: 1, conj: 1 };
export const functionsFor = (box: Box) => Object.keys(box === "formula" ? FORMULA_FUNCTIONS : FUNCTIONS);

const PRIORITY: Record<string, number> = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
const TOKEN = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?:\d+\.?\d*|\.\d+)|[a-z_]\w*|[-+*/]=|[<>=!]=|&&|\|\||[^]/gi;

type Token = { text: string; line: number; /** Straight after the one before, with no space. */ joined: boolean };

function split(text: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let joined = false;
  for (const [piece] of text.matchAll(TOKEN)) {
    const gap = /^(\s|\/[/*])/.test(piece);
    if (!gap) tokens.push({ text: piece.toLowerCase(), line, joined });
    joined = !gap;
    line += piece.split("\n").length - 1;
  }
  return tokens;
}

const isNumber = (text = "") => /^[\d.]*\d\.?$/.test(text);
const isName = (text = "") => /^[a-z_]/.test(text);

class Reader {
  private at = 0;
  private deep = 0;
  private tokens: Token[];
  private functions: Record<string, number>;
  constructor(tokens: Token[], functions: Record<string, number>) {
    this.tokens = tokens;
    this.functions = functions;
  }

  private get next(): string | undefined {
    return this.tokens[this.at]?.text;
  }
  private is(text: string) {
    return this.next === text;
  }
  private get line() {
    return (this.tokens[this.at] ?? this.tokens[this.tokens.length - 1])?.line ?? 1;
  }
  private wrong(message: string): never {
    throw new Mistake(message, this.line);
  }
  private expect(text: string, message: string) {
    if (!this.is(text)) this.wrong(message);
    this.at++;
  }

  lines(): Line[] {
    const lines: Line[] = [];
    while (this.at < this.tokens.length) {
      if (this.next === ";") {
        this.at++;
        continue;
      }
      const { text: to, line } = this.tokens[this.at++];
      const sign = this.next;
      if (!isName(to) || !sign || !/^[-+*/]?=$/.test(sign)) {
        throw new Mistake(`Each line starts with a name and an equals sign, like “x = 0.5”. This one starts with “${to}”.`, line);
      }
      this.at++;
      const is = this.sum();
      lines.push({ to, line, is: sign === "=" ? is : { kind: "sum", sign: sign[0], left: { kind: "name", name: to, line }, right: is, line } });
      const after = this.tokens[this.at];
      // A new line is as good as a semicolon.
      if (after && after.text !== ";" && after.line === this.tokens[this.at - 1].line) this.unexpected();
    }
    return lines;
  }

  whole(): Part {
    if (this.tokens.length === 0) this.wrong("It needs a formula, like “z^2 + c”.");
    const part = this.sum();
    if (this.next === ";") this.at++;
    if (this.next === "=") this.wrong("Leave out the “z =”. Just write what comes after it.");
    if (this.next !== undefined) this.unexpected();
    return part;
  }

  private unexpected(): never {
    if (this.next === ")") this.wrong("There’s a “)” with no “(” to go with it.");
    if (this.next === "=") this.wrong("There’s an extra “=”. To ask if two things are the same, use “==”.");
    this.wrong(`Something’s missing before “${this.next}”, such as a sign like + or *.`);
  }

  private sum(least = 1): Part {
    if (++this.deep > 60) this.wrong("There are too many brackets inside each other.");
    let left = this.one();
    for (let level = PRIORITY[this.next ?? ""]; level >= least; level = PRIORITY[this.next ?? ""]) {
      const { text: sign, line } = this.tokens[this.at++];
      left = { kind: "sum", sign, left, right: this.sum(level + 1), line };
    }
    this.deep--;
    return left;
  }

  /** One thing, with any minus in front and any power after it. */
  private one(): Part {
    if (this.next === "-" || this.next === "!" || this.next === "+") {
      const sign = this.next;
      this.at++;
      if (++this.deep > 60) this.wrong("There are too many signs in a row.");
      const of = this.one();
      this.deep--;
      return sign === "+" ? of : { kind: sign === "-" ? "minus" : "not", of };
    }
    const part = this.piece();
    // People write 2z and 2(x + 1) in maths, so that works here as well.
    const after = this.tokens[this.at];
    if (part.kind === "number" && after?.joined && (isName(after.text) || after.text === "(")) {
      return { kind: "sum", sign: "*", left: part, right: this.power(this.piece()), line: after.line };
    }
    return this.power(part);
  }

  private power(part: Part): Part {
    if (this.next !== "^") return part;
    const { line } = this.tokens[this.at++];
    if (++this.deep > 60) this.wrong("There are too many powers in a row.");
    const right = this.one();
    this.deep--;
    return { kind: "sum", sign: "^", left: part, right, line };
  }

  private piece(): Part {
    const token = this.tokens[this.at];
    if (!token || token.text === ";") this.wrong("This stops too soon. Something should come after the last sign.");
    const { text, line } = token;
    if (isNumber(text)) {
      this.at++;
      return { kind: "number", value: text };
    }
    if (text === "(") {
      this.at++;
      const inside = this.sum();
      this.expect(")", "A bracket was opened but not closed. It needs a “)”.");
      return inside;
    }
    if (!isName(text)) this.wrong(`There shouldn’t be a “${text}” here.`);
    this.at++;
    if (this.next !== "(") {
      if (text in this.functions) throw new Mistake(`“${text}” needs brackets after it, like “${text}(time)”.`, line);
      return { kind: "name", name: text, line };
    }
    if (!Object.hasOwn(this.functions, text)) {
      const near = nearest(text, Object.keys(this.functions));
      throw new Mistake(`“${text}” can’t be used with brackets here.${near && ` Did you mean “${near}”?`}`, line);
    }
    this.at++;
    const of: Part[] = this.is(")") ? [] : [this.sum()];
    while (this.is(",")) {
      this.at++;
      of.push(this.sum());
    }
    this.expect(")", `The bracket after “${text}” isn’t closed. It needs a “)”.`);
    const needs = this.functions[text];
    if (of.length !== needs) throw new Mistake(`“${text}” needs ${needs === 1 ? "one number" : `${needs} numbers with commas between them`} in its brackets.`, line);
    return { kind: "call", name: text, of, line };
  }
}

/** The closest name to one that's been mistyped, if any is close. */
function nearest(name: string, from: string[]): string {
  const apart = (a: string, b: string) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const now = [i];
      for (let j = 1; j <= b.length; j++) now[j] = Math.min(row[j] + 1, now[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = now;
    }
    return row[b.length];
  };
  const [best] = from.map((other) => ({ other, far: apart(name, other) })).sort((a, b) => a.far - b.far);
  return best && best.far <= (name.length > 3 ? 2 : 1) && best.far < name.length ? best.other : "";
}

const namesIn = (part: Part): Extract<Part, { kind: "name" }>[] => {
  switch (part.kind) {
    case "number": return [];
    case "name": return [part];
    case "minus": case "not": return namesIn(part.of);
    case "sum": return [...namesIn(part.left), ...namesIn(part.right)];
    case "call": return part.of.flatMap(namesIn);
  }
};

const readLines = (text: string) => new Reader(split(text), FUNCTIONS).lines();
const readFormula = (text: string) => new Reader(split(text), FORMULA_FUNCTIONS).whole();
/** The names someone has made up in the maths for every frame. The other places can read these. */
const sharedBy = (frame: Line[]) => [...new Set(frame.map((l) => l.to))].filter((name) => !NAMES.frame.set.includes(name));
/** Milkdrop passes these between places. The first seven are used by the visual itself. */
const FIRST_Q = 8;
const MOST_SHARED = 24;

/** Checks the names that are used. The rest was checked as it was read. */
function checkNames(box: Box, lines: Line[], parts: Part[], shared: string[]) {
  const { set, read } = NAMES[box];
  const made = lines.map((l) => l.to);
  for (const { to, line } of lines) {
    if (read.includes(to)) throw new Mistake(`“${to}” can be used here but not changed. Try another name.`, line);
    if (to in FUNCTIONS) throw new Mistake(`“${to}” is already the name of a function. Try another name.`, line);
    if (to.length > 20) throw new Mistake("That name’s too long. 20 letters is the most.", line);
  }
  const known = [...set, ...read, ...made, ...shared];
  for (const { name, line } of parts.flatMap(namesIn)) {
    if (known.includes(name)) continue;
    const elsewhere = BOXES.some((other) => NAMES[other].set.includes(name) || NAMES[other].read.includes(name));
    const near = nearest(name, known);
    throw new Mistake(near ? `“${name}” isn’t a name it knows. Did you mean “${near}”?` : elsewhere ? `“${name}” can’t be used here.` : `“${name}” isn’t a name it knows. To make it up yourself, give it a number ${box === "formula" ? "in Every frame" : "first"}, like “${name} = 1”.`, line);
  }
}

export type Trouble = { box: Box; line: number; text: string };

/** Looks through it all, and says what the first mistake is. */
export function findTrouble(own: Own): Trouble | null {
  let shared: string[] = [];
  for (const box of ["frame", "curve", "place", "formula"] as const) {
    try {
      if (typeof own[box] !== "string" || own[box].length > LONGEST[box]) throw new Mistake(`That’s too long. ${LONGEST[box]} letters is the most.`, 1);
      if (box === "formula") {
        const formula = readFormula(own.formula);
        checkNames(box, [], [formula], shared);
        writeFormula(own);
      } else {
        const lines = readLines(own[box]);
        checkNames(box, lines, lines.map((l) => l.is), box === "frame" ? [] : shared);
        if (box === "frame") shared = sharedBy(lines);
        if (shared.length > MOST_SHARED) throw new Mistake(`That’s more names than there’s room for. ${MOST_SHARED} is the most.`, 1);
      }
    } catch (e) {
      if (!(e instanceof Mistake)) throw e;
      return { box, line: e.line, text: e.message };
    }
  }
  return null;
}

// ---- Writing it for Milkdrop ----

const decimal = (value: string) => value.replace(/^\./, "0.").replace(/\.$/, ".0");

/** The equations, in the oldest way of writing them, so that any Milkdrop player can read them. */
function plain(part: Part, name: (name: string) => string): string {
  const write = (p: Part): string => {
    switch (p.kind) {
      case "number": return decimal(p.value);
      case "name": return p.name === "pi" ? "3.14159265" : name(p.name);
      case "minus": return `(0 - ${write(p.of)})`;
      case "not": return `bnot(${write(p.of)})`;
      case "call": return `${p.name}(${p.of.map(write).join(", ")})`;
      case "sum": {
        const [a, b] = [write(p.left), write(p.right)];
        switch (p.sign) {
          case "^": return `pow(${a}, ${b})`;
          case "<": return `below(${a}, ${b})`;
          case ">": return `above(${a}, ${b})`;
          case "<=": return `bnot(above(${a}, ${b}))`;
          case ">=": return `bnot(below(${a}, ${b}))`;
          case "==": return `equal(${a}, ${b})`;
          case "!=": return `bnot(equal(${a}, ${b}))`;
          case "&&": return `band(${a}, ${b})`;
          case "||": return `bor(${a}, ${b})`;
          default: return `(${a} ${p.sign} ${b})`;
        }
      }
    }
  };
  return write(part);
}

/** The lines of code for one place. It has to have been checked first. */
export function writeLines(box: "curve" | "place" | "frame", own: Own): string[] {
  const shared = sharedBy(readLines(own.frame));
  const lines = readLines(own[box]);
  const known = [...NAMES[box].set, ...NAMES[box].read];
  // Names that people make up get "my_" in front, so they can't get mixed up with the visual's own.
  const name = (n: string) => (known.includes(n) ? n : `my_${n}`);
  const used = new Set(lines.flatMap((l) => [l.to, ...namesIn(l.is).map((n) => n.name)]));
  const code = lines.map((l) => `${name(l.to)} = ${plain(l.is, name)};`);
  const pass = shared.map((n, i) => [`my_${n}`, `q${FIRST_Q + i}`, n]);
  if (box === "frame") return [...code, ...pass.map(([mine, q]) => `${q} = ${mine};`)];
  return [...pass.filter(([, , n]) => used.has(n) && !known.includes(n)).map(([mine, q]) => `${mine} = ${q};`), ...code];
}

/**
 * The fractal formula as shader code that changes `z`. Every number in it has two parts, x and
 * y, which is what makes z^2 turn the picture as well as stretch it. Each step is kept within
 * limits, as graphics cards can do anything at all with a number that's got too big.
 */
export function writeFormula(own: Own): string[] {
  const shared = sharedBy(readLines(own.frame));
  const code: string[] = ["float2 f0 = float2(-0.62 + 0.14*cos(q7*0.13), 0.42*sin(q7*0.17));"];
  const keep = (value: string) => {
    code.push(`float2 f${code.length} = clamp(${value}, -9999, 9999);`);
    return `f${code.length - 1}`;
  };
  const times = (a: string, b: string) => keep(`float2(${a}.x*${b}.x - ${a}.y*${b}.y, ${a}.x*${b}.y + ${a}.y*${b}.x)`);
  const power = (a: string, to: number): string => {
    if (Number.isInteger(to) && to >= 1 && to <= 8) {
      let done = a;
      for (let n = 1; n < to; n++) done = times(done, a);
      return done;
    }
    const by = to.toFixed(4);
    return keep(`pow(max(length(${a}), 0.01), ${by})*float2(cos(atan2(${a}.y, ${a}.x)*${by}), sin(atan2(${a}.y, ${a}.x)*${by}))`);
  };
  const names: Record<string, string> = { z: "z", c: "f0", i: "float2(0, 1)", pi: "float2(3.14159265, 0)", time: "float2(time, 0)", bass: "float2(1 + q1, 0)", mid: "float2(1 + q2, 0)", treb: "float2(1 + q3, 0)" };
  const steady = (part: Part): number | null => (part.kind === "number" ? Number(part.value) : part.kind === "minus" && part.of.kind === "number" ? -Number(part.of.value) : null);
  const write = (part: Part): string => {
    switch (part.kind) {
      case "number": return keep(`float2(${decimal(part.value)}, 0)`);
      case "name": {
        if (part.name === "z" || part.name === "c") return names[part.name];
        return keep(names[part.name] ?? `float2(q${FIRST_Q + shared.indexOf(part.name)}, 0)`);
      }
      case "minus": return keep(`float2(0, 0) - ${write(part.of)}`);
      case "not": throw new Mistake("“!” can’t be used in a fractal formula.", 1);
      case "call": {
        const a = write(part.of[0]);
        switch (part.name) {
          case "sqr": return times(a, a);
          case "sqrt": return power(a, 0.5);
          case "abs": return keep(`abs(${a})`);
          case "conj": return keep(`float2(${a}.x, 0 - ${a}.y)`);
          case "exp": return keep(`exp(clamp(${a}.x, -9, 9))*float2(cos(${a}.y), sin(${a}.y))`);
          default: {
            const up = keep(`float2(exp(clamp(${a}.y, -6, 6)), exp(0 - clamp(${a}.y, -6, 6)))*0.5`);
            return keep(part.name === "sin" ? `float2(sin(${a}.x)*(${up}.x + ${up}.y), cos(${a}.x)*(${up}.x - ${up}.y))` : `float2(cos(${a}.x)*(${up}.x + ${up}.y), sin(${a}.x)*(${up}.y - ${up}.x))`);
          }
        }
      }
      case "sum": {
        if (part.sign === "^") {
          const to = steady(part.right);
          if (to === null || Math.abs(to) > 20) throw new Mistake("In a fractal formula, the power has to be a plain number up to 20, like “z^3”.", part.line);
          return power(write(part.left), to);
        }
        if (!"+-*/".includes(part.sign)) throw new Mistake(`“${part.sign}” can’t be used in a fractal formula.`, part.line);
        const [a, b] = [write(part.left), write(part.right)];
        if (part.sign === "*") return times(a, b);
        if (part.sign === "/") return keep(`float2(${a}.x*${b}.x + ${a}.y*${b}.y, ${a}.y*${b}.x - ${a}.x*${b}.y)/max(dot(${b}, ${b}), 0.0001)`);
        return keep(`${a} ${part.sign} ${b}`);
      }
    }
  };
  const done = write(readFormula(own.formula));
  return [...code, `z = ${done};`];
}
