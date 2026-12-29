// Picks candidates from the collection, evenly over its groups, and converts them.
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
const P = process.argv[2], repo = process.argv[3], out = process.argv[4], each = Number(process.argv[5]);
const { convertMilk } = await import(`file:///${P}/src/milk.ts`);
const have = new Set(JSON.parse(readFileSync(`${P}/src/visuals.json`, "utf8")).map((v: any) => v.name.toLowerCase()));
const KNOWN = /^(main|(fw|fc|pw|pc)_main|noise_(lq|lq_lite|mq|hq)|noisevol_(lq|hq)|blur[123])$/;
const RUDE = /fuck|shit|cunt|porn|sex|dick|cock|penis|vagin|nigg|fag\b|faggot|rape|nazi|hitler|bitch|whore|slut|tits|boob|piss|cum\b|anal\b|orgasm|suicid/i;
let seed = 7; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mix = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const words = (n: string) => new Set(n.toLowerCase().match(/[a-z]{3,}/g));
const alike = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length / Math.max(1, Math.min(a.size, b.size));
const done: any[] = []; const failed: Record<string, number> = {}; const fail = (w: string) => (failed[w] = (failed[w] ?? 0) + 1);
for (const category of readdirSync(repo).filter((d) => /^[A-Z][a-z]+$/.test(d) && statSync(`${repo}/${d}`).isDirectory())) {
  const groups = readdirSync(`${repo}/${category}`).filter((d) => statSync(`${repo}/${category}/${d}`).isDirectory()).map((g) => ({ g, files: mix(readdirSync(`${repo}/${category}/${g}`).filter((f) => f.endsWith(".milk"))), taken: [] as Set<string>[] }));
  let got = 0;
  while (got < each && groups.some((g) => g.files.length)) for (const group of groups) {
    if (got >= each) break;
    for (let tries = 0; tries < 12 && group.files.length; tries++) {
      const file = group.files.pop()!, name = file.replace(/\.milk$/, "");
      if (have.has(name.toLowerCase()) || RUDE.test(name)) { fail("name"); continue; }
      const w = words(name);
      if (group.taken.some((t) => alike(t, w) > 0.75)) { fail("much like another"); continue; }
      const text = readFileSync(`${repo}/${category}/${group.g}/${file}`, "latin1");
      if ([...text.matchAll(/sampler_(\w+)/g)].some((m) => !KNOWN.test(m[1].toLowerCase()))) { fail("needs a picture"); continue; }
      try { const preset = await convertMilk(text); done.push({ name, category, group: group.g, preset }); group.taken.push(w); have.add(name.toLowerCase()); got++; break; } catch { fail("can't convert"); }
    }
  }
}
writeFileSync(out, JSON.stringify(done));
const by: Record<string, number> = {}; done.forEach((d) => (by[d.category] = (by[d.category] ?? 0) + 1));
console.log(done.length, by, failed);
