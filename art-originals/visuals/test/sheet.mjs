// node sheet.mjs list.json results.jsonl out.png [from] [count] [second]: the small pictures side by side.
import { readFileSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import path from "node:path";
const [, , list, file, out, from = 0, count = 48, both] = process.argv; const all = JSON.parse(readFileSync(list));
const rows = file.split(",").flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l))).slice(Number(from), Number(from) + Number(count));
const pics = rows.flatMap((r) => (both ? [r.pic, r.pic2] : [r.pic2 ?? r.pic]).map((p) => `<div><img src="${p ?? ""}"><b>${r.id} ${all[r.id].name.replace(/</g, "").slice(0, 34)}</b></div>`));
const page = path.resolve(out.replace(/png$/, "html")); writeFileSync(page, `<meta charset=utf-8><style>body{margin:0;background:#111;display:flex;flex-wrap:wrap;width:1470px}div{width:240px;margin:2px;height:152px;overflow:hidden}img{width:240px;height:135px;display:block;background:#500}b{font:11px Segoe UI;color:#ddd;white-space:nowrap}</style>${pics.join("")}`);
execFileSync("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--disable-gpu", `--user-data-dir=${path.resolve("edge-sheet")}`, `--window-size=1470,${Math.ceil(pics.length / 6) * 156 + 4}`, `--screenshot=${path.resolve(out)}`, `file:///${page}`], { stdio: "ignore" });
