#!/usr/bin/env node
// GreenSkill scanner: static, zero-dependency detection of resource-hungry code.
// Usage: node scan.mjs <dir> [--json] [--out report.md]
// It only reads files. Fixes are proposed by the skill (SKILL.md), never written here.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, extname } from "node:path";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--")) ?? ".";
const asJson = args.includes("--json");
const outIdx = args.indexOf("--out");
const outFile = outIdx >= 0 ? args[outIdx + 1] : null;

const CODE = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".html", ".vue", ".svelte"]);
const IMG = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".avif", ".svg"]);
const SKIP = new Set(["node_modules", ".next", ".git", "dist", "build", "out", ".vercel", "coverage", ".turbo", "shots", "screenshots", "test-results", "playwright-report"]);
const IMG_LIMIT = 200 * 1024; // 200 KB
const SVG_LIMIT = 50 * 1024;

const fail = (what, fix) => { console.error(`greenskill: ${what}
  fix: ${fix}`); process.exit(1); };
if (!existsSync(root) || !statSync(root).isDirectory())
  fail(`folder not found: ${root}`, "pass the folder to analyse, e.g. node scan.mjs ./src");

const findings = [];
const seen = new Set();
const add = (rule, severity, file, line, snippet, why) =>
  !seen.has(`${rule}|${file}|${line}`) && seen.add(`${rule}|${file}|${line}`) && findings.push({ rule, severity, file, line, snippet: snippet.trim().slice(0, 140), why });

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, files);
    else files.push({ path: p, size: s.size });
  }
  return files;
}

// Line ranges of loop bodies, found by brace matching after a loop header.
const LOOP_HEAD = /\b(for\s*\(|while\s*\(|do\s*\{|\.(forEach|map|flatMap|filter|reduce|some|every)\s*\()/g;
function loopRanges(src) {
  const ranges = [];
  for (const m of src.matchAll(LOOP_HEAD)) {
    let start = m.index;
    if (/^(for|while)/.test(m[0])) {
      // match the header's parentheses; a body without braces ends at the end of its line
      let d = 0, k = src.indexOf("(", m.index);
      for (; k < src.length; k++) { if (src[k] === "(") d++; else if (src[k] === ")" && --d === 0) break; }
      // for (x of <expr>) / for (x in <expr>): <expr> runs once, so the loop starts after the header
      if (m[0].startsWith("for") && /^\(\s*(const|let|var)?\s*[\w$\[\]{},\s]+\s+(of|in)\s/.test(src.slice(src.indexOf("(", m.index), k))) start = k;
      const after = src.slice(k + 1).match(/^\s*/)[0].length + k + 1;
      if (src[after] !== "{") { const end = src.indexOf("\n", after); ranges.push([start, end < 0 ? src.length : end]); continue; }
    }
    let i = src.indexOf("{", start);
    if (i < 0) continue;
    // for array callbacks without braces (x => fetch(x)), take the rest of the line
    const nl = src.indexOf("\n", m.index);
    if (nl >= 0 && i > nl && !m[0].startsWith("for") && !m[0].startsWith("while")) {
      ranges.push([m.index, nl]);
      continue;
    }
    let depth = 0, j = i;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}" && --depth === 0) break;
    }
    ranges.push([start, j]);
  }
  return ranges;
}
const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;
const lineText = (src, idx) => src.split("\n")[lineOf(src, idx) - 1] ?? "";
const inside = (ranges, idx) => ranges.some(([a, b]) => idx > a && idx <= b);

const RULES_IN_LOOP = [
  { rule: "network-in-loop", sev: "high", re: /\b(fetch|axios(\.\w+)?|got|ky|request)\s*\(/g,
    why: "One network round-trip per iteration: batch into one request, or Promise.all with a limit, or cache." },
  { rule: "n-plus-1-query", sev: "high", re: /\b(prisma\.\w+\.\w+|db\.(get|all|run|query|prepare)|\.query|\.findOne|\.findUnique|\.findFirst|knex\(|sql`)\s*[\(`]/g,
    why: "N+1 queries: one DB query per item. Use a single IN (...) / JOIN / findMany({ where: { id: { in } } })." },
  { rule: "sync-io-in-loop", sev: "high", re: /\b(readFileSync|writeFileSync|existsSync|statSync|readdirSync|appendFileSync)\s*\(/g,
    why: "Repeated blocking disk I/O: read once before the loop, keep in memory, write once after." },
  { rule: "repeated-parse-in-loop", sev: "medium", re: /\b(JSON\.parse|JSON\.stringify|structuredClone|new RegExp|localStorage\.(getItem|setItem))\s*\(/g,
    why: "Re-parsing / re-serialising on every iteration: hoist it out of the loop." },
  { rule: "copy-in-loop", sev: "medium", re: /(\[\s*\.\.\.[\w(][^\]]*\]|\{\s*\.\.\.\w+[^}]*\}|\.concat\(|\.slice\(\s*\))/g,
    why: "Copying the whole array/object at each step is O(n²) memory: push/mutate a local, or build once." },
  { rule: "dom-query-in-loop", sev: "low", re: /\bdocument\.(querySelector(All)?|getElementById)\s*\(/g,
    why: "DOM lookup per iteration: query once and reuse the reference." },
];

const RULES_ANYWHERE = [
  { rule: "deep-clone-json", sev: "medium", re: /JSON\.parse\(\s*JSON\.stringify\(/g,
    why: "Full serialise + parse to copy: avoid the copy, or use structuredClone only where mutation happens." },
  { rule: "await-in-sequence", sev: "medium", re: /for\s*\(\s*(const|let)\s+\w+\s+of[^)]*\)\s*\{[^}]*\bawait\b/g,
    why: "Independent awaits run one after another: Promise.all (with a concurrency limit) cuts wall time." },
  { rule: "fetch-in-effect-no-cache", sev: "low", re: /useEffect\([\s\S]{0,200}?\bfetch\(/g,
    why: "Client fetch on mount: prefer a Server Component / static data, or cache (SWR, revalidate)." },
  { rule: "inline-object-prop", sev: "low", re: /\bstyle=\{\{|\b\w+=\{\[\s*[^\]]+\]\}/g,
    why: "New object/array literal on every render breaks memo and re-renders children: hoist constants." },
  { rule: "use-client-heavy", sev: "low", re: /^["']use client["']/gm,
    why: "Client component: everything it imports ships to the browser. Keep 'use client' on small leaves only." },
  { rule: "raw-img-tag", sev: "medium", re: /<img\s(?![^>]*\b(loading|width)=)/g,
    why: "Raw <img>: no lazy loading, no resizing, no modern format. Use next/image (or loading=\"lazy\" + width/height + srcset)." },
  { rule: "heavy-import", sev: "medium", re: /import\s+(\*\s+as\s+\w+|\w+)\s+from\s+["'](lodash|moment|date-fns|rxjs|three|chart\.js|@mui\/icons-material|lucide-react\/dist\/esm\/icons)["']/g,
    why: "Whole-library import inflates the bundle: import the single function/icon, or use a native API." },
  { rule: "interval-polling", sev: "medium", re: /setInterval\(\s*[\s\S]{0,120}?fetch\(/g,
    why: "Polling the network on a timer wakes CPU + radio forever: use events, SSE, or a longer, visibility-aware interval." },
  { rule: "console-in-prod", sev: "low", re: /console\.(log|debug)\(/g,
    why: "Debug logging costs CPU and I/O in production: remove or guard." },
];

const files = walk(root);
for (const f of files) {
  const ext = extname(f.path).toLowerCase();
  const rel = relative(root, f.path).replaceAll("\\", "/");
  if (IMG.has(ext) && !rel.startsWith("greenskill-ignore")) {
    const limit = ext === ".svg" ? SVG_LIMIT : IMG_LIMIT;
    if (f.size > limit)
      add("heavy-image", "high", rel, 0, `${(f.size / 1024).toFixed(0)} KB`,
        `Image over ${limit / 1024} KB: convert to AVIF/WebP, resize to its display width, lazy-load.`);
    else if ([".png", ".jpg", ".jpeg", ".gif", ".bmp"].includes(ext) && f.size > 60 * 1024)
      add("legacy-image-format", "low", rel, 0, `${(f.size / 1024).toFixed(0)} KB ${ext}`,
        "Legacy format: AVIF/WebP is usually 30-60 % lighter.");
    continue;
  }
  if (!CODE.has(ext)) continue;
  const src = readFileSync(f.path, "utf8");
  const loops = loopRanges(src);
  for (const r of RULES_IN_LOOP)
    for (const m of src.matchAll(r.re))
      if (inside(loops, m.index)) add(r.rule, r.sev, rel, lineOf(src, m.index), lineText(src, m.index), r.why);
  const isClient = /^\s*["']use client["']/.test(src) || /\.(html|vue|svelte)$/.test(ext);
  const isTest = /(^|\/)(tests?|__tests__|e2e)\//.test(rel) || /\.(test|spec)\./.test(rel);
  for (const r of RULES_ANYWHERE)
    for (const m of src.matchAll(r.re)) {
      if (r.rule === "inline-object-prop" && !isClient) continue; // server components do not re-render
      if (r.rule === "console-in-prod" && isTest) continue; // test output never ships to production
      add(r.rule, r.sev, rel, lineOf(src, m.index), lineText(src, m.index), r.why);
    }
  // useEffect with no dependency array: match its parentheses and look for a top-level comma.
  for (const m of src.matchAll(/\buse(Layout)?Effect\(/g)) {
    let depth = 0, hasDeps = false, quote = null;
    for (let j = m.index + m[0].length - 1; j < src.length; j++) {
      const c = src[j];
      if (quote) { if (c === "\\") j++; else if (c === quote) quote = null; continue; }
      // comments are skipped: an apostrophe in «// point d'accès» must not open a string
      if (c === "/" && src[j + 1] === "/") { const e = src.indexOf("\n", j); j = e < 0 ? src.length : e; continue; }
      if (c === "/" && src[j + 1] === "*") { const e = src.indexOf("*/", j + 2); j = e < 0 ? src.length : e + 1; continue; }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if ("({[".includes(c)) depth++;
      else if (")}]".includes(c) && --depth === 0) break;
      else if (c === "," && depth === 1) hasDeps = true;
    }
    if (!hasDeps)
      add("effect-without-deps", "high", rel, lineOf(src, m.index), lineText(src, m.index),
        "useEffect without a dependency array runs after every render: add [] or the real deps.");
  }
  if (src.length > 40_000)
    add("huge-module", "low", rel, 0, `${(src.length / 1024).toFixed(0)} KB source`,
      "Very large module: split it, lazy-load with dynamic import() where it is not needed at first paint.");
}

// Calls, inside a loop, to a local function that itself queries the DB or the network (N+1 hidden behind a helper).
const QUERY_IN_BODY = /\b(fetch|axios|prepare|query|findUnique|findFirst|findOne)\s*\(/;
for (const f of files) {
  const ext = extname(f.path).toLowerCase();
  if (!CODE.has(ext)) continue;
  const rel = relative(root, f.path).replaceAll("\\", "/");
  const src = readFileSync(f.path, "utf8");
  const queryFns = new Set();
  for (let pass = 0; pass < 2; pass++) // twice: helpers that call helpers
    for (const m of src.matchAll(/\bfunction\s+(\w+)\s*\([^)]*\)[^{]*\{/g)) {
      let d = 0, j = m.index + m[0].length - 1;
      for (; j < src.length; j++) { if (src[j] === "{") d++; else if (src[j] === "}" && --d === 0) break; }
      const body = src.slice(m.index + m[0].length, j);
      if (QUERY_IN_BODY.test(body) || [...queryFns].some((n) => new RegExp(`\\b${n}\\(`).test(body))) queryFns.add(m[1]);
    }
  if (!queryFns.size) continue;
  const loops = loopRanges(src);
  const names = [...queryFns].join("|");
  for (const m of src.matchAll(new RegExp(`\\.(map|forEach|filter|flatMap|some|every)\\(\\s*(${names})\\s*\\)|\\b(${names})\\(`, "g"))) {
    const direct = m[2];
    if (direct || inside(loops, m.index)) {
      const name = m[2] ?? m[3];
      add("n-plus-1-query", "high", rel, lineOf(src, m.index), lineText(src, m.index),
        `\`${name}()\` runs a query and is called once per item: fetch all items in one query (IN (...) / JOIN), then map in memory.`);
    }
  }
}

// Blocking file read inside a function (runs on every call, e.g. every HTTP request), not once at startup.
for (const f of files) {
  if (!CODE.has(extname(f.path).toLowerCase())) continue;
  const rel = relative(root, f.path).replaceAll("\\", "/");
  if (/(^|\/)(scripts?|tests?|__tests__|e2e)\//.test(rel) || /\.(test|spec)\./.test(rel)) continue;
  const src = readFileSync(f.path, "utf8");
  const loops = loopRanges(src);
  for (const m of src.matchAll(/\breadFileSync\s*\(/g)) {
    if (inside(loops, m.index)) continue; // already reported as sync-io-in-loop
    const before = src.slice(0, m.index);
    const depth = (before.match(/\{/g) ?? []).length - (before.match(/\}/g) ?? []).length;
    const line = lineText(src, m.index);
    if (depth > 0 || /=>\s*readFileSync/.test(line))
      add("sync-io-per-call", "medium", rel, lineOf(src, m.index), line,
        "File read from disk on every call (for a server: every request). If it does not change at runtime, read it once at startup.");
  }
}

// Server hygiene: an HTTP server with no compression, or static files served without cache headers.
{
  const code = files.filter((f) => CODE.has(extname(f.path).toLowerCase())).map((f) => ({ f, src: readFileSync(f.path, "utf8") }));
  const server = code.find(({ src }) => /from\s+["'](hono|express|fastify|koa|@hono\/node-server)["']/.test(src));
  const all = code.map((c) => c.src).join("\n");
  if (server && !/\b(compress|compression|fastifyCompress|zlib)\b/.test(all)) {
    const rel = relative(root, server.f.path).replaceAll("\\", "/");
    add("no-http-compression", "high", rel, 0, "no compress() middleware",
      "HTML/JS/CSS/JSON sent uncompressed: add gzip/brotli (hono: app.use(compress()), express: compression()). Text shrinks 60-80 %.");
  }
  for (const { f, src } of code)
    for (const m of src.matchAll(/serveStatic\s*\(\s*\{[^}]*\}\s*\)/g))
      if (!/cache|maxAge|max-age|onFound/i.test(m[0]))
        add("static-no-cache", "medium", relative(root, f.path).replaceAll("\\", "/"), lineOf(src, m.index), lineText(src, m.index),
          "Static files without Cache-Control: every visit downloads them again. Add max-age (immutable if file names are hashed).");
}

// Large JSON/data bundled into the client
for (const f of files) {
  const rel = relative(root, f.path).replaceAll("\\", "/");
  if (extname(f.path) === ".json" && f.size > 100 * 1024 && !/package(-lock)?\.json$/.test(rel))
    add("big-data-file", "medium", rel, 0, `${(f.size / 1024).toFixed(0)} KB`,
      "Large data file: if a client component imports it, it ships in the bundle. Load it server-side or paginate.");
}

const order = { high: 0, medium: 1, low: 2 };
findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
const count = (s) => findings.filter((f) => f.severity === s).length;

if (asJson) {
  process.stdout.write(JSON.stringify({ root, files: files.length, findings }, null, 2));
} else {
  const md = [
    `# GreenSkill scan: ${root}`,
    "",
    `${files.length} files scanned. **${findings.length} findings**: ${count("high")} high, ${count("medium")} medium, ${count("low")} low.`,
    "",
    "| Severity | Rule | Where | Code | Why it costs |",
    "|---|---|---|---|---|",
    ...findings.map((f) =>
      `| ${f.severity} | \`${f.rule}\` | ${f.file}${f.line ? ":" + f.line : ""} | \`${f.snippet.replaceAll("|", "\\|").replaceAll("`", "'")}\` | ${f.why} |`),
    "",
  ].join("\n");
  if (outFile) writeFileSync(outFile, md);
  process.stdout.write(md);
}
process.exitCode = args.includes("--ci") && count("high") > 0 ? 2 : 0; // --ci: fail on high findings
