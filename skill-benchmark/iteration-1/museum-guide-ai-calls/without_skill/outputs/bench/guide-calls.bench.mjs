// Benchmark (simulation, no network, no real model call).
// Compares the number of model calls made by the CURRENT route logic
// with the logic PROPOSED in PROPOSALS.md (P3: answer cache, P4: no call without a fiche).
//
// The model is a mock that only counts calls. The workload is SYNTHETIC: the results
// depend on the assumed share of repeated questions, so the script sweeps that share
// instead of claiming one number. Run: node bench/guide-calls.bench.mjs

// ---- deterministic PRNG so runs are reproducible ----
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- same normalisation as proposed in P3 ----
function normalize(q) {
  return q
    .toLowerCase()
    .replace(/œ/g, "oe").replace(/æ/g, "ae")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---- workload ----
const EXHIBITS = Array.from({ length: 40 }, (_, i) => `oeuvre-${i}`);
const COMMON = [
  "Qui a peint cette œuvre ?", "Qui a peint cette oeuvre", "De quand date-t-elle ?",
  "Pourquoi est-ce important ?", "Quelle technique ?", "Que représente le tableau ?",
  "Où a-t-elle été trouvée ?", "Combien vaut-elle ?",
];
function workload({ n, repeatShare, noExhibitShare, seed }) {
  const r = mulberry32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const exhibitId = r() < noExhibitShare ? undefined : EXHIBITS[Math.floor(r() * EXHIBITS.length)];
    const question = r() < repeatShare
      ? COMMON[Math.floor(r() * COMMON.length)]
      : `Question libre numéro ${i} sur un détail précis`;
    out.push({ exhibitId, question });
  }
  return out;
}

const findFacts = (id) => (id ? { id } : null); // route: no id => no fiche

// ---- current logic (route.ts + llm.ts): one call per question ----
function runCurrent(reqs) {
  let calls = 0;
  for (const { exhibitId, question } of reqs) {
    findFacts(exhibitId);
    question.trim();
    calls++; // askModel is always called (rate limit ignored: same in both runs)
  }
  return calls;
}

// ---- proposed logic: P4 then P3 ----
function runProposed(reqs, { ttlRequests = Infinity, maxEntries = 500 } = {}) {
  let calls = 0;
  const cache = new Map();
  for (const { exhibitId, question } of reqs) {
    const facts = findFacts(exhibitId);
    if (!facts) continue; // P4: written fallback, no call
    const key = `${facts.id}\u0000${normalize(question)}`;
    if (cache.has(key)) {
      cache.delete(key); cache.set(key, 1); // LRU touch
      continue;
    }
    calls++;
    cache.set(key, 1);
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  }
  return calls;
}

// ---- sweep ----
const N = 10_000;
const rows = [];
for (const repeatShare of [0, 0.2, 0.5, 0.8]) {
  for (const noExhibitShare of [0, 0.1]) {
    const reqs = workload({ n: N, repeatShare, noExhibitShare, seed: 42 });
    const cur = runCurrent(reqs);
    const prop = runProposed(reqs);
    rows.push({
      "questions répétées": `${repeatShare * 100}%`,
      "sans œuvre": `${noExhibitShare * 100}%`,
      "appels actuels": cur,
      "appels proposés": prop,
      "appels évités": `${(((cur - prop) / cur) * 100).toFixed(1)}%`,
    });
  }
}
console.log(`Simulation: ${N} questions, ${EXHIBITS.length} œuvres, ${COMMON.length} questions fréquentes (dont 2 variantes d'écriture).`);
console.table(rows);

// ---- sanity checks on the normalisation ----
const eq = (a, b) => normalize(a) === normalize(b);
const checks = [
  ["œ/oe, accents et ponctuation", eq("Qui a peint cette œuvre ?", "qui a peint cette oeuvre") && eq("Où ?", "ou") ? "ok" : "ÉCHEC"],
  ["questions différentes restent distinctes", eq("De quand date-t-elle ?", "Pourquoi est-ce important ?") ? "ÉCHEC" : "ok"],
  ["casse et espaces", eq("  POURQUOI   est-ce important?", "pourquoi est-ce important") ? "ok" : "ÉCHEC"],
];
for (const [name, res] of checks) console.log(`- ${name}: ${res}`);
