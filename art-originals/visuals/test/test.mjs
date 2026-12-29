// node test.mjs <presets.json> <results.jsonl> [from] [to] [frames]: runs them in a hidden browser.
import http from "node:http"; import { readFileSync, writeFileSync, appendFileSync, mkdtempSync } from "node:fs"; import { spawn } from "node:child_process"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)); const [, , input, out, from = 0, to = 1e9, frames = 120, wide = 640] = process.argv;
const all = JSON.parse(readFileSync(input, "utf8")).map((p, id) => ({ id, preset: p.preset })).slice(Number(from), Number(to));
writeFileSync(out, ""); let count = 0, bro;
const finish = (why) => { console.log(`${count} of ${all.length} tested. ${why}`); bro?.kill(); setTimeout(() => process.exit(), 500); };
let quiet = setTimeout(() => finish("It stopped answering."), 40000);
const server = http.createServer((req, res) => { const body = []; req.on("data", (d) => body.push(d)); req.on("end", () => { clearTimeout(quiet); quiet = setTimeout(() => finish("It stopped answering."), 40000);
  if (req.url === "/list") return res.end(JSON.stringify(all)); if (req.url === "/result") { count++; appendFileSync(out, Buffer.concat(body) + "\n"); return res.end(); }
  if (req.url === "/done") { res.end(); return finish(String(Buffer.concat(body))); }
  const f = req.url.split("?")[0] === "/" ? "index.html" : path.basename(req.url.split("?")[0]); try { res.setHeader("content-type", f.endsWith("js") ? "text/javascript" : "text/html"); res.end(readFileSync(path.join(here, "page", f))); } catch { res.statusCode = 404; res.end(); } }); });
server.listen(0, "127.0.0.1", () => { bro = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--no-first-run", "--disable-extensions", "--disable-background-timer-throttling", `--user-data-dir=${mkdtempSync(path.join(here, "edge-"))}`, `http://127.0.0.1:${server.address().port}/?frames=${frames}&w=${wide}`], { stdio: "ignore" }); });
