// Captures the report at 1440 and 390 px (full page, final state) into report/shots/.
// Usage (from maurinight/greenskill): node report/capture.mjs
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "shots");
mkdirSync(out, { recursive: true });
const url = pathToFileURL(join(here, "index.html")).href;

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(url + "?still");
    // reveal every section as if scrolled, then shoot the first screen and the full page
    await page.evaluate(() => document.querySelectorAll(".rise").forEach((e) => e.classList.add("in")));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(out, `report-${w}-fold.png`) });
    await page.screenshot({ path: join(out, `report-${w}-full.png`), fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(`${w}px: ${overflow ? "HORIZONTAL OVERFLOW" : "no horizontal overflow"}`);
    await page.close();
  }
  // mid-animation frame of fig. 1 at 1440
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.evaluate(() => localStorage.clear()).catch(() => {});
  await page.goto(url);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, "report-1440-animating.png") });
} finally {
  await browser.close();
}
