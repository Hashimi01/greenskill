#!/usr/bin/env node
// GreenSkill measurements for a Next.js app (or any site).
// Usage: node scripts/measure.mjs --app ../app --url http://localhost:3000 [--pages /,/salle/espace] [--out before.json]
// - bundle: sums .next/static JS + CSS (raw and gzip) after `next build`
// - web: loads each page in headless Chromium (cold cache, 390 px), counts requests and bytes during a 5 s window, load time, LCP
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { gzipSync } from "node:zlib";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const app = arg("--app", "../app");
const url = arg("--url", null);
const pages = arg("--pages", "/").split(",");
const out = arg("--out", null);
const RUNS = Number(arg("--runs", "3"));
const WINDOW_MS = Number(arg("--window", "5000"));

function walk(d, acc = []) {
  if (!existsSync(d)) return acc;
  for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, acc) : acc.push(p); }
  return acc;
}
function bundle() {
  const files = walk(join(app, ".next", "static"));
  const pick = (ext) => files.filter((f) => extname(f) === ext);
  const size = (list) => list.reduce((s, f) => { const b = readFileSync(f); s.raw += b.length; s.gzip += gzipSync(b).length; return s; }, { raw: 0, gzip: 0 });
  const imgs = walk(existsSync(join(app, "public")) ? join(app, "public") : app).filter((f) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(f));
  return {
    js: { files: pick(".js").length, ...size(pick(".js")) },
    css: { files: pick(".css").length, ...size(pick(".css")) },
    publicImages: { files: imgs.length, raw: imgs.reduce((s, f) => s + statSync(f).size, 0) },
  };
}

async function web() {
  let chromium;
  try { ({ chromium } = await import("playwright")); } catch { return { skipped: "playwright not installed (npm i in greenskill/)" }; }
  const browser = await chromium.launch();
  const result = {};
  for (const path of pages) {
    const runs = [];
    for (let r = 0; r < RUNS; r++) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); // cold cache, mobile
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      let requests = 0, bytes = 0;
      cdp.on("Network.requestWillBeSent", () => requests++);
      cdp.on("Network.loadingFinished", (e) => (bytes += e.encodedDataLength));
      const t = Date.now();
      await page.goto(url + path, { waitUntil: "load" });
      const loadMs = Date.now() - t;
      await page.waitForTimeout(WINDOW_MS); // fixed window: also counts polling and lazy requests
      const perf = await page.evaluate(() => new Promise((ok) => {
        let lcp = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        setTimeout(() => {
          const nav = performance.getEntriesByType("navigation")[0];
          ok({ lcp: Math.round(lcp), dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), domNodes: document.getElementsByTagName("*").length });
        }, 300);
      }));
      runs.push({ requests, bytes, loadMs, ...perf });
      await ctx.close();
    }
    const med = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
    result[path] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, med(k)]));
  }
  await browser.close();
  return result;
}

const report = { date: new Date().toISOString(), app, bundle: bundle(), web: url ? await web() : { skipped: "no --url" } };
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`JS   ${report.bundle.js.files} files  ${kb(report.bundle.js.raw)} raw  ${kb(report.bundle.js.gzip)} gzip`);
console.log(`CSS  ${report.bundle.css.files} files  ${kb(report.bundle.css.raw)} raw  ${kb(report.bundle.css.gzip)} gzip`);
console.log(`IMG  ${report.bundle.publicImages.files} files  ${kb(report.bundle.publicImages.raw)} in public/`);
for (const [p, m] of Object.entries(report.web)) if (typeof m === "object") console.log(`${p}  ${m.requests} req  ${kb(m.bytes)}  load ${m.load} ms  LCP ${m.lcp} ms  DOM ${m.domNodes}`);
if (report.web.skipped) console.log("web:", report.web.skipped);
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
