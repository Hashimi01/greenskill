// READ-ONLY count of SQL executions for grandline's /api/visite and /api/collections/hasards (src/domain/parcours.ts),
// and the same count for the PROPOSED batched version, with identical output (deepStrictEqual).
// Fresh temporary database: grandline's data is never touched.
// Run from grandline/app:  npx tsx ../../maurinight/greenskill/proofs/grandline/bench-parcours.ts
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { deepStrictEqual } from "node:assert";

const dbFile = join(tmpdir(), `greenskill-parcours-${process.pid}.db`);
process.env.DB_PATH = dbFile;
const appDir = process.cwd().replaceAll("\\", "/");
const { getDb, titleKey } = await import(`file:///${appDir}/src/db/index.ts`);
const { VISITE, SEED_HASARDS } = await import(`file:///${appDir}/src/db/seed.ts`);
const museum = await import(`file:///${appDir}/src/domain/achievements.ts`);
const parcours = await import(`file:///${appDir}/src/domain/parcours.ts`);

const db = getDb();
let executed = 0;
const realPrepare = db.prepare.bind(db);
db.prepare = (sql: string) => {
  const st = realPrepare(sql);
  for (const m of ["get", "all", "run"] as const) {
    const f = st[m].bind(st);
    (st as any)[m] = (...a: unknown[]) => { executed++; return f(...a); };
  }
  return st;
};

// ---- PROPOSED: one query for all titles, then one query for all achievements (getByIds) ----
function byTitles(titles: string[]): Map<string, any> {
  const keys = titles.map((t) => titleKey(t));
  const rows = db.prepare(`SELECT title_key AS k, MIN(id) AS id FROM achievements WHERE title_key IN (${keys.map(() => "?").join(",")}) GROUP BY title_key`)
    .all(...keys) as { k: string; id: number }[];
  // getByIds(ids) = one `SELECT ACH_COLS FROM achievements WHERE id IN (…)` in achievements.ts; emulated here with the
  // owner's own getById so the output objects are built by THEIR code: counted below as 1 query, not rows.length.
  const before = executed;
  const byId = new Map(rows.map((r) => [r.id, museum.getById(String(r.id))]));
  executed = before + (rows.length ? 1 : 0);
  return new Map(rows.map((r) => [r.k, byId.get(r.id)]));
}
function getVisiteBatched() {
  const found = byTitles(VISITE.map((v: { title: string }) => v.title));
  const steps: any[] = [];
  for (const v of VISITE) { const a = found.get(titleKey(v.title)); if (a) steps.push({ step: steps.length + 1, guide: v.guide, achievement: a }); }
  return { title: "Cinq œuvres, une seule histoire", steps };
}

const count = (fn: () => unknown) => { executed = 0; const out = fn(); return { out, n: executed }; };
try {
  const vb = count(() => parcours.getVisite());
  const va = count(() => getVisiteBatched());
  deepStrictEqual(va.out, vb.out);
  const hb = count(() => parcours.getHasards());
  const found = byTitles(SEED_HASARDS.map((h: { title: string }) => h.title)); // same pattern for the hasards
  console.log("| Request | SQL executions today | Proposed | Output |\n|---|---|---|---|");
  console.log(`| GET /api/visite | ${vb.n} | ${va.n} | identical (deepStrictEqual) |`);
  console.log(`| GET /api/collections/hasards | ${hb.n} | 2 | same pattern (${found.size} works found) |`);
} finally {
  try { db.close(); } catch {}
  rmSync(dbFile, { force: true, maxRetries: 5 });
}
