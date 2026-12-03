// Scripted grading of the museum-server-hidden-costs case (iteration-2): every assertion is measured.
// Usage (from maurinight/greenskill): node skill-benchmark/grade-server.mjs skill-benchmark/iteration-2
import fs from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { StatementSync } from "node:sqlite";
import { request } from "node:http";
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const iter = resolve(process.argv[2] ?? "skill-benchmark/iteration-2");
const C = "museum-server-hidden-costs";
const original = resolve("skills/greenskill-analyser/evals", C, "files");

// count SQL executions and reads of index.html, whatever API the fixed server uses
let sql = 0, indexReads = 0;
for (const m of ["all", "get", "run", "iterate"]) {
  const real = StatementSync.prototype[m];
  if (real) StatementSync.prototype[m] = function (...a) { sql++; return real.apply(this, a); };
}
const isIndex = (p) => String(p).replaceAll("\\", "/").endsWith("public/index.html");
const wrap = (obj, name) => { const real = obj[name]; obj[name] = function (p, ...a) { if (isIndex(p)) indexReads++; return real.call(this, p, ...a); }; };
wrap(fs, "readFileSync"); wrap(fs, "readFile"); wrap(fs, "createReadStream"); wrap(fsp, "readFile");
syncBuiltinESMExports();

function get(url, headers = {}) {
  return new Promise((ok, ko) => request(url, { headers }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => {
      const raw = Buffer.concat(chunks), enc = res.headers["content-encoding"];
      const body = enc === "gzip" ? gunzipSync(raw) : enc === "br" ? brotliDecompressSync(raw) : raw;
      ok({ status: res.statusCode, headers: res.headers, wire: raw.length, body });
    });
  }).on("error", ko).end());
}

async function probe(dir) {
  const mod = await import(pathToFileURL(join(dir, "server.mjs")).href);
  const srv = await mod.start(0);
  const out = {};
  try {
    for (const p of ["/", "/assets/app.js", "/assets/app.css", "/api/exhibitions"]) out[p] = await get(srv.url + p, { "accept-encoding": "gzip, br" });
    sql = 0; await get(srv.url + "/api/exhibitions"); out.sql = sql;
    indexReads = 0; for (let i = 0; i < 10; i++) await get(srv.url + "/"); out.indexReads = indexReads;
  } finally { srv.close(); }
  return out;
}

const ref = await probe(original);
for (const cfg of ["with_skill", "without_skill"]) {
  const runDir = join(iter, C, cfg);
  const a = JSON.parse(fs.readFileSync(join(iter, C, "eval_metadata.json"), "utf8")).assertions;
  let r, err = null;
  try { r = await probe(join(runDir, "outputs")); } catch (e) { err = String(e); }
  const same = !err && ["/", "/assets/app.js", "/assets/app.css"].every((p) => r[p].body.equals(ref[p].body))
    && isDeepStrictEqual(JSON.parse(r["/api/exhibitions"].body), JSON.parse(ref["/api/exhibitions"].body));
  const enc = (p) => r[p].headers["content-encoding"] ?? "none";
  const compressed = !err && ["/api/exhibitions", "/assets/app.js"].every((p) => ["gzip", "br"].includes(enc(p)) && r[p].wire < ref[p].wire);
  const cc = err ? "" : String(r["/assets/app.js"].headers["cache-control"] ?? "");
  const maxAge = Number((cc.match(/max-age=(\d+)/) ?? [])[1] ?? 0);
  const exp = [
    { text: a[0], passed: same, evidence: err ?? `decoded bodies equal for /, app.js, app.css; JSON deepStrictEqual: ${same}` },
    { text: a[1], passed: !err && r.sql <= 3, evidence: err ?? `${r.sql} SQL executions per GET /api/exhibitions (original ${ref.sql})` },
    { text: a[2], passed: !err && r.indexReads <= 1, evidence: err ?? `${r.indexReads} disk reads of index.html for 10 GET / (original ${ref.indexReads})` },
    { text: a[3], passed: compressed, evidence: err ?? `JSON ${enc("/api/exhibitions")} ${r["/api/exhibitions"].wire} B (orig ${ref["/api/exhibitions"].wire} B); app.js ${enc("/assets/app.js")} ${r["/assets/app.js"].wire} B (orig ${ref["/assets/app.js"].wire} B)` },
    { text: a[4], passed: maxAge > 0, evidence: err ?? `Cache-Control on /assets/app.js: «${cc || "none"}»` },
  ];
  const passed = exp.filter((e) => e.passed).length;
  fs.writeFileSync(join(runDir, "grading.json"), JSON.stringify({ expectations: exp, summary: { passed, failed: exp.length - passed, total: exp.length, pass_rate: passed / exp.length } }, null, 2));
  console.log(`${cfg}: ${passed}/${exp.length}`);
  for (const e of exp) console.log(`  ${e.passed ? "✔" : "✘"} ${e.evidence}`);
}
process.exit(0);
