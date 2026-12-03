# GreenSkill report: deliberately wasteful sample

**Verdict:** building the museum tour went from 80 HTTP requests to 2, and from 3.8 s to 0.1 s. Disk reads dropped from 40 to 0, and the hall image from 3.8 MB to 97 KB. The output is identical.

The sample lives in `sample/before/` (wasteful) and `sample/after/` (fixed by the skill). Reproduce it with `npm run demo`.

## Before / after (measured)

| Measure (average of 3 runs, 40 exhibits, local API with 30 ms latency) | Before | After | Saved |
|---|---|---|---|
| HTTP requests | 80 | 2 | **98 %** |
| Wall time | 3828 ms | 108 ms | **97 %** |
| File reads | 40 | 0 | **100 %** |
| Data transferred | 81.5 KB | 80.7 KB | 1 % |
| Hall image (`hall.png` → `hall.avif`, 1200 px wide) | 3839 KB | 97 KB | **97 %** |
| Scanner findings | 19 (6 high) | 0 | **100 %** |

The output is checked with `deepStrictEqual` on every run. Data transferred barely moves because the same exhibits are still needed: the gain comes from fewer round-trips, not fewer bytes.

## Fixes, most impactful first

| # | Rule | Before | After |
|---|---|---|---|
| 1 | `network-in-loop` | `await fetch('/exhibits/' + id)` × 40, one after another | One `GET /exhibits?ids=1,…,40` |
| 2 | `n-plus-1-query` | `fetch('/rooms/' + roomId)` × 40 for 5 distinct rooms | Deduplicate with `Set`, one `GET /rooms?ids=…` |
| 3 | `sync-io-in-loop` + `repeated-parse-in-loop` | `JSON.parse(readFileSync(labels.json))` × 40 | Read once at module load |
| 4 | `deep-clone-json` + `copy-in-loop` | `JSON.parse(JSON.stringify(exhibit))`, `tour = [...tour, stop]` (O(n²)) | Destructure only the needed fields, `push` |
| 5 | `effect-without-deps` | `useEffect(() => fetch…)` with no deps: refetches after every render | Server Component, data fetched once on the server |
| 6 | `interval-polling` | `setInterval(fetch('/api/visitors'), 1000)` | Removed (no user need); if needed, use SSE or pause on `visibilitychange` |
| 7 | `heavy-import` | `import _ from "lodash"` for one sort | Native `toSorted` |
| 8 | `raw-img-tag` + `heavy-image` | `<img src=".png">` at 3.8 MB | `next/image` with `width`/`height`/`sizes` + AVIF |
| 9 | `inline-object-prop` | `style={{ … }}` re-created on each render | Hoisted constant |

## Not fixed
None in the sample. In real code, the skill lists false positives here (for example a loop over 3 fixed items) with the reason.
