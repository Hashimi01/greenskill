// READ-ONLY: counts the SQL executed by grandline's REAL parcours.getVisite() / getHasards() at two commits
// (git archive snapshots, fresh temporary database each, nothing written to their repo), and checks that the
// answer is the same: same works in the same order, same guide text, and every field of the "before" answer
// unchanged in the "after" answer (new fields added by the commit are listed, not hidden).
// Usage (from maurinight/greenskill): node proofs/grandline/bench-parcours-commits.mjs ../../grandline/app e108d75 20c4434
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { isDeepStrictEqual } from "node:util";

const run = promisify(execFile);
const [app = "../../grandline/app", before = "e108d75", after = "HEAD"] = process.argv.slice(2);
const appAbs = resolve(app);
const tsx = join(appAbs, "node_modules", "tsx", "dist", "cli.mjs");
const work = mkdtempSync(join(tmpdir(), "greenskill-parcours-"));

const RUNNER = `
process.env.DB_PATH = process.argv[2];
const { getDb } = await import("./src/db/index.ts");
const parcours = await import("./src/domain/parcours.ts");
const db = getDb();
let executed = 0;
const realPrepare = db.prepare.bind(db);
db.prepare = (sql) => {
  const st = realPrepare(sql);
  for (const m of ["get", "all", "run", "iterate"]) if (st[m]) { const f = st[m].bind(st); st[m] = (...a) => { executed++; return f(...a); }; }
  return st;
};
const count = (fn) => { executed = 0; const out = fn(); return { n: executed, out }; };
const v = count(() => parcours.getVisite());
const h = count(() => parcours.getHasards());
db.close();
console.log(JSON.stringify({ visite: v, hasards: h }));
`;

async function measure(rev) {
  const dir = join(work, rev);
  execFileSync("git", ["-C", appAbs, "archive", "--prefix", `${rev}/`, "-o", join(work, `${rev}.tar`), rev, "--", "."]);
  execFileSync("tar", ["-xf", `${rev}.tar`], { cwd: work });
  symlinkSync(join(appAbs, "node_modules"), join(dir, "node_modules"), "junction");
  writeFileSync(join(dir, "bench-run.mts"), RUNNER);
  const { stdout } = await run(process.execPath, [tsx, "bench-run.mts", join(work, `${rev}.db`)], { cwd: dir, encoding: "utf8" });
  return JSON.parse(stdout.trim().split("\n").pop());
}

const TIMES = new Set(["createdAt", "touchedAt"]);
// every field of a (before) is present and equal in b (after); returns the list of keys only b has
function contains(a, b, path = "", added = new Set()) {
  if (a && typeof a === "object") {
    if (!b || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) throw new Error(`differs at ${path}`);
    if (Array.isArray(a) && a.length !== b.length) throw new Error(`length differs at ${path}`);
    for (const k of Object.keys(b)) if (!(k in a)) added.add(k);
    // createdAt / touchedAt = the time each fresh temp DB was seeded: they differ between the two runs by construction
    for (const k of Object.keys(a)) if (!TIMES.has(k)) contains(a[k], b[k], `${path}.${k}`, added);
  } else if (!isDeepStrictEqual(a, b)) throw new Error(`differs at ${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  return added;
}

try {
  const b = await measure(before), a = await measure(after);
  const addV = contains(b.visite.out, a.visite.out), addH = contains(b.hasards.out, a.hasards.out);
  const added = [...new Set([...addV, ...addH])];
  console.log(`grandline/app ${before} → ${after}: real parcours.ts, SQL executions counted per call (fresh temp DB)\n`);
  console.log("| Request | SQL before | SQL after | Answer |\n|---|---|---|---|");
  console.log(`| GET /api/visite | ${b.visite.n} | ${a.visite.n} | same works, order and text${addV.size ? " (+ new fields)" : ""} |`);
  console.log(`| GET /api/collections/hasards | ${b.hasards.n} | ${a.hasards.n} | same works, order and text${addH.size ? " (+ new fields)" : ""} |`);
  console.log("\n`createdAt` and `touchedAt` are not compared: they are the seeding time of each fresh temporary database.");
  if (added.length) console.log(`\nFields added by ${after} (not part of the fix): ${added.join(", ")}`);
} finally {
  await new Promise((r) => setTimeout(r, 300));
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
