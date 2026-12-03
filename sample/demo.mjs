// One command: scan + measure both samples, before vs after, and print a short report.
// Usage: npm run demo
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const S = here("../skills/greenskill-analyser/scripts/");
const node = (args, opts = {}) => execFileSync(process.execPath, args, { encoding: "utf8", ...opts });
const findings = (dir) => node([S + "scan.mjs", here(dir)]).split("\n")[2].replace(/\*\*/g, "").replace(/ files scanned\. /, " files, ");

// Markdown table -> aligned terminal columns (the .md reports keep the markdown).
function table(md) {
  const rows = md.trim().split("\n").filter((l) => l.startsWith("|") && !/^\|[-| ]+\|$/.test(l))
    .map((l) => l.slice(1, -1).split("|").map((c) => c.trim().replace(/\*\*/g, "").replace(/^-(\d)/, "−$1")));
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  const notes = md.trim().split("\n").filter((l) => l && !l.startsWith("|"));
  return rows.map((r, k) => "   " + r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join("   ") + (k === 0 ? "\n   " + w.map((n) => "─".repeat(n)).join("   ") : "")).join("\n")
    + (notes.length ? "\n\n" + notes.map((n) => "   " + n).join("\n") : "");
}

console.log("\nGreenSkill demo: deliberately wasteful code, fixed by the skill, measured.\n");
if (!existsSync(here("web/after/img"))) {
  console.log("(first run: generating the 8 heavy sample images, about 20 s)\n");
  node([here("web/make-images.mjs")], { stdio: "ignore" });
}

console.log("1) Scanner: findings before and after the fix\n");
for (const d of ["before", "after", "web/before", "web/after"]) console.log(`   ${d.padEnd(11)} ${findings(d)}`);

console.log("\n2) Script that builds the museum tour (40 exhibits, local API with 30 ms latency)\n");
console.log(table(node(["--expose-gc", here("bench.mjs")])));

console.log("\n3) Gallery web page in headless Chromium (390 px, cold cache, 3 s window)\n");
const servers = [["before", 4101], ["after", 4102]].map(([v, p]) => spawn(process.execPath, [here("web/serve.mjs"), v, p], { stdio: "ignore" }));
await new Promise((r) => setTimeout(r, 800));
try {
  for (const [v, p] of [["before", 4101], ["after", 4102]])
    node([S + "measure.mjs", "--app", here(`web/${v}`), "--url", `http://localhost:${p}`, "--window", "3000", "--out", here(`../greenskill-web-${v}.json`)]);
  console.log(table(node([S + "compare.mjs", here("../greenskill-web-before.json"), here("../greenskill-web-after.json")])));
} finally { servers.forEach((s) => s.kill()); }
console.log("\nDetails: SAMPLE-REPORT.md");
