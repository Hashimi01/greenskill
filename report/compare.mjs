// Side-by-side: CURRENT (SAMPLE-REPORT.md rendered like GitHub shows it) vs NEW (report/index.html),
// with each design choice traced to its named reference. Output: report/shots/compare-{1440,390}.png
// Usage (from maurinight/greenskill, under the heavy-job lock): node report/compare.mjs
import { chromium } from "playwright";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "shots");
mkdirSync(out, { recursive: true });
const insp = join(here, "..", "..", "..", "inspiration", "mcp-greenskill");

// --- a tiny Markdown renderer (headings, tables, paragraphs, bold, code), GitHub-like styling ---
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
function md(src) {
  const lines = src.split(/\r?\n/);
  let html = "", i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^#{1,3} /.test(l)) { const n = l.match(/^#+/)[0].length; html += `<h${n}>${inline(l.slice(n + 1))}</h${n}>`; i++; continue; }
    if (l.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r) => r.slice(1, -1).split("|").map((c) => c.trim());
      html += "<table><thead><tr>" + cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>";
      for (const r of rows.slice(2)) html += "<tr>" + cells(r).map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>";
      html += "</tbody></table>"; continue;
    }
    if (l.trim() === "") { i++; continue; }
    html += `<p>${inline(l)}</p>`; i++;
  }
  return html;
}
const mdPage = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#fff;color:#1f2328;font:16px/1.5 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
.box{max-width:980px;margin:32px auto;padding:32px 40px;border:1px solid #d1d9e0;border-radius:6px}
h1,h2{border-bottom:1px solid #d1d9e0;padding-bottom:.3em;font-weight:600}h1{font-size:2em;margin:0 0 16px}h2{font-size:1.5em;margin:24px 0 16px}
p{margin:0 0 16px}code{background:#eff1f3;padding:.2em .4em;border-radius:6px;font:85% ui-monospace,Consolas,monospace}
table{border-collapse:collapse;margin:0 0 16px;display:block;overflow:auto}th,td{border:1px solid #d1d9e0;padding:6px 13px}th{font-weight:600}tr:nth-child(2n){background:#f6f8fa}
@media(max-width:600px){.box{margin:0;border:0;padding:16px}}
</style></head><body><div class="box">${md(readFileSync(join(here, "..", "SAMPLE-REPORT.md"), "utf8"))}</div></body></html>`;

const b64 = (p) => `data:image/png;base64,${readFileSync(p).toString("base64")}`;
const ref = (f) => (existsSync(join(insp, f)) ? b64(join(insp, f)) : "");

// pins: [x, y] in the NEW screenshot's own pixels, and what each one takes from which reference
const REFS = {
  1440: [
    [150, 215, "Website Carbon", "03-website-carbon-eco-metrics.png", "One huge, plain statement: −99 %, nothing else competes with it"],
    [742, 185, "Warp", "01-warp-terminal-devtool.png", "[ fig. 1 ] mono captions and a figure made of small squares"],
    [150, 30, "Linear", "02-linear-dark-devtool.png", "Near-black field, hairlines instead of boxes, one title per screen"],
    [405, 458, "Terminal Industries", "live-03-terminal-industries.png", "A single acid-lime accent, used only for the values after the fix"],
  ],
  390: [
    [192, 173, "Website Carbon", "03-website-carbon-eco-metrics.png", "One huge, plain statement"],
    [300, 509, "Warp", "01-warp-terminal-devtool.png", "[ fig. ] captions, grid of squares"],
    [170, 29, "Linear", "02-linear-dark-devtool.png", "Near-black, hairlines, one title"],
    [198, 283, "Terminal Industries", "live-03-terminal-industries.png", "One acid-lime accent, for “after” only"],
  ],
};

function composite(w, h, cur, neu) {
  const scale = w === 1440 ? 0.62 : 1;
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const pins = REFS[w].map(([x, y], i) => `<b class="pin" style="left:${x * scale}px;top:${y * scale}px">${i + 1}</b>`).join("");
  const cards = REFS[w].map(([, , name, file, what], i) => `<div class="card"><div class="th" style="background-image:url(${ref(file)})"></div>
    <div class="ct"><span class="n">${i + 1}</span><div><strong>${name}</strong><p>${what}</p></div></div></div>`).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#e9e7e1;font:15px/1.45 "Segoe UI",system-ui,sans-serif;color:#1d1d1b;padding:40px}
  .cols{display:flex;gap:40px;align-items:flex-start}
  .col h3{margin:0 0 14px;font:600 13px "Cascadia Mono",Consolas,monospace;letter-spacing:.14em;text-transform:uppercase;display:flex;gap:10px;align-items:center}
  .col h3 span{font-weight:400;letter-spacing:.02em;text-transform:none;color:#6b6960}
  .tag{padding:4px 9px;border-radius:999px;background:#d7d4cb}.tag.new{background:#0c0d0a;color:#c8f542}
  .shot{position:relative;width:${W}px;height:${H}px;border-radius:12px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.18);background:#fff}
  .shot img{width:100%;height:100%;display:block}
  .pin{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;background:#ff4d2e;color:#fff;font:700 15px/30px system-ui;text-align:center;box-shadow:0 0 0 4px rgba(255,77,46,.3)}
  .refs{display:grid;grid-template-columns:repeat(${w === 1440 ? 4 : 2},1fr);gap:16px;margin-top:28px}
  .card{background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 16px rgba(0,0,0,.08)}
  .th{height:${w === 1440 ? 120 : 90}px;background-size:cover;background-position:top left}
  .ct{display:flex;gap:12px;padding:12px 14px}.ct p{margin:2px 0 0;color:#55534b;font-size:13.5px}
  .n{flex:none;width:24px;height:24px;border-radius:50%;background:#ff4d2e;color:#fff;font:700 13px/24px system-ui;text-align:center}
  </style></head><body>
  <div class="cols">
    <div class="col"><h3><span class="tag">Current</span><span>SAMPLE-REPORT.md, as GitHub renders it</span></h3><div class="shot"><img src="${cur}"></div></div>
    <div class="col"><h3><span class="tag new">New</span><span>report/index.html</span></h3><div class="shot"><img src="${neu}">${pins}</div></div>
  </div>
  <div class="refs">${cards}</div></body></html>`;
}

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const p = await browser.newPage({ viewport: { width: w, height: h } });
    await p.setContent(mdPage);
    const cur = join(out, `current-md-${w}.png`);
    await p.screenshot({ path: cur });
    await p.goto(pathToFileURL(join(here, "index.html")).href + "?still");
    await p.waitForTimeout(600);
    const neu = join(out, `report-${w}-fold.png`);
    await p.screenshot({ path: neu });
    await p.close();

    const sc = w === 1440 ? 0.62 : 1;
    const cw = Math.round(w * sc) * 2 + 40 + 80;
    const c = await browser.newPage({ viewport: { width: cw, height: 800 } });
    await c.setContent(composite(w, h, b64(cur), b64(neu)));
    await c.waitForTimeout(300);
    await c.screenshot({ path: join(out, `compare-${w}.png`), fullPage: true });
    await c.close();
    console.log(`compare-${w}.png written`);
  }
} finally {
  await browser.close();
}
