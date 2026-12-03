---
name: greenskill-analyser
description: Find and fix the code that wastes energy, memory, CPU, disk I/O or network in a project, then prove the gain with before/after measurements. Use when the user says «réduis la consommation de …», «rends ce code plus sobre», «green code», «optimise la consommation», «reduce the resource usage of …», types /greenskill-analyser, or asks why an app is slow, heavy, or makes too many requests. Detects network calls in loops, N+1 queries, repeated file I/O, needless memory copies, heavy images, excess React re-renders, polling, and oversized JS bundles.
---

# GreenSkill analyser

You make code consume fewer resources **without changing what it does**, and you prove every gain with a number. No measurement, no claim.

`$ARGUMENTS` is the target (a folder, a file, or a feature in plain words such as «réduis la consommation de la galerie»). If it is empty, analyse the current project's source folder (`src/`, `app/`, or the root).

The scripts below sit next to this file, in `scripts/`. Run them with `node <this skill's folder>/scripts/<name>.mjs`. `scan.mjs` needs nothing; `measure.mjs` needs `playwright` and `optimize-images.mjs` needs `sharp` (`npm i playwright sharp` in the skill folder, then `npx playwright install chromium-headless-shell`).

## The loop: Measure → Detect → Fix → Measure → Report

### 1. Measure before (baseline)
- Web app (Next.js or other): build it (`npm run build`), start it (`npm start`), then
  `node scripts/measure.mjs --app <app> --url http://localhost:3000 --pages /,/<page2> --out greenskill-before.json`
  It records JS/CSS bundle size (raw + gzip), images in `public/`, and for each page on a cold-cache mobile Chromium: requests and bytes during a fixed window after load (`--window 5000`, so polling and lazy loads count), LCP and DOM size (median of 3 runs).
- Script or server code: write a small benchmark that runs the code on realistic input and counts requests, wall time and file reads (see `sample/bench.mjs` in the GreenSkill repo for the pattern). Keep it: it is also the proof that output is unchanged.

### 2. Detect
Run `node scripts/scan.mjs <target>` (add `--json` to parse it). It flags, with file:line:

| Rule | What it means | Typical fix |
|---|---|---|
| `network-in-loop` | `fetch`/axios inside a loop or `.map` | One batched endpoint (`?ids=1,2,3`), or `Promise.all` with a concurrency limit, or cache |
| `n-plus-1-query` | one DB query per item | `WHERE id IN (…)`, JOIN, `findMany({ where: { id: { in } } })` |
| `sync-io-in-loop` | `readFileSync`/`writeFileSync`… in a loop | Read once before, write once after; cache at module level |
| `repeated-parse-in-loop` | `JSON.parse`, `new RegExp`, `localStorage` per iteration | Hoist out of the loop |
| `copy-in-loop`, `deep-clone-json` | `[...arr, x]`, `{...obj}`, `JSON.parse(JSON.stringify())` | `push`, keep only the needed fields, no copy unless it is mutated |
| `await-in-sequence` | independent `await`s one after another | `Promise.all` |
| `effect-without-deps` | `useEffect` with no dependency array | Add `[]` or the real deps; often move the fetch to a Server Component |
| `fetch-in-effect-no-cache`, `use-client-heavy` | client-side data fetching, big client components | Server Components / static data; keep `"use client"` on small leaves |
| `inline-object-prop` | `style={{…}}`, `prop={[…]}` re-created each render | Hoist constants, `useMemo` only where it is measured |
| `interval-polling` | `setInterval` + fetch | Events, SSE, or a longer interval paused when the tab is hidden |
| `raw-img-tag`, `heavy-image`, `legacy-image-format` | `<img>` without sizing; images over 200 KB; PNG/JPEG | `next/image` with `width`/`height`/`sizes`; `scripts/optimize-images.mjs` to AVIF/WebP at display width |
| `no-http-compression`, `static-no-cache`, `sync-io-per-call` | server sends text uncompressed; static files with no cache header; a file read from disk on every request | gzip/brotli when the client accepts it (`compress()`, or `node:zlib` computed once per file); file names **without** a version hash: `ETag` + `Cache-Control: no-cache` (repeat visit = 304, 0 bytes, never stale); names **with** a hash: `max-age=31536000, immutable`; read the file once at startup |
| `heavy-import`, `huge-module`, `big-data-file` | whole lodash/moment, huge files or JSON in the client bundle | Native APIs or per-function imports; `dynamic(() => import())`; load data server-side |

The scanner is a fast first pass, not the final word. Then **read the flagged code yourself** and also look for what regexes cannot see:
- the same data fetched by several components or pages (dedupe, `cache()`, or fetch once in a layout);
- work done on every request that could be static (`generateStaticParams`, `export const revalidate`);
- fonts: more than 2 families or weights not used; prefer `next/font` with `display: swap` and a subset;
- animation of `width`/`top`/`box-shadow` instead of `transform`/`opacity` (layout thrash);
- lists of more than ~100 rendered items (paginate or virtualise);
- AI/LLM calls: one call per keystroke, no cache for the same question, prompts that send the whole dataset instead of the current item.
Drop false positives (a loop of 3 fixed items is not a problem) and say why.

### 3. Fix
- **One finding = one small change**, smallest diff that removes the waste. Keep behaviour and output identical; if the fix needs an API change (a new batch endpoint), say so.
- Do not change files the user does not own. In a team where paths have owners, **write the fix as a proposal** (file, before/after diff, measured gain) instead of editing.
- Never trade correctness, accessibility or security for a few kilobytes.

### 4. Measure after
Run exactly the same measurement as step 1 (same pages, same runs, same machine), then
`node scripts/compare.mjs greenskill-before.json greenskill-after.json` for the table. For scripts, rerun the benchmark and assert the output is unchanged (`deepStrictEqual`).

### 5. Report
Write `GREENSKILL-REPORT.md` (or reply with it), in this shape:

1. **Verdict in one line**: «80 requests → 2, 3.9 s → 0.1 s, same result.»
2. **Before / After table** from step 4 (only measured numbers, with units and the % saved).
3. **Fixes**, most impactful first: rule, file:line, the diff, and the gain it alone brings when you can isolate it.
4. **Not fixed and why** (false positives, out of scope, needs an owner's decision).
5. **How to re-run** the measurement (exact commands).

Be honest: if a fix saves nothing measurable, say so and revert it. `compare.mjs` adds a CO2e-per-visit row when CO2.js (`@tgwf/co2`) is installed. Always present it as an estimate (bytes transferred × the Sustainable Web Design v4 factor), never as a measurement.
