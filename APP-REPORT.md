# GreenSkill report: the national project (our two museums)

GreenSkill was run **read-only** on the code of both teams. Fixes are **proposals** sent to each file's owner, who applies them.

| Project | Findings (scanner + reading) | Verdict |
|---|---|---|
| **grandline/app** «Le Musée Vivant» (Node, Hono, SQLite) | 3 high, 5 medium | 4 real fixes, measured below |
| **maurinight/app** «Musée 2046» (Next.js) | 0 high, 0 medium, 3 low | Already sober: the 3 low findings are justified (see the end) |

---

## grandline/app: measured gains

### 1. N+1 on `GET /api/exhibitions` (high)
`listExhibitions()` → `rows.map(toExhibition)`, and each `toExhibition` runs its own query. That makes 1 + N queries, and every call recompiles each statement with `prepare`.
Found by the `n-plus-1-query` rule, which follows calls to helper functions that query the DB.

| `GET /api/exhibitions`, 20 open exhibitions, average of 200 calls | Before | After | Saved |
|---|---|---|---|
| SQL queries per call | 21 | 2 | **90 %** |
| SQL compilations (`prepare`) per call | 21 | 1 | **95 %** |
| Time per call | 6.26 ms | 3.16 ms | **50 %** |

Output identical (`deepStrictEqual`). Proof: `proofs/grandline/bench-domain.ts`, run on a temporary copy of the database.

Proposed change in `src/domain/achievements.ts` (owner: b5):
```ts
export function listExhibitions(limit = 20): ExhibitionWithItems[] {
  const rows = getDb().prepare(`SELECT id, title, intro, origin, created_at, ends_at FROM exhibitions
     WHERE ends_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(Math.min(Math.max(1, Math.trunc(limit)), 50)) as unknown as ExhibitionRow[];
  if (!rows.length) return [];
  // one query for the items of every exhibition, instead of one query per exhibition
  const items = getDb().prepare(
    `SELECT i.exhibition_id AS ex, ${ACH_COLS.split(', ').map((c) => 'a.' + c).join(', ')}
     FROM exhibition_items i JOIN achievements a ON a.id = i.achievement_id
     WHERE i.exhibition_id IN (${rows.map(() => '?').join(',')}) ORDER BY i.exhibition_id, i.position`,
  ).all(...rows.map((r) => r.id)) as unknown as (AchievementRow & { ex: number })[];
  const byEx = new Map<number, Achievement[]>();
  for (const it of items) {
    const list = byEx.get(it.ex) ?? [];
    list.push(toAchievement(it));
    byEx.set(it.ex, list);
  }
  return rows.map((r) => toExhibitionWith(r, byEx.get(r.id) ?? []));
}
```
`toExhibitionWith(r, achievements)` is `toExhibition` without its query: the object it builds stays the same. `getExhibition` keeps calling `toExhibition`.

### 2. N+1 in `curate()` (high)
`ids.filter((i) => !getById(i))` makes up to 12 queries to check that the ids exist. One query does the same job:
```ts
const found = new Set((getDb().prepare(`SELECT id FROM achievements WHERE id IN (${ids.map(() => '?').join(',')})`)
  .all(...ids.map(Number)) as { id: number }[]).map((r) => String(r.id)));
const missing = ids.filter((i) => !found.has(i));
```
Gain: 12 → 1 query for a 12-item exhibition (counted, not timed: `curate` is rare).

### 3. No HTTP compression (high)
`src/server.ts` sends HTML, JS, CSS and JSON uncompressed.

| First visit (real files from `public/`) | Sent today | gzip | brotli |
|---|---|---|---|
| index.html | 8.2 KB | 2.9 KB | 2.6 KB |
| assets/app.js | 23.4 KB | 7.4 KB | 7.1 KB |
| assets/app.css | 26.9 KB | 6.5 KB | 6.2 KB |
| **Total** | **58.8 KB** | **16.9 KB (−71 %)** | **16.1 KB (−73 %)** |

Proof: `node proofs/grandline/bench-transfer.mjs ../../grandline/app`. The JSON responses from `/api` shrink too.
```ts
import { compress } from 'hono/compress';
app.use('*', compress()); // before the routes; leave /api/events (SSE) out if buffering shows up
```

### 4. Static files without cache, and `index.html` read from disk on every request (medium)
- `serveStatic({ root: './public' })` sets no `Cache-Control`, so **every repeat visit downloads the 50.6 KB of assets again**. With a cache header that drops to 0 KB.
- `const indexHtml = () => readFileSync(...)`: one synchronous disk read **on every page view**, which blocks the event loop. The file never changes at runtime: read it once.
```ts
const INDEX_HTML = readFileSync(resolve(PUBLIC_DIR, 'index.html'), 'utf8'); // once, at startup
app.use('/assets/*', serveStatic({ root: './public',
  onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=3600') })); // 1 h: file names are not hashed
app.get('*', (c) => c.html(INDEX_HTML));
```
Gain: 1 → 0 disk reads per page view; 50.6 KB → 0 KB per repeat visit (within the hour).

### Not fixed in grandline, and why
| Finding | Why it stays |
|---|---|
| `copy-in-loop` in `public/assets/app.js:76` (`[...(byYear.get(y) ?? []), a]`) | Real but tiny: about 30 items, once per render. The fix (`push`) is offered to b5 as optional |
| `await-in-sequence` in `scripts/shots.mjs` | Dev tool for screenshots: it runs one viewport after another on purpose |
| `console-in-prod` in `server.ts` (2 lines at startup) | Printed once at startup: useful, costs nothing |

---

## maurinight/app: already sober
| Finding | Why it stays |
|---|---|
| `use-client-heavy`: `SiteHeader.tsx`, `TourNav.tsx` | Two small leaves (scroll shadow, tour navigation): `"use client"` is on the leaves only, as recommended |
| `inline-object-prop`: `TourNav.tsx:47` `style={{ transform: scaleX(...) }}` | The value changes on every step: it can't be hoisted, and the animation uses `transform`, which is the right choice |

The scan also produced a false positive on `SiteHeader`'s `useEffect` (it does have `[]`). It is fixed in the scanner and covered by a test.
The bundle, request and LCP measurements of maurinight run after cb's `next build` (machine-wide heavy-job lock).

## Re-run
```bash
cd maurinight/greenskill
node skills/greenskill-analyser/scripts/scan.mjs ../../grandline/app
node proofs/grandline/bench-transfer.mjs ../../grandline/app
cd ../../grandline/app && npx tsx ../../maurinight/greenskill/proofs/grandline/bench-domain.ts
```
