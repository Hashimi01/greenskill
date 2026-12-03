// READ-ONLY benchmark of grandline's domain (their code is imported, never modified).
// Uses a fresh temporary database (DB_PATH in the OS temp dir), so grandline's data is never touched.
// Run from grandline/app:  npx tsx ../../maurinight/greenskill/proofs/grandline/bench-domain.ts
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rmSync } from "node:fs";
import { deepStrictEqual } from "node:assert";

const dbFile = join(tmpdir(), `greenskill-grandline-${process.pid}.db`);
process.env.DB_PATH = dbFile;
const appDir = process.cwd().replaceAll("\\", "/");
const { getDb } = await import(`file:///${appDir}/src/db/index.ts`);
const museum = await import(`file:///${appDir}/src/domain/achievements.ts`);

const db = getDb();
// count every SQL statement compiled + run
let prepared = 0, executed = 0;
const realPrepare = db.prepare.bind(db);
db.prepare = (sql: string) => {
  prepared++;
  const st = realPrepare(sql);
  for (const m of ["get", "all", "run"] as const) {
    const f = st[m].bind(st);
    (st as any)[m] = (...a: unknown[]) => { executed++; return f(...a); };
  }
  return st;
};

// 20 open exhibitions of 6 items, like a busy night (created through grandline's own curate()).
const ids = museum.search({ limit: 30 }).map((a: { id: string }) => a.id);
for (let i = 0; i < 20; i++)
  museum.curate({ title: `Exposition ${i + 1}`, intro: "Une exposition de test pour mesurer.", achievementIds: ids.slice(i % 20, (i % 20) + 6), curatedBy: "human" });

// ---- PROPOSED versions (what GreenSkill sends to the owner) ----
const COLS = "a.id, a.title, a.year, a.summary, a.theme, a.source_url, a.origin, a.votes, a.created_at";
const stmts = new Map<string, any>();
const stmt = (sql: string) => stmts.get(sql) ?? (stmts.set(sql, db.prepare(sql)), stmts.get(sql)); // compile once

function listExhibitionsBatched(limit = 20) {
  const rows = stmt(`SELECT id, title, intro, origin, created_at, ends_at FROM exhibitions
       WHERE ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(Math.min(Math.max(1, Math.trunc(limit)), 50)) as any[];
  if (!rows.length) return [];
  // ONE query for the items of all exhibitions instead of one per exhibition
  const items = db.prepare(`SELECT i.exhibition_id AS ex, ${COLS} FROM exhibition_items i JOIN achievements a ON a.id = i.achievement_id
       WHERE i.exhibition_id IN (${rows.map(() => "?").join(",")}) ORDER BY i.exhibition_id, i.position`).all(...rows.map((r) => r.id)) as any[];
  const byEx = new Map<number, any[]>();
  for (const it of items) { const list = byEx.get(it.ex); if (list) list.push(it); else byEx.set(it.ex, [it]); }
  const base = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "") ?? "";
  return rows.map((r) => {
    const achievements = (byEx.get(r.id) ?? []).map((x) => ({
      id: String(x.id), title: x.title, year: x.year, theme: x.theme, summary: x.summary, sourceUrl: x.source_url,
      votes: x.votes, proposedBy: x.origin === "ai" ? "ai" : "human", createdAt: x.created_at,
    }));
    return { id: String(r.id), title: r.title, intro: r.intro, achievementIds: achievements.map((a) => a.id),
      curatedBy: r.origin === "ai" ? "ai" : "human", createdAt: r.created_at, endsAt: r.ends_at, url: `${base}/expositions/${r.id}`, achievements };
  });
}

function measure(label: string, fn: () => unknown, runs = 200) {
  prepared = 0; executed = 0;
  fn(); // warm
  const p0 = prepared, e0 = executed;
  const t = performance.now();
  for (let i = 0; i < runs; i++) fn();
  const ms = (performance.now() - t) / runs;
  return { label, queriesPerCall: (executed - e0) / runs, compilesPerCall: (prepared - p0) / runs, msPerCall: ms };
}

const before = measure("listExhibitions (current)", () => museum.listExhibitions());
const after = measure("listExhibitions (proposed)", () => listExhibitionsBatched());
deepStrictEqual(listExhibitionsBatched(), museum.listExhibitions()); // same output, or the fix is wrong

const pct = (a: number, b: number) => `${Math.round((1 - b / a) * 100)} %`;
console.log("| GET /api/exhibitions (20 open exhibitions, average of 200 calls) | Before | After | Saved |");
console.log("|---|---|---|---|");
console.log(`| SQL queries per call | ${before.queriesPerCall} | ${after.queriesPerCall} | **${pct(before.queriesPerCall, after.queriesPerCall)}** |`);
console.log(`| SQL compilations (prepare) per call | ${before.compilesPerCall} | ${after.compilesPerCall} | **${pct(before.compilesPerCall, after.compilesPerCall)}** |`);
console.log(`| Time per call | ${before.msPerCall.toFixed(3)} ms | ${after.msPerCall.toFixed(3)} ms | **${pct(before.msPerCall, after.msPerCall)}** |`);
console.log("\nOutput identical (deepStrictEqual).");

db.close();
for (const s of ["", "-wal", "-shm"]) rmSync(dbFile + s, { force: true });
