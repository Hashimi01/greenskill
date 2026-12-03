#!/usr/bin/env node
// Turns two measure.mjs JSON files into a before/after markdown table.
// Usage: node scripts/compare.mjs before.json after.json
import { readFileSync, existsSync } from "node:fs";
const files = process.argv.slice(2);
const fail = (what, fix) => { console.error(`greenskill: ${what}
  fix: ${fix}`); process.exit(1); };
if (files.length !== 2) fail("expected 2 files", "node compare.mjs before.json after.json (both written by measure.mjs --out)");
const [b, a] = files.map((f) => {
  if (!existsSync(f)) fail(`file not found: ${f}`, "create it with node measure.mjs ... --out " + f);
  try { const j = JSON.parse(readFileSync(f, "utf8")); if (!j.bundle) throw 0; return j; }
  catch { fail(`${f} is not a measure.mjs result`, "re-create it with node measure.mjs ... --out " + f); }
});
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const pct = (x, y) => (x ? `${Math.round((1 - y / x) * 100)} %` : "-");
const rows = [
  ["JS (gzip)", b.bundle.js.gzip, a.bundle.js.gzip, kb],
  ["JS (raw)", b.bundle.js.raw, a.bundle.js.raw, kb],
  ["CSS (gzip)", b.bundle.css.gzip, a.bundle.css.gzip, kb],
  ["Images in public/", b.bundle.publicImages.raw, a.bundle.publicImages.raw, kb],
];
for (const p of Object.keys(b.web)) {
  if (typeof b.web[p] !== "object" || !a.web[p]) continue;
  rows.push([`${p} requests (window)`, b.web[p].requests, a.web[p].requests, String]);
  rows.push([`${p} transferred (window)`, b.web[p].bytes, a.web[p].bytes, kb]);
  rows.push([`${p} LCP`, b.web[p].lcp, a.web[p].lcp, (n) => `${n} ms`]);
}
console.log("| Measure | Before | After | Saved |\n|---|---|---|---|");
for (const [k, x, y, f] of rows.filter(([, x, y]) => x || y)) console.log(`| ${k} | ${f(x)} | ${f(y)} | **${pct(x, y)}** |`);
