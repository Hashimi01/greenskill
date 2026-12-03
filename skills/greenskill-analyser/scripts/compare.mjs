#!/usr/bin/env node
// Turns two measure.mjs JSON files into a before/after markdown table.
// Usage: node scripts/compare.mjs before.json after.json
import { readFileSync } from "node:fs";
const [b, a] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")));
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
  rows.push([`${p} requests`, b.web[p].requests, a.web[p].requests, String]);
  rows.push([`${p} transferred`, b.web[p].bytes, a.web[p].bytes, kb]);
  rows.push([`${p} load event`, b.web[p].load, a.web[p].load, (n) => `${n} ms`]);
  rows.push([`${p} LCP`, b.web[p].lcp, a.web[p].lcp, (n) => `${n} ms`]);
}
console.log("| Measure | Before | After | Saved |\n|---|---|---|---|");
for (const [k, x, y, f] of rows) console.log(`| ${k} | ${f(x)} | ${f(y)} | **${pct(x, y)}** |`);
