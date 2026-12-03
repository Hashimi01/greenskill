// Equivalence check + benchmark: original (bench/server.orig.mjs) vs optimized (server.mjs).
// Usage: node bench/bench.mjs
import assert from "node:assert/strict";
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { get } from "node:http";

const orig = await import("./server.orig.mjs");
const opt = await import("../server.mjs");

// 1. Same data from listExhibitions (deep, prototype-aware).
assert.deepStrictEqual(opt.listExhibitions(), orig.listExhibitions());
console.log("listExhibitions: identical");

const PATHS = ["/", "/api/exhibitions", "/assets/app.js", "/assets/app.css", "/assets/nope.js", "/anything?x=1", "/assets/../server.mjs"];
const A = await orig.start(), B = await opt.start();

function decode(res, buf) {
  const enc = res.headers.get("content-encoding");
  return enc === "br" ? brotliDecompressSync(buf) : enc === "gzip" ? gunzipSync(buf) : buf;
}
function raw(base, p, headers = {}) {
  return new Promise((ok, ko) => get(base + p, { agent: false, headers: { "accept-encoding": "identity", ...headers } }, (res) => {
    const chunks = []; res.on("data", (c) => chunks.push(c));
    res.on("end", () => ok({ r: { status: res.statusCode, headers: { get: (k) => res.headers[k] ?? null } }, buf: Buffer.concat(chunks) }));
  }).on("error", ko));
}

// 2. Same status, content-type and body (identity, br, gzip).
for (const p of PATHS) {
  const a = await raw(A.url, p);
  for (const enc of ["identity", "br", "gzip"]) {
    const b = await raw(B.url, p, { "accept-encoding": enc });
    assert.equal(b.r.status, a.r.status, p);
    assert.equal(b.r.headers.get("content-type"), a.r.headers.get("content-type"), p);
    assert.ok(decode(b.r, b.buf).equals(a.buf), `${p} body (${enc})`);
  }
}
console.log("HTTP responses: identical bodies/status/content-type for", PATHS.length, "paths x 3 encodings");

// 3. Cache invalidation when db changes.
opt.db.prepare("UPDATE exhibitions SET title = 'Changée' WHERE id = 1").run();
const after = JSON.parse((await raw(B.url, "/api/exhibitions")).buf);
assert.equal(after[0].title, "Changée");
opt.db.prepare("UPDATE exhibitions SET title = 'Exposition 1' WHERE id = 1").run();
console.log("API cache invalidated on db write: ok");

// 4. Benchmark.
async function bench(name, base, headers, n = 2000, conc = 20) {
  const paths = ["/", "/api/exhibitions", "/assets/app.js", "/assets/app.css"];
  let i = 0;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: conc }, async () => {
    while (i < n) {
      const p = paths[i++ % paths.length];
      const r = await fetch(base + p, { headers });
      await r.arrayBuffer();
    }
  }));
  const ms = performance.now() - t0;
  return { name, req_s: Math.round(n / (ms / 1000)), ms: Math.round(ms) };
}
// Bytes on the wire for one full page visit (4 resources).
async function visitBytes(base, headers) {
  let total = 0;
  for (const p of ["/", "/api/exhibitions", "/assets/app.js", "/assets/app.css"]) {
    const { buf } = await raw(base, p, headers); total += buf.length;
  }
  return total;
}
// Server-side cost of the API alone, in-process (no HTTP).
function timeFn(fn, n = 2000) { fn(); const t0 = performance.now(); for (let k = 0; k < n; k++) fn(); return ((performance.now() - t0) / n * 1000).toFixed(1); }
console.log("\nlistExhibitions + JSON.stringify, µs/call: original", timeFn(() => JSON.stringify(orig.listExhibitions())), "| optimized (no cache)", timeFn(() => JSON.stringify(opt.listExhibitions())));
console.log("SQL queries per /api/exhibitions: original 1 + 20 + 120 = 141 | optimized 1 (total_changes) on cache hit, 3 on miss");

const ae = { "accept-encoding": "br, gzip" };
console.log("\nbytes per page visit (identity):", await visitBytes(A.url, {}), "->", await visitBytes(B.url, {}));
console.log("bytes per page visit (br,gzip): ", await visitBytes(A.url, ae), "->", await visitBytes(B.url, ae));
const etags = {};
for (const p of ["/", "/api/exhibitions", "/assets/app.js", "/assets/app.css"]) etags[p] = (await raw(B.url, p)).r.headers.get("etag");
let revisit = 0;
for (const p in etags) revisit += (await raw(B.url, p, { "if-none-match": etags[p], ...ae })).buf.length;
console.log("bytes per repeat visit (304):    ", await visitBytes(A.url, ae), "->", revisit);

for (const [label, h] of [["identity", { "accept-encoding": "identity" }], ["br,gzip", ae]]) {
  console.log(`\n[${label}]`);
  console.table([await bench("original", A.url, h), await bench("optimized", B.url, h)]);
}
A.close(); B.close();
