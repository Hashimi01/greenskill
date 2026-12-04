// npm test: the scanner finds the waste, stays quiet on the fixed code, and the fixes keep the output identical.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
(await import("../sample/make-hall.mjs")).makeHall(); // heavy sample image, generated (not in git)
const scan = (dir) => JSON.parse(execFileSync(process.execPath, [here("../skills/greenskill-analyser/scripts/scan.mjs"), here(dir), "--json"], { encoding: "utf8" })).findings;
const rules = (f) => new Set(f.map((x) => x.rule));

test("scanner flags every kind of waste in the wasteful script and component", () => {
  const r = rules(scan("../sample/before"));
  for (const k of ["network-in-loop", "sync-io-in-loop", "deep-clone-json", "copy-in-loop", "effect-without-deps", "interval-polling", "heavy-import", "raw-img-tag", "heavy-image"])
    assert.ok(r.has(k), `missing ${k}`);
});

test("scanner flags the wasteful web page", () => {
  const r = rules(scan("../sample/web/before"));
  for (const k of ["network-in-loop", "interval-polling", "copy-in-loop", "dom-query-in-loop"]) assert.ok(r.has(k), `missing ${k}`);
});

test("scanner reports nothing on the fixed code", () => {
  assert.deepEqual(scan("../sample/after"), []);
  assert.deepEqual(scan("../sample/web/after").filter((f) => f.rule !== "heavy-image"), []);
});

test("useEffect: [] after an options object is not a false positive; a missing array is caught", () => {
  const f = scan("fixtures").filter((x) => x.rule === "effect-without-deps" && x.file !== "effect-comment.tsx");
  assert.deepEqual(f.map((x) => x.line), [10]);
});

test("server: hidden N+1 behind helpers, file read per request, no compression, static without cache", () => {
  const f = scan("fixtures").filter((x) => x.file === "server.ts");
  const has = (rule, line) => f.some((x) => x.rule === rule && (line === undefined || x.line === line));
  assert.ok(has("n-plus-1-query", 15), "rows.map(withDetails) where withDetails -> getItem -> prepare");
  assert.ok(has("sync-io-per-call", 19));
  assert.ok(has("no-http-compression"));
  assert.ok(has("static-no-cache", 20));
});

test("fixed tour script: same output, far fewer requests and file reads", () => {
  const out = execFileSync(process.execPath, [here("../sample/bench.mjs")], { encoding: "utf8" });
  assert.match(out, /Output identical/);
  assert.match(out, /HTTP requests \| 80 +\| 2 /);
  assert.match(out, /File reads \| 40 +\| 0 /);
});

test("console.log in a test file is not reported as production logging", () => {
  assert.deepEqual(scan("fixtures").filter((x) => x.file === "guide.test.ts"), []);
});

test("a query in a for…of header runs once: not N+1; a query in the loop body is", () => {
  const f = scan("fixtures").filter((x) => x.file === "loop-header.ts" && x.rule === "n-plus-1-query");
  assert.deepEqual(f.map((x) => x.line), [9]);
});

test("useEffect: an apostrophe in a comment does not hide the dependency array", () => {
  const f = scan("fixtures").filter((x) => x.file === "effect-comment.tsx" && x.rule === "effect-without-deps");
  assert.deepEqual(f.map((x) => x.line), [11]);
});

test("clear error on a wrong folder", () => {
  const r = spawnSync(process.execPath, [here("../skills/greenskill-analyser/scripts/scan.mjs"), "no-such-folder"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /folder not found[\s\S]*fix:/);
});
