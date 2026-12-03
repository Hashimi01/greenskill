// Records a short video (WebM, about 25 s) that replays the REAL output of `npm run demo` in a terminal-style page.
// Usage: npm run demo > demo-output.txt && node sample/record-demo.mjs demo-output.txt
import { readFileSync, renameSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const lines = readFileSync(process.argv[2] ?? here("../demo-output.txt"), "utf8")
  .split(/\r?\n/).filter((l) => !/^> /.test(l)).slice(0, 60);

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const paint = (l) => esc(l)
  .replace(/\*\*(-?\d+ %)\*\*/g, '<b class="gain">$1</b>')
  .replace(/(0 findings)/g, '<b class="gain">$1</b>')
  .replace(/^(\d\) .*)$/, '<b class="h">$1</b>');

const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#0d1110;color:#c9d4cf;font:15px/1.45 ui-monospace,Consolas,monospace}
.win{margin:24px;border-radius:12px;background:#121816;box-shadow:0 20px 60px #0008;overflow:hidden}
.bar{padding:10px 14px;background:#18201d;color:#7f8f88;font-size:13px}
pre{margin:0;padding:18px 22px;white-space:pre;min-height:640px}
.p{color:#7fd6a4}.gain{color:#7fd6a4}.h{color:#f2f5f3}
</style><div class="win"><div class="bar">greenskill — npm run demo</div><pre id="t"><span class="p">$</span> npm run demo
</pre></div>`;

mkdirSync(here("../video"), { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 }, recordVideo: { dir: here("../video"), size: { width: 1100, height: 760 } } });
const page = await ctx.newPage();
await page.setContent(html);
await page.waitForTimeout(800);
for (const l of lines) {
  await page.evaluate((h) => { const t = document.getElementById("t"); t.insertAdjacentHTML("beforeend", h + "\n"); t.parentElement.scrollTop = 1e6; window.scrollTo(0, 1e6); }, paint(l));
  await page.waitForTimeout(/^\|/.test(l) ? 260 : 140);
}
await page.waitForTimeout(4000);
await ctx.close();
await browser.close();
const webm = readdirSync(here("../video")).find((f) => f.endsWith(".webm") && f !== "greenskill-demo.webm");
renameSync(here(`../video/${webm}`), here("../video/greenskill-demo.webm"));
console.log("video/greenskill-demo.webm");
