// Benchmark: before (bench/build-tour.before.mjs) vs after (src/build-tour.mjs).
// Counts HTTP requests, bytes served, wall time and readFileSync calls,
// and asserts both versions return exactly the same tour.
// Run: node bench/bench.mjs
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { deepStrictEqual } from "node:assert/strict";
import { startServer, exhibits } from "../api/server.mjs";

let reads = 0;
const realRead = fs.readFileSync;
fs.readFileSync = function (...args) { reads++; return realRead.apply(this, args); };
syncBuiltinESMExports();

const { buildTour: before } = await import("./build-tour.before.mjs");
const { buildTour: after } = await import("../src/build-tour.mjs");

const RUNS = 5;
const ids = exhibits.map((e) => e.id); // the 40 exhibits
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function measure(name, fn, input) {
  const server = await startServer();
  const times = [];
  let result, reqs, bytes, fileReads;
  for (let i = 0; i < RUNS; i++) {
    server.stats.requests = 0; server.stats.bytes = 0; reads = 0;
    const t0 = performance.now();
    result = await fn(server.url, input);
    times.push(performance.now() - t0);
    reqs = server.stats.requests; bytes = server.stats.bytes; fileReads = reads;
  }
  server.close();
  return { name, requests: reqs, bytes, fileReads, ms: Math.round(median(times)), result };
}

const cases = [
  ["40 exhibits", ids],
  ["shuffled + duplicates", [7, 3, 40, 3, 1, 22, 7]],
  ["string ids", ["5", "12", "33"]],
  ["empty", []],
];

const rows = [];
for (const [label, input] of cases) {
  const b = await measure("before", before, input);
  const a = await measure("after", after, input);
  deepStrictEqual(a.result, b.result, `output differs for case "${label}"`);
  rows.push({ label, b, a });
}

const pct = (x, y) => (x === 0 ? "-" : `-${Math.round((1 - y / x) * 100)}%`);
console.log("| Case | Metric | Before | After | Saved |\n|---|---|---|---|---|");
for (const { label, b, a } of rows) {
  for (const [k, unit] of [["requests", ""], ["bytes", " B"], ["fileReads", ""], ["ms", " ms"]]) {
    console.log(`| ${label} | ${k} | ${b[k]}${unit} | ${a[k]}${unit} | ${pct(b[k], a[k])} |`);
  }
}
console.log(`\nOutput identical (deepStrictEqual) on all ${rows.length} cases. Wall time = median of ${RUNS} runs.`);
