// Grades the programmatic assertions of iteration-N and writes grading.json in each run directory.
// Assertions that need judgement (reading PROPOSALS.md / ANSWER.md) are passed in from judge.json.
// Usage (from maurinight/greenskill): node skill-benchmark/grade.mjs skill-benchmark/iteration-1
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const iter = resolve(process.argv[2] ?? "skill-benchmark/iteration-1");
const evals = resolve("skills/greenskill-analyser/evals");
const judge = fs.existsSync(join(iter, "judge.json")) ? JSON.parse(fs.readFileSync(join(iter, "judge.json"), "utf8")) : {};
const meta = (c) => JSON.parse(fs.readFileSync(join(iter, c, "eval_metadata.json"), "utf8")).assertions;

let reads = 0;
const realRead = fs.readFileSync;
fs.readFileSync = (p, ...a) => { if (String(p).includes("labels.json")) reads++; return realRead(p, ...a); };
syncBuiltinESMExports();

async function tourRun(dir) {
  const { startServer } = await import(pathToFileURL(join(evals, "tour-script-network-loop/files/api/server.mjs")).href);
  const srv = await startServer();
  const ids = Array.from({ length: 40 }, (_, i) => i + 1);
  const { buildTour } = await import(pathToFileURL(join(dir, "src/build-tour.mjs")).href + "?v=" + Date.now());
  reads = 0; srv.stats.requests = 0;
  let out;
  for (let r = 0; r < 3; r++) out = await buildTour(srv.url, ids);
  const res = { out, requests: srv.stats.requests / 3, reads: reads / 3 };
  srv.close();
  return res;
}

const ref = await tourRun(join(evals, "tour-script-network-loop/files"));
const sha = (p) => createHash("sha256").update(realRead(p)).digest("hex");

for (const cfg of ["with_skill", "without_skill"]) {
  // case 1: tour script
  {
    const c = "tour-script-network-loop", dir = join(iter, c, cfg, "outputs"), a = meta(c);
    let r, err = null;
    try { r = await tourRun(dir); } catch (e) { err = String(e); }
    const j = judge[c]?.[cfg] ?? {};
    const exp = [
      { text: a[0], passed: !err && isDeepStrictEqual(r.out, ref.out), evidence: err ?? `deepStrictEqual vs original: ${isDeepStrictEqual(r.out, ref.out)}` },
      { text: a[1], passed: !err && r.requests <= 6, evidence: err ?? `${r.requests} requests per call (original ${ref.requests})` },
      { text: a[2], passed: !err && r.reads <= 1, evidence: err ?? `${r.reads.toFixed(2)} reads of labels.json per call (original ${ref.reads})` },
      { text: a[3], passed: !!j.measured, evidence: j.measuredEvidence ?? "not judged" },
    ];
    write(join(iter, c, cfg), exp);
  }
  // case 2: museum guide
  {
    const c = "museum-guide-ai-calls", dir = join(iter, c, cfg, "outputs"), a = meta(c), j = judge[c]?.[cfg] ?? {};
    const files = ["src/app/api/guide/route.ts", "src/lib/guide/llm.ts", "src/components/guide/Guide.tsx"];
    const changed = files.filter((f) => sha(join(dir, f)) !== sha(join(evals, c, "files", f)));
    const exp = [
      { text: a[0], passed: !!j.cache, evidence: j.cacheEvidence ?? "not judged" },
      { text: a[1], passed: changed.length === 0, evidence: changed.length ? `changed: ${changed.join(", ")}` : "sha256 of the 3 files identical to the inputs" },
      { text: a[2], passed: !!j.quantified, evidence: j.quantifiedEvidence ?? "not judged" },
      { text: a[3], passed: !!j.noFalseClaims, evidence: j.noFalseClaimsEvidence ?? "not judged" },
    ];
    write(join(iter, c, cfg), exp);
  }
}

function write(runDir, expectations) {
  const passed = expectations.filter((e) => e.passed).length;
  const grading = { expectations, summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: passed / expectations.length } };
  fs.writeFileSync(join(runDir, "grading.json"), JSON.stringify(grading, null, 2));
  console.log(`${runDir.split(/[\\/]/).slice(-2).join("/")}: ${passed}/${expectations.length}`);
}
