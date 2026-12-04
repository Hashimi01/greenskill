// READ-ONLY measurement of the Musée 2046 pages (maurinight/app): a snapshot of THEIR git history
// (git archive, nothing written to their repo), built and started on its own port, measured with
// GreenSkill's measure.mjs (headless Chromium, 390 px, cold cache, median of 3), then stopped.
// Run under the machine-wide heavy-job lock. Usage (from maurinight/greenskill):
//   node proofs/maurinight/bench-pages.mjs ../app f77ff32 proofs/maurinight/pages-f77ff32.json
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// optional 4th arg: comma-separated pages; optional 5th arg: "path:seconds" to count the requests an idle open page makes
const [app = "../app", rev = "HEAD", out = `proofs/maurinight/pages-${rev}.json`, pagesArg, idleArg] = process.argv.slice(2);
const appAbs = resolve(app);
// The snapshot lives in GreenSkill's own folder (gitignored .snap-*), on the same drive as the app, so that a
// turbopack.root covering both the snapshot and the app's node_modules can be set (Turbopack refuses a
// node_modules junction that leaves its root). turbopack.root changes file resolution only, not the output.
const work = mkdtempSync(resolve(".snap-"));
const PORT = 4401;
const PAGES = pagesArg ? pagesArg.split(",") : ["/", "/salles/sante", "/visite/vaccin-hpv", "/copilote"];

const dir = join(work, "app");
execFileSync("git", ["-C", appAbs, "archive", "--prefix", "app/", "-o", join(work, "app.tar"), rev, "--", "."]);
execFileSync("tar", ["-xf", "app.tar"], { cwd: work });
symlinkSync(join(appAbs, "node_modules"), join(dir, "node_modules"), "junction"); // their deps, read-only
const next = join(appAbs, "node_modules", "next", "dist", "bin", "next");
const cfg = join(dir, "next.config.ts");
const root = dirname(appAbs).replaceAll("\\", "/");
writeFileSync(cfg, readFileSync(cfg, "utf8").replace(/const nextConfig: NextConfig = \{/, `$&
  turbopack: { root: ${JSON.stringify(root)} },`));

let server;
try {
  console.log(`building ${rev} in ${dir} …`);
  const build = (extra) => execFileSync(process.execPath, [next, "build", ...extra], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
  try { build([]); } catch (e) {
    // Turbopack may refuse a node_modules junction that points outside the project root: retry with webpack
    console.log(`turbopack build failed:\n${String(e.stderr ?? e).split("\n").slice(0, 12).join("\n")}\nretrying with --webpack …`);
    build(["--webpack"]);
  }
  // no ANTHROPIC_API_KEY: the guide answers from its written fallback, so no model call during measurement
  server = spawn(process.execPath, [next, "start", "-p", String(PORT)], { cwd: dir, stdio: "ignore", env: { ...process.env, ANTHROPIC_API_KEY: "" } });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch { await new Promise((r) => setTimeout(r, 300)); }
  }
  execFileSync(process.execPath, [resolve("skills/greenskill-analyser/scripts/measure.mjs"), "--app", dir, "--url", `http://127.0.0.1:${PORT}`,
    "--pages", PAGES.join(","), "--window", "3000", "--out", resolve(out)], { stdio: "inherit" });
  if (idleArg) {
    // one visitor keeps the page open and does nothing: count what the page still sends and receives
    const [path, secs] = idleArg.split(":");
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`http://127.0.0.1:${PORT}${path}`, { waitUntil: "load" });
    await page.waitForTimeout(3000);
    const seen = [];
    page.on("requestfinished", async (r) => { const s = await r.sizes().catch(() => null); seen.push({ url: new URL(r.url()).pathname, bytes: s ? s.responseBodySize + s.responseHeadersSize : 0 }); });
    await page.waitForTimeout(Number(secs) * 1000);
    await browser.close();
    const byUrl = {};
    for (const x of seen) { byUrl[x.url] ??= { requests: 0, bytes: 0 }; byUrl[x.url].requests++; byUrl[x.url].bytes += x.bytes; }
    const idle = { path, seconds: Number(secs), requests: seen.length, bytes: seen.reduce((a, x) => a + x.bytes, 0), byUrl };
    console.log(`idle ${path} for ${secs} s: ${idle.requests} requests, ${(idle.bytes / 1024).toFixed(1)} KB`, JSON.stringify(byUrl));
    const j = JSON.parse(readFileSync(resolve(out), "utf8")); j.idle = idle; writeFileSync(resolve(out), JSON.stringify(j, null, 2));
  }
} finally {
  server?.kill();
  await new Promise((r) => setTimeout(r, 800));
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`wrote ${out}`);
