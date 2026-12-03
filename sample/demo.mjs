// One command: scan + measure both samples, before vs after, and print a short report.
// Usage: npm run demo
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const S = here("../skills/greenskill-analyser/scripts/");
const node = (args, opts = {}) => execFileSync(process.execPath, args, { encoding: "utf8", ...opts });
const findings = (dir) => node([S + "scan.mjs", here(dir)]).split("\n")[2].replace(/\*\*/g, "");

console.log("\nGreenSkill demo: deliberately wasteful code, fixed by the skill, measured.\n");

console.log("1) Scanner");
for (const d of ["before", "after", "web/before", "web/after"]) console.log(`   ${d.padEnd(11)} ${findings(d)}`);

console.log("\n2) Script that builds the museum tour (40 exhibits, local API with 30 ms latency)\n");
console.log(node(["--expose-gc", here("bench.mjs")]));

console.log("3) Web page in headless Chromium (390 px, cold cache, 3 s window)\n");
if (!existsSync(here("web/after/img"))) node([here("web/make-images.mjs")], { stdio: "ignore" });
const servers = [["before", 4101], ["after", 4102]].map(([v, p]) => spawn(process.execPath, [here("web/serve.mjs"), v, p], { stdio: "ignore" }));
await new Promise((r) => setTimeout(r, 800));
try {
  for (const [v, p] of [["before", 4101], ["after", 4102]])
    node([S + "measure.mjs", "--app", here(`web/${v}`), "--url", `http://localhost:${p}`, "--window", "3000", "--out", here(`../greenskill-web-${v}.json`)]);
  console.log(node([S + "compare.mjs", here("../greenskill-web-before.json"), here("../greenskill-web-after.json")]));
} finally { servers.forEach((s) => s.kill()); }
console.log("Details: SAMPLE-REPORT.md");
