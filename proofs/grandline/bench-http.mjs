// READ-ONLY before/after of grandline over real HTTP: two snapshots of THEIR git history (git archive, nothing written
// to their repo), each started on its own port with a fresh temporary database, measured the same way.
// Usage (from maurinight/greenskill): node proofs/grandline/bench-http.mjs ../../grandline/app 58d1845 5eaf0ce
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [app = "../../grandline/app", beforeRev = "58d1845", afterRev = "5eaf0ce"] = process.argv.slice(2);
const appAbs = resolve(app);
const work = mkdtempSync(join(tmpdir(), "greenskill-gl-"));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const pct = (a, b) => (a ? `${Math.round((1 - b / a) * 100)} %` : "-");

function snapshot(rev) {
  const dir = join(work, rev);
  execFileSync("git", ["-C", appAbs, "archive", "--prefix", `${rev}/`, "-o", join(work, `${rev}.tar`), rev, "--", "."]);
  execFileSync("tar", ["-xf", `${rev}.tar`], { cwd: work });
  symlinkSync(join(appAbs, "node_modules"), join(dir, "node_modules"), "junction"); // reuse their deps, read-only
  return dir;
}

async function start(dir, port) {
  const tsx = join(appAbs, "node_modules", "tsx", "dist", "cli.mjs");
  const p = spawn(process.execPath, [tsx, "src/server.ts"], {
    cwd: dir, stdio: "ignore",
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DB_PATH: join(dir, "bench.db"), MCP_AGENT_TOKEN: "", AGENT_API_TOKENS: "" },
  });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${port}/api/stats`); return p; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  p.kill(); throw new Error(`server ${dir} did not start`);
}

async function measure(port) {
  const base = `http://127.0.0.1:${port}`;
  // 20 open exhibitions, created through the public API like visitors would
  const ids = (await (await fetch(`${base}/api/achievements?limit=30`)).json()).map((a) => a.id);
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${base}/api/exhibitions`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: `Exposition ${i + 1}`, intro: "Une exposition de test pour mesurer.", achievementIds: ids.slice(i, i + 6) }) });
    if (r.status !== 201) throw new Error(`POST /api/exhibitions -> ${r.status} ${await r.text()}`);
  }
  // response headers (fetch decodes the body, so sizes come from curl below)
  const first = {}; let total = 0;
  for (const path of ["/", "/assets/app.js", "/assets/app.css", "/api/exhibitions"]) {
    const r = await fetch(base + path, { headers: { "accept-encoding": "br, gzip" } });
    await r.arrayBuffer();
    first[path] = { enc: r.headers.get("content-encoding") ?? "none", cache: r.headers.get("cache-control") ?? "none" };
  }
  // exact bytes on the wire, as a browser asking for br/gzip receives them
  const wireBytes = {};
  for (const path of ["/", "/assets/app.js", "/assets/app.css", "/api/exhibitions"]) {
    const out = execFileSync("curl", ["-s", "-o", "NUL", "-H", "Accept-Encoding: br, gzip", "-w", "%{size_download}", base + path], { encoding: "utf8" });
    wireBytes[path] = Number(out);
    total += Number(out);
  }
  // /api/exhibitions server time, 200 calls each: without compression (isolates the SQL fix) and with gzip
  const time = async (enc) => {
    for (let i = 0; i < 20; i++) await (await fetch(`${base}/api/exhibitions`, { headers: { "accept-encoding": enc } })).arrayBuffer(); // warm
    const t = performance.now();
    for (let i = 0; i < 200; i++) await (await fetch(`${base}/api/exhibitions`, { headers: { "accept-encoding": enc } })).arrayBuffer();
    return (performance.now() - t) / 200;
  };
  const ms = await time("identity");
  const msGzip = await time("gzip");
  return { first, wireBytes, total, ms, msGzip };
}

const result = {};
try {
  for (const [label, rev, port] of [["before", beforeRev, 4301], ["after", afterRev, 4302]]) {
    const dir = snapshot(rev);
    const p = await start(dir, port);
    try { result[label] = await measure(port); } finally { p.kill(); }
  }
} finally {
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}

const { before: b, after: a } = result;
console.log(`grandline over HTTP: ${beforeRev} (before green:) vs ${afterRev} (after), fresh temp DB, 20 open exhibitions\n`);
console.log("| Measure | Before | After | Saved |\n|---|---|---|---|");
for (const path of Object.keys(b.wireBytes))
  console.log(`| ${path} bytes on the wire | ${kb(b.wireBytes[path])} | ${kb(a.wireBytes[path])} (${a.first[path].enc}) | **${pct(b.wireBytes[path], a.wireBytes[path])}** |`);
console.log(`| First visit + /api/exhibitions, total | ${kb(b.total)} | ${kb(a.total)} | **${pct(b.total, a.total)}** |`);
const assets = (r) => r.first["/assets/app.js"].cache.includes("max-age") ? 0 : r.wireBytes["/assets/app.js"] + r.wireBytes["/assets/app.css"];
console.log(`| Repeat visit: assets downloaded again | ${kb(assets(b))} | ${kb(assets(a))} (Cache-Control: ${a.first["/assets/app.js"].cache}) | **${pct(assets(b), assets(a))}** |`);
console.log(`| GET /api/exhibitions server time, uncompressed (SQL fix alone) | ${b.ms.toFixed(2)} ms | ${a.ms.toFixed(2)} ms | **${pct(b.ms, a.ms)}** |`);
console.log(`| GET /api/exhibitions time when the client asks for gzip, localhost | ${b.msGzip.toFixed(2)} ms | ${a.msGzip.toFixed(2)} ms | **${pct(b.msGzip, a.msGzip)}** |`);
console.log(`\nOn localhost the network costs nothing, so the gzip row shows only the CPU that compression costs.`);
console.log(`On a real 4G link (about 10 Mbit/s), the ${kb(b.wireBytes["/api/exhibitions"] - a.wireBytes["/api/exhibitions"])} saved on /api/exhibitions alone are worth about ${(((b.wireBytes["/api/exhibitions"] - a.wireBytes["/api/exhibitions"]) * 8) / 10_000).toFixed(0)} ms.`);
