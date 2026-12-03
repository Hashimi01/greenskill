// READ-ONLY: what a first visit to grandline downloads today vs with compression, and what a repeat visit downloads
// with vs without cache headers. Reads grandline's real public files, changes nothing.
// Usage: node proofs/grandline/bench-transfer.mjs ../../grandline/app
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";

const app = process.argv[2] ?? "../../grandline/app";
const files = ["public/index.html", "public/assets/app.js", "public/assets/app.css", "public/favicon.svg"];
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const pct = (a, b) => `${Math.round((1 - b / a) * 100)} %`;
let raw = 0, gz = 0, br = 0;
console.log("| File | Sent today | gzip | brotli |\n|---|---|---|---|");
for (const f of files) {
  const buf = readFileSync(join(app, f));
  const g = gzipSync(buf, { level: 6 }).length;
  const b = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }).length;
  raw += buf.length; gz += g; br += b;
  console.log(`| ${f} | ${kb(buf.length)} | ${kb(g)} | ${kb(b)} |`);
}
console.log(`| **Total, first visit** | **${kb(raw)}** | **${kb(gz)}** (−${pct(raw, gz)}) | **${kb(br)}** (−${pct(raw, br)}) |`);
const assets = files.filter((f) => f.includes("assets") || f.includes("favicon")).reduce((s, f) => s + statSync(join(app, f)).size, 0);
console.log(`\nRepeat visit: today the ${kb(assets)} of /assets and favicon are downloaded again (no Cache-Control);`);
console.log(`with Cache-Control max-age they come from the browser cache: ${kb(assets)} → 0 KB per repeat visit.`);
