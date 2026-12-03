# GreenSkill report: deliberately wasteful sample

**Verdict:** the museum tour script went from 80 HTTP requests to 2 and from 3.9 s to 0.1 s, with identical output. The gallery page went from 35.5 MB to 227 KB, and its LCP from 508 ms to 128 ms.

The wasteful code is in `before/` and the version the skill fixed is in `after/`. Reproduce everything with `npm run demo` (45 s).

## 1. Tour script: `sample/before/build-tour.mjs` → `sample/after/build-tour.mjs`

| Measure (average of 3 runs, 40 exhibits, local API with 30 ms latency) | Before | After | Saved |
|---|---|---|---|
| HTTP requests | 80 | 2 | **98 %** |
| Wall time | 3854 ms | 91 ms | **98 %** |
| File reads | 40 | 0 | **100 %** |
| Data transferred | 81.5 KB | 80.7 KB | 1 % |
| Scanner findings | 19 (6 high) | 0 | **100 %** |

The output is checked with `deepStrictEqual` on every run. Data transferred barely moves because the same exhibits are still needed: the gain comes from fewer round-trips.

## 2. Gallery page: `sample/web/before/` → `sample/web/after/`

| Measure (headless Chromium, 390 px, cold cache, median of 3) | Before | After | Saved |
|---|---|---|---|
| Bytes transferred | 35 556 KB | 227 KB | **99 %** |
| Requests in the first 3 s | 23 | 11 | **52 %** |
| LCP | 508 ms | 128 ms | **75 %** |
| Scanner findings | 15 (9 high) | 0 | **100 %** |
| CO2e per visit (estimate*) | 5.40 g | 0.03 g | **99 %** |

*Estimate, not a measurement: bytes transferred × the Sustainable Web Design v4 factor (CO2.js, global grid, about 148 g CO2e/GB). For 10 000 visits that is 54 kg → 0.3 kg CO2e.

Measured on a local server: on a mobile network, 35 MB takes over 30 s to download, so the real gap is far larger. The images are synthetic but detailed (600 shapes + grain each), so their compression figures are realistic.

## Fixes, most impactful first

| # | Rule | Before | After |
|---|---|---|---|
| 1 | `heavy-image` | 8 PNG at 1600 px, 4.4 MB each, shown at 320 px | AVIF at 640 px, about 28 KB each (`optimize-images.mjs`), `width`/`height`, `loading="lazy"` below the fold |
| 2 | `network-in-loop` | `await fetch('/exhibits/' + id)` for each id, one after another | One `GET /exhibits?ids=1,…,40` |
| 3 | `n-plus-1-query` | `fetch('/rooms/' + roomId)` 40 times for 5 distinct rooms | Deduplicate with `Set`, one `GET /rooms?ids=…` |
| 4 | `interval-polling` | `setInterval(fetch('/api/visitors'), 500)` | Every 30 s, and only while the tab is visible |
| 5 | `sync-io-in-loop` + `repeated-parse-in-loop` | `JSON.parse(readFileSync(labels.json))` 40 times | Read once at module load |
| 6 | `deep-clone-json` + `copy-in-loop` | `JSON.parse(JSON.stringify(x))`, `list = [...list, x]` (O(n²)) | Keep only the needed fields, `push` |
| 7 | `dom-query-in-loop` + full re-render | `innerHTML` rebuilt after each of the 8 requests | One render after one request |
| 8 | `effect-without-deps` | `useEffect(() => fetch…)` with no deps: refetches after every render | Server Component, data fetched once on the server |
| 9 | `heavy-import` | `import _ from "lodash"` for one sort | Native `toSorted` |
| 10 | `inline-object-prop` | `style={{ … }}` re-created on each render | Hoisted constant |

## Not fixed
Nothing in the sample. In real code, this section lists the false positives (for example a loop over 3 fixed items) and the reason each one is not a problem.
