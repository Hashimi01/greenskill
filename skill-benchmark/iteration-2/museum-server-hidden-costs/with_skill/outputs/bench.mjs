// GreenSkill benchmark for the museum server.
//   node bench.mjs                    -> runs server.before.mjs and server.mjs, prints the table,
//                                        asserts identical decoded bodies, writes bench-result.json
//   node bench.mjs --child <module>   -> (internal) measures one module, prints JSON
//
// Measures, per module, over a fixed visit mix (1 visit = GET /, /assets/app.css, /assets/app.js,
// /api/exhibitions):
//   - SQL statements executed per /api/exhibitions request (prepare + step calls counted)
//   - file reads (readFileSync) per visit
//   - bytes sent on the wire per visit, for a browser (Accept-Encoding: br, gzip) and a plain client
//   - wall time for N visits (warm), and CPU time
// It also records sha256 of every DECODED body, so the parent can assert the responses are identical.
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deepStrictEqual } from "node:assert";

const here = fileURLToPath(new URL(".", import.meta.url));
const PATHS = ["/", "/assets/app.css", "/assets/app.js", "/api/exhibitions"];
const VISITS = 300;

if (process.argv[2] === "--child") await child(process.argv[3]);
else parent();

function parent() {
  const run = (m) => {
    const r = spawnSync(process.execPath, ["--no-warnings", fileURLToPath(import.meta.url), "--child", m], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return JSON.parse(r.stdout);
  };
  const before = run("server.before.mjs");
  const after = run("server.mjs");
  // Same responses: every decoded body, for every path, both client kinds, identical.
  deepStrictEqual(after.hashes, before.hashes);
  deepStrictEqual(after.status, before.status);
  deepStrictEqual(after.types, before.types);
  deepStrictEqual(after.listExhibitions, before.listExhibitions);
  console.log("OK: identical decoded bodies, status codes, content-types and listExhibitions() output\n");
  const rows = [
    ["SQL statements per /api/exhibitions", "sqlPerApi", ""],
    ["File reads per visit", "readsPerVisit", ""],
    ["Bytes per visit, browser (br/gzip)", "bytesBrowser", " B"],
    ["Bytes per visit, plain client", "bytesPlain", " B"],
    ["Bytes per repeat visit (If-None-Match)", "bytesRepeat", " B"],
    [`Wall time, ${VISITS} visits`, "wallMs", " ms"],
    [`CPU time, ${VISITS} visits`, "cpuMs", " ms"],
    ["API only: wall time, 1000 requests", "apiWallMs", " ms"],
  ];
  const lines = ["| Metric | Before | After | Saved |", "|---|---|---|---|"];
  for (const [label, k, u] of rows) {
    const b = before[k], a = after[k];
    const pct = b ? Math.round((1 - a / b) * 100) : 0;
    lines.push(`| ${label} | ${b}${u} | ${a}${u} | ${pct}% |`);
  }
  console.log(lines.join("\n"));
  const { writeFileSync } = await_import_fs();
  writeFileSync(join(here, "bench-result.json"), JSON.stringify({ before, after }, null, 2));
}
function await_import_fs() { return process.getBuiltinModule("node:fs"); }

async function child(moduleName) {
  // Count file reads and SQL work BEFORE the server module is loaded.
  const fs = process.getBuiltinModule("node:fs");
  const { syncBuiltinESMExports } = process.getBuiltinModule("node:module");
  let reads = 0;
  const origRead = fs.readFileSync;
  fs.readFileSync = function (...a) { reads++; return origRead.apply(this, a); };
  syncBuiltinESMExports();
  const sqlite = await import("node:sqlite");
  let sql = 0;
  const P = sqlite.DatabaseSync.prototype, S = sqlite.StatementSync.prototype;
  const origPrepare = P.prepare;
  P.prepare = function (...a) { sql++; return origPrepare.apply(this, a); };
  for (const m of ["all", "get", "run", "iterate"]) {
    const o = S[m];
    S[m] = function (...a) { sql++; return o.apply(this, a); };
  }

  const mod = await import(pathToFileURL(join(here, moduleName)).href);
  const { url, close } = await mod.start(0);
  const http = await import("node:http");
  const zlib = await import("node:zlib");

  const get = (path, headers = {}) => new Promise((ok, ko) => {
    http.get(url + path, { headers, agent: keepAlive }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const wire = Buffer.concat(chunks);
        const enc = res.headers["content-encoding"];
        const body = enc === "br" ? zlib.brotliDecompressSync(wire) : enc === "gzip" ? zlib.gunzipSync(wire) : wire;
        ok({ status: res.statusCode, type: res.headers["content-type"], etag: res.headers.etag, wire: wire.length, body });
      });
    }).on("error", ko);
  });
  const keepAlive = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const sha = (b) => createHash("sha256").update(b).digest("hex");

  const out = { hashes: {}, status: {}, types: {} };
  // Warm-up + correctness sample (both client kinds, plus a 404 and a fallback path).
  for (const p of [...PATHS, "/assets/missing.js", "/salle/espace?x=1"]) {
    for (const [kind, h] of [["plain", {}], ["browser", { "accept-encoding": "br, gzip" }], ["gzip", { "accept-encoding": "gzip" }]]) {
      const r = await get(p, h);
      out.hashes[`${kind} ${p}`] = sha(r.body);
      out.status[`${kind} ${p}`] = r.status;
      out.types[`${kind} ${p}`] = r.type;
    }
  }
  out.listExhibitions = sha(JSON.stringify(mod.listExhibitions()));

  sql = 0; await get("/api/exhibitions"); out.sqlPerApi = sql;
  reads = 0; for (const p of PATHS) await get(p); out.readsPerVisit = reads;

  const visitBytes = async (headers, etags) => {
    let n = 0;
    for (const p of PATHS) {
      const h = { ...headers };
      if (etags?.[p]) h["if-none-match"] = etags[p];
      n += (await get(p, h)).wire;
    }
    return n;
  };
  out.bytesBrowser = await visitBytes({ "accept-encoding": "br, gzip" });
  out.bytesPlain = await visitBytes({});
  const etags = {};
  for (const p of PATHS) etags[p] = (await get(p, { "accept-encoding": "br, gzip" })).etag;
  out.bytesRepeat = await visitBytes({ "accept-encoding": "br, gzip" }, etags);

  const cpu0 = process.cpuUsage(); const t0 = performance.now();
  for (let i = 0; i < VISITS; i++) for (const p of PATHS) await get(p, { "accept-encoding": "br, gzip" });
  out.wallMs = Math.round(performance.now() - t0);
  const c = process.cpuUsage(cpu0); out.cpuMs = Math.round((c.user + c.system) / 1000);

  const t1 = performance.now();
  for (let i = 0; i < 1000; i++) await get("/api/exhibitions", { "accept-encoding": "br, gzip" });
  out.apiWallMs = Math.round(performance.now() - t1);

  keepAlive.destroy(); close();
  process.stdout.write(JSON.stringify(out));
}
