// Benchmark for proposal P1 (answer cache) of PROPOSALS.md.
// Run: node --experimental-strip-types bench/bench-guide.ts
//
// No real model call: askModel is a counting mock. The route logic below mirrors
// src/app/api/guide/route.ts lines 28-39 (before) and the proposed version (after).
import { createHash } from "node:crypto";
import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { answerKey, cachedAsk, clearAnswerCache, normalizeQuestion } from "./answer-cache.ts";

const MODEL = "claude-opus-5-5";

// ---- mocks of the modules that were not provided -------------------------------
type Facts = { id: string; title: string; text: string };
const EXHIBITS = Array.from({ length: 12 }, (_, i) => ({
  id: `oeuvre-${i + 1}`,
  title: `Œuvre ${i + 1}`,
  text: `Fiche de l'œuvre ${i + 1}. `.repeat(40),
}));
const findFacts = (id?: string): Facts | null => EXHIBITS.find((e) => e.id === id) ?? null;

let modelCalls = 0;
let latencyMs = 0;
let failNext = 0;
async function askModel(facts: Facts | null, question: string) {
  modelCalls++;
  if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));
  if (failNext > 0) {
    failNext--;
    return { ok: false as const, reason: "timeout" as const };
  }
  // Deterministic stand-in for the model: depends on the facts and the raw question.
  return { ok: true as const, answer: `${facts?.title ?? "?"} : réponse à «${question}»`, confidence: "sure" as const };
}

// ---- route logic: before (as in route.ts) and after (proposal P1) -------------
async function routeBefore(exhibitId: string, question: string) {
  const q = question.trim().slice(0, 300);
  const facts = findFacts(exhibitId);
  const result = await askModel(facts, q);
  if (!result.ok) return { mode: "fallback", reason: result.reason };
  return { answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: 1 };
}

const strictKey = (facts: Facts | null, q: string) =>
  createHash("sha256").update(MODEL).update("\u0000").update(JSON.stringify(facts)).update("\u0000").update(q).digest("base64url");

async function routeAfter(exhibitId: string, question: string, keyMode: "normalized" | "strict" = "normalized") {
  const q = question.trim().slice(0, 300);
  const facts = findFacts(exhibitId);
  const key = keyMode === "strict" ? strictKey(facts, q) : answerKey(MODEL, facts, q);
  const { result, hit } = await cachedAsk(key, () => askModel(facts, q));
  if (!result.ok) return { mode: "fallback", reason: result.reason };
  return { answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: hit ? 0 : 1 };
}
const withoutCount = ({ aiCalls, ...rest }: Record<string, unknown>) => rest;

// ---- workload: one museum day ----------------------------------------------------
// ASSUMPTIONS (no real logs were provided): 600 questions over 12 exhibits;
// a share is the input's own placeholder «Pourquoi est-ce important ?», a share comes
// from 8 common questions per exhibit (Zipf-like), the rest is unique free text.
// 25 % of non-unique questions are typed with another case / spacing / final punctuation.
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const COMMON = [
  "Qui a fait cette œuvre ?", "De quand date-t-elle ?", "Pourquoi est-elle célèbre ?", "Quelle technique a été utilisée ?",
  "Que représente-t-elle ?", "Où a-t-elle été trouvée ?", "Combien vaut-elle ?", "Que veut dire le titre ?",
];
function variant(q: string, r: () => number) {
  const v = Math.floor(r() * 3);
  if (v === 0) return q.toLowerCase();
  if (v === 1) return q.replace(/ \?$/, "?");
  return "  " + q.replace(/ \?$/, "") + "  ";
}
function day(uniqueShare: number, placeholderShare: number, n = 600, seed = 42) {
  const r = rng(seed);
  const out: [string, string][] = [];
  for (let i = 0; i < n; i++) {
    const ex = EXHIBITS[Math.floor(r() * r() * EXHIBITS.length)].id; // popular exhibits get more questions
    const x = r();
    let q: string;
    if (x < uniqueShare) q = `Question libre n°${i} sur ce détail ?`;
    else if (x < uniqueShare + placeholderShare) q = "Pourquoi est-ce important ?";
    else q = COMMON[Math.min(COMMON.length - 1, Math.floor(-Math.log(1 - r()) * 2))];
    if (x >= uniqueShare && r() < 0.25) q = variant(q, r);
    out.push([ex, q]);
  }
  return out;
}

async function runDay(qs: [string, string][], keyMode: "normalized" | "strict") {
  modelCalls = 0;
  const before = [];
  for (const [ex, q] of qs) before.push(await routeBefore(ex, q));
  const callsBefore = modelCalls;

  clearAnswerCache();
  modelCalls = 0;
  const after = [];
  for (const [ex, q] of qs) after.push(await routeAfter(ex, q, keyMode));
  const callsAfter = modelCalls;
  const aiCallsReported = after.reduce((s, a) => s + ((a as { aiCalls?: number }).aiCalls ?? 0), 0);
  strictEqual(aiCallsReported, callsAfter, "aiCalls in responses must equal real model calls");

  const differing = before.filter((b, i) => JSON.stringify(withoutCount(b)) !== JSON.stringify(withoutCount(after[i]))).length;
  if (keyMode === "strict") deepStrictEqual(after.map(withoutCount), before.map(withoutCount)); // identical output
  return { callsBefore, callsAfter, differing };
}

const pct = (b: number, a: number) => `${Math.round((1 - a / b) * 100)} %`;
console.log("## Model calls for one simulated museum day (600 questions, 12 exhibits)\n");
console.log("| Scenario (unique / placeholder / common) | Before | After, strict key | After, normalized key | Saved (normalized) | Answers that differ (normalized key) |");
console.log("|---|---|---|---|---|---|");
for (const [u, p] of [[1, 0], [0.6, 0.15], [0.4, 0.3], [0.2, 0.4]] as const) {
  const qs = day(u, p);
  const s = await runDay(qs, "strict");
  const n = await runDay(qs, "normalized");
  console.log(`| ${u * 100} % / ${p * 100} % / ${Math.round((1 - u - p) * 100)} % | ${s.callsBefore} | ${s.callsAfter} | ${n.callsAfter} | **${pct(n.callsBefore, n.callsAfter)}** | ${n.differing} (only case/spacing variants) |`);
}

// ---- burst: a school group asks the same question at the same time -----------
latencyMs = 50;
modelCalls = 0;
await Promise.all(Array.from({ length: 20 }, () => routeBefore("oeuvre-1", "Pourquoi est-ce important ?")));
const burstBefore = modelCalls;
clearAnswerCache();
modelCalls = 0;
const burst = await Promise.all(Array.from({ length: 20 }, () => routeAfter("oeuvre-1", "Pourquoi est-ce important ?")));
const burstAfter = modelCalls;
strictEqual(new Set(burst.map((b) => JSON.stringify(withoutCount(b)))).size, 1);
console.log(`\n## Burst: 20 identical questions in flight at once (mock latency 50 ms)\n\nModel calls: ${burstBefore} -> ${burstAfter}`);
latencyMs = 0;

// ---- failures are never cached ---------------------------------------------------
clearAnswerCache();
modelCalls = 0;
failNext = 1;
const f1 = await routeAfter("oeuvre-2", "Qui a fait cette œuvre ?");
const f2 = await routeAfter("oeuvre-2", "Qui a fait cette œuvre ?");
const f3 = await routeAfter("oeuvre-2", "Qui a fait cette œuvre ?");
strictEqual(f1.mode, "fallback");
strictEqual(f2.mode, "ai");
strictEqual((f3 as { aiCalls: number }).aiCalls, 0);
strictEqual(modelCalls, 2);
console.log("\n## Failure path\n\nTimeout -> not cached; next visitor triggers a new call (2 calls for fail, ok, ok): OK");

// ---- edited fact sheet never serves an old answer ------------------------------
const k1 = answerKey(MODEL, EXHIBITS[0], "Qui ?");
const k2 = answerKey(MODEL, { ...EXHIBITS[0], text: EXHIBITS[0].text + " Correction." }, "Qui ?");
strictEqual(k1 === k2, false);
strictEqual(normalizeQuestion("  Pourquoi est-ce IMPORTANT ?  "), normalizeQuestion("pourquoi est-ce important?"));
console.log("Edited facts -> new key; case/space/«?» variants -> same key: OK");

// ---- overhead of the cache itself ----------------------------------------------
clearAnswerCache();
await routeAfter("oeuvre-3", "Que représente-t-elle ?");
const N = 100_000;
let t = performance.now();
for (let i = 0; i < N; i++) await routeAfter("oeuvre-3", "Que représente-t-elle ?");
const perHitUs = ((performance.now() - t) * 1000) / N;

clearAnswerCache();
globalThis.gc?.();
const heap0 = process.memoryUsage().heapUsed;
const longAnswer = "x".repeat(800);
for (let i = 0; i < 500; i++)
  await cachedAsk(answerKey(MODEL, EXHIBITS[i % 12], `q${i}`), async () => ({ ok: true, answer: longAnswer + i, confidence: "sure" }));
globalThis.gc?.();
const heapKb = (process.memoryUsage().heapUsed - heap0) / 1024;
console.log(`\n## Cost of the cache\n\nCache hit (hash + lookup, whole mocked route): ${perHitUs.toFixed(1)} µs per question`);
console.log(`Memory for the full cache (500 entries, 800-char answers): ~${Math.max(0, Math.round(heapKb))} KB of heap`);
console.log("\nAll assertions passed.");
