// Chooses the visuals that passed the tester and puts them in src/visuals, a file for each category.
// People's favourites are kept by category and number, so new ones go on the end of a category.
// node pack.mjs <folder with the tester's files> <the 51 from before, or nothing to leave them as they are>
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as dives from "./dives.mjs";
const [, , from, classics] = process.argv;
const to = path.resolve(import.meta.dirname, "../../src");
const read = (file) => JSON.parse(readFileSync(path.join(from, file), "utf8"));
const results = (start) => readdirSync(from).filter((f) => f.startsWith(start) && f.endsWith(".jsonl")).flatMap((f) => readFileSync(path.join(from, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)));
/** The most from each group of the collection. */
const MOST = 100;
/** Names nobody wants to see on the telly. */
const RUDE = /milf|whor|bent over|\bmating|breast|nipple|\bass\b|arse|crap|damn|bastard|drug|cocaine|\bkill|murder|incest|molest|paedo|pedo|fetish|erect|masturb|sperm|semen|clit|vulva|labia|retard|spaz/i;

/** Ours that work, but weren't good enough to be in the hundred. */
const SPARE = ["Escalator to the Kaleidoscope", "Radio Sierpinski"];

/** Why one isn't good enough, or nothing. */
function wrong(r) {
  if (r.bad) return "broken";
  if (r.m < 0.045) return "black";
  if (r.m > 0.86 || (r.m > 0.7 && r.sd < 0.05)) return "washed out";
  if (!(r.sd >= 0.045)) return "nearly blank";
  if (r.move < 0.018) return "frozen";
  if (r.flash > 2) return "flashes";
  if (r.ms > 45 || r.load > 2500) return "too heavy";
}
/** Contrast, colour and movement, none of which can make up for having none of the others. */
const score = (r) => Math.min(r.sd, 0.25) * 2 + Math.min(r.col, 0.4) + Math.min(r.move, 0.2) - (r.m > 0.65 ? (r.m - 0.65) * 1.5 : 0) - (r.m < 0.1 ? 0.15 : 0);

mkdirSync(path.join(to, "visuals"), { recursive: true });
const sets = [];
const save = (id, name, list) => {
  writeFileSync(path.join(to, "visuals", `${id}.json`), JSON.stringify(list.map(({ name, preset }) => ({ name, preset }))));
  sets.push({ id, name, count: list.length });
};
const why = {};
const own = read("own.json");
const passed = new Map([...results("own"), ...results("new")].map((r) => [r.id, r.bad && "broken"]));
const good = own.filter((v, i) => {
  const no = SPARE.includes(v.name) ? "spare" : passed.get(i);
  if (no) console.log(`Ours, ${no}: ${v.name}`);
  return !no;
});
const deep = new Set([...dives.flats, ...dives.worlds].map(([name]) => name));
save("originals", "Groovebox originals", good.filter((v) => !deep.has(v.name)));
save("fractals", "Groovebox fractals", good.filter((v) => deep.has(v.name)));

const all = read("candidates.json");
const old = path.join(to, "visuals", "classics.json");
const before = classics || existsSync(old) ? JSON.parse(readFileSync(classics ?? old, "utf8")) : [];
const names = new Set([...before, ...good].map((v) => v.name.toLowerCase()));
const kept = new Map();
// The best of the tested ones first, then the ones that were never tested, which go in as they are.
const tested = results("part").sort((a, b) => (b.bad ? 0 : score(b)) - (a.bad ? 0 : score(a)));
const seen = new Set(tested.map((r) => r.id));
for (const r of [...tested, ...all.flatMap((_, id) => (seen.has(id) ? [] : [{ id, untested: true }]))]) {
  const v = all[r.id];
  const no = (r.untested ? undefined : wrong(r)) ?? (RUDE.test(v.name) ? "rude" : names.has(v.name.toLowerCase()) ? "twice" : (kept.get(v.category)?.length ?? 0) >= MOST ? "not needed" : undefined);
  if (no) why[no] = (why[no] ?? 0) + 1;
  else {
    names.add(v.name.toLowerCase());
    kept.set(v.category, [...(kept.get(v.category) ?? []), v]);
  }
}
if (before.length) save("classics", "Classics", before);
for (const [category, list] of [...kept].sort(([a], [b]) => a.localeCompare(b))) save(category.toLowerCase(), category, list.sort((a, b) => a.name.localeCompare(b.name)));

writeFileSync(path.join(to, "builtIn.ts"), `// The built-in visuals' categories. Written by art-originals/visuals/pack.mjs, so change it there.
// The visuals themselves are in the visuals folder, a file for each of these.

/** The categories of the ones made for the Groovebox. */
export const OURS = ["originals", "fractals"];
export const BUILT_IN = [
${sets.map((s) => `  { id: ${JSON.stringify(s.id)}, name: ${JSON.stringify(s.name)}, count: ${s.count} },`).join("\n")}
];
`);
console.log(sets, why, sets.reduce((sum, s) => sum + s.count, 0));
