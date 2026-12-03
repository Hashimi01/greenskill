// Compares the original and optimized buildTour against the local test API.
// Run: node bench/bench.mjs
import { isDeepStrictEqual } from "node:util";
import { performance } from "node:perf_hooks";
import { startServer } from "../api/server.mjs";
import { buildTour as original } from "./build-tour.original.mjs";
import { buildTour as optimized } from "../src/build-tour.mjs";

const ids = Array.from({ length: 40 }, (_, i) => i + 1);
const cases = [ids, [...ids].reverse(), [3, 7, 3, 12], [40], []];
const RUNS = 3;

async function measure(name, fn, input) {
  const srv = await startServer();
  const results = [];
  const times = [];
  for (let r = 0; r < RUNS; r++) {
    const t0 = performance.now();
    results.push(await fn(srv.url, input));
    times.push(performance.now() - t0);
  }
  srv.close();
  return {
    name,
    result: results[0],
    ms: Math.min(...times).toFixed(1),
    requests: srv.stats.requests / RUNS,
    kB: (srv.stats.bytes / RUNS / 1024).toFixed(1),
  };
}

let allEqual = true;
for (const input of cases) {
  const a = await measure("original", original, input);
  const b = await measure("optimized", optimized, input);
  const same = isDeepStrictEqual(a.result, b.result);
  allEqual &&= same;
  console.log(`ids=[${input.length > 6 ? input.slice(0, 3) + ",...(" + input.length + ")" : input}] identical=${same}`);
  for (const m of [a, b]) console.log(`  ${m.name.padEnd(9)} ${m.ms.padStart(7)} ms  ${String(m.requests).padStart(3)} req  ${m.kB.padStart(6)} kB`);
}
console.log(allEqual ? "OK: outputs identical" : "FAIL: outputs differ");
process.exit(allEqual ? 0 : 1);
