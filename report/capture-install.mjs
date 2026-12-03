// Captures the report's «install» section at 390 and 1440 px, and fails if anything overflows horizontally.
// Usage: node report/capture-install.mjs   (needs playwright, under the heavy-job lock)
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const browser = await chromium.launch();
let bad = 0;
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(pathToFileURL(here("index.html")).href + "?still");
    const sec = page.locator("#install");
    await sec.screenshot({ path: here(`shots/install-${width}.png`) });
    const over = await page.evaluate(() => [...document.querySelectorAll("#install *")]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "auto")
      .map((e) => `${e.tagName}.${e.className} ${e.scrollWidth}>${e.clientWidth}`)
      .concat(document.documentElement.scrollWidth > innerWidth ? [`page ${document.documentElement.scrollWidth}>${innerWidth}`] : []));
    console.log(`${width}px: ${over.length ? "OVERFLOW " + over.join(", ") : "no overflow"}`);
    bad += over.length;
    await page.close();
  }
} finally {
  await browser.close();
}
process.exit(bad ? 1 : 0);
