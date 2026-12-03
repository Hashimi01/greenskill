// READ-ONLY before/after of the Musée 2046 guide (maurinight/app) on its REAL route and the REAL Anthropic SDK:
// two snapshots of their git history (git archive, nothing written to their repo); the "after" snapshot gets
// proofs/maurinight/route.proposed.ts. The model is a local fake API (ANTHROPIC_BASE_URL) that counts calls
// and the bytes sent: no real call, no key, no cost.
// Scenario (stated, deterministic): 10 judges each type the 3 test questions that /copilote shows them,
// then 20 visitors ask the featured question «Qu'est-ce que je vois ici ?» on the first exhibit of the tour.
// Usage (from maurinight/greenskill): node proofs/maurinight/bench-guide.mjs ../app f77ff32
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// optional 3rd arg: a committed "after" revision (the fix as the app applied it) instead of route.proposed.ts
const [app = "../app", rev = "HEAD", afterRev] = process.argv.slice(2);
const appAbs = resolve(app);
const tsx = resolve(appAbs, "../../grandline/app/node_modules/tsx/dist/cli.mjs"); // maurinight/app ships no tsx
const work = mkdtempSync(join(tmpdir(), "greenskill-guide-"));

// fake model: answers in the structured format the guide asks for, counts calls and request bytes
const stats = { calls: 0, bytesIn: 0 };
const fake = createServer((req, res) => {
  let size = 0;
  req.on("data", (c) => (size += c.length));
  req.on("end", () => {
    stats.calls++; stats.bytesIn += size;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({
      id: `msg_${stats.calls}`, type: "message", role: "assistant", model: "fake",
      content: [{ type: "text", text: JSON.stringify({ answer: "Réponse de test tirée de la fiche.", confidence: "sure" }) }],
      stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 },
    }));
  });
});
await new Promise((ok) => fake.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${fake.address().port}`;

const RUNNER = `
const { POST } = await import("./src/app/api/guide/route.ts");
const { EXAMPLES } = await import("./src/lib/guide/examples.ts");
const data = (await import("./src/data/exhibits.json", { with: { type: "json" } })).default;
const reqs = [];
for (let j = 1; j <= 10; j++) for (const ex of EXAMPLES) reqs.push({ who: "judge-" + j, exhibitId: ex.exhibitId, question: ex.question });
for (let v = 1; v <= 20; v++) reqs.push({ who: "visitor-" + v, exhibitId: data.exhibits[0].id, question: "Qu'est-ce que je vois ici ?" });
const out = { requests: reqs.length, ai: 0, fallback: 0, aiCallsReported: 0, answers: new Set() };
for (const r of reqs) {
  const res = await POST(new Request("http://x/api/guide", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": r.who },
    body: JSON.stringify({ exhibitId: r.exhibitId, question: r.question }) }));
  const a = await res.json();
  out[a.mode]++; out.aiCallsReported += a.aiCalls; out.answers.add(a.answer);
}
out.answers = out.answers.size;
console.log(JSON.stringify(out));
`;

function snapshot(label, at) {
  const dir = join(work, label);
  execFileSync("git", ["-C", appAbs, "archive", "--prefix", `${label}/`, "-o", join(work, `${label}.tar`), at, "--", "."]);
  execFileSync("tar", ["-xf", `${label}.tar`], { cwd: work });
  symlinkSync(join(appAbs, "node_modules"), join(dir, "node_modules"), "junction");
  writeFileSync(join(dir, "bench-run.mts"), RUNNER);
  return dir;
}

const result = {};
try {
  for (const label of ["before", "after"]) {
    const dir = snapshot(label, label === "after" && afterRev ? afterRev : rev);
    if (label === "after" && !afterRev) copyFileSync(resolve("proofs/maurinight/route.proposed.ts"), join(dir, "src/app/api/guide/route.ts"));
    stats.calls = 0; stats.bytesIn = 0;
    const t = performance.now();
    // async: the fake model lives in THIS process, so the event loop must stay free to answer it
    const { stdout: out } = await execFileAsync(process.execPath, [tsx, "bench-run.mts"], {
      cwd: dir, encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "test-key-not-real", ANTHROPIC_BASE_URL: base },
    });
    result[label] = { ...JSON.parse(out.trim().split("\n").pop()), modelCalls: stats.calls, kbToModel: stats.bytesIn / 1024, ms: performance.now() - t };
  }
} finally {
  fake.close();
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}

const { before: b, after: a } = result;
const pct = (x, y) => (x ? `${Math.round((1 - y / x) * 100)} %` : "-");
console.log(`Musée 2046 guide, ${rev} → ${afterRev ?? "route.proposed.ts"}: real route + real SDK, fake model. Scenario: 10 judges × the 3 /copilote questions + 20 visitors × «Qu'est-ce que je vois ici ?»\n`);
console.log("| Measure | Before | After | Saved |\n|---|---|---|---|");
console.log(`| Questions asked | ${b.requests} | ${a.requests} | |`);
console.log(`| Model calls (counted by the fake API) | ${b.modelCalls} | ${a.modelCalls} | **${pct(b.modelCalls, a.modelCalls)}** |`);
console.log(`| Data sent to the model | ${b.kbToModel.toFixed(1)} KB | ${a.kbToModel.toFixed(1)} KB | **${pct(b.kbToModel, a.kbToModel)}** |`);
console.log(`| Answers in AI mode / written fallback | ${b.ai} / ${b.fallback} | ${a.ai} / ${a.fallback} | |`);
console.log(`| Distinct answers returned | ${b.answers} | ${a.answers} | |`);
