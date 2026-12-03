// Measures the sample before vs after: requests, bytes, wall time, file reads, allocated memory.
// Usage: node sample/bench.mjs
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { deepStrictEqual } from "node:assert";
import { startServer } from "./server.mjs";

let fileReads = 0;
const realRead = fs.readFileSync;
fs.readFileSync = (...a) => { fileReads++; return realRead(...a); };
syncBuiltinESMExports();

const ids = Array.from({ length: 40 }, (_, i) => i + 1);
const RUNS = 3;

async function measure(label) {
  const { buildTour } = await import(`./${label}/build-tour.mjs`);
  const srv = await startServer();
  srv.stats.requests = 0; srv.stats.bytes = 0; fileReads = 0;
  globalThis.gc?.();
  const allocBefore = process.memoryUsage().heapUsed;
  let result, ms = 0, peak = 0;
  for (let r = 0; r < RUNS; r++) {
    const t = performance.now();
    result = await buildTour(srv.url, ids);
    ms += performance.now() - t;
    peak = Math.max(peak, process.memoryUsage().heapUsed - allocBefore);
  }
  srv.close();
  return {
    label, result,
    requests: srv.stats.requests / RUNS,
    kb: srv.stats.bytes / RUNS / 1024,
    ms: ms / RUNS,
    fileReads: fileReads / RUNS,
  };
}

const before = await measure("before");
const after = await measure("after");
deepStrictEqual(after.result, before.result); // same output, or the fix is wrong

const row = (name, b, a, unit, digits = 0) => {
  const gain = b === 0 ? "-" : `${Math.round((1 - a / b) * 100)} %`;
  return `| ${name} | ${b.toFixed(digits)} ${unit} | ${a.toFixed(digits)} ${unit} | **-${gain}** |`;
};
console.log([
  "| Measure (avg of 3 runs, 40 exhibits) | Before | After | Saved |",
  "|---|---|---|---|",
  row("HTTP requests", before.requests, after.requests, ""),
  row("Data transferred", before.kb, after.kb, "KB", 1),
  row("Wall time", before.ms, after.ms, "ms"),
  row("File reads", before.fileReads, after.fileReads, ""),
  "",
  "Output identical before and after: checked with deepStrictEqual.",
].join("\n"));
