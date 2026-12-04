# GreenSkill report: the national project (our two museums)

GreenSkill was run **read-only** on the code of both teams. Fixes are **proposals** sent to each file's owner, who applies them.

| Project | Findings (scanner + reading) | Verdict |
|---|---|---|
| **grandline/app** «Le Musée Vivant» (Node, Hono, SQLite) | 3 high, 5 medium | 4 real fixes, measured below |
| **maurinight/app** «Musée 2046» (Next.js) | 0 high, 0 medium, 3 low | Already sober: the 3 low findings are justified (see the end) |

---

## grandline/app: FINAL result after the owner applied the fixes

b5 applied the 4 proposals as `green:` commits: `5f5a475`, `bfc3020`, `c0c2b2a`, `5eaf0ce`; `tsc` passes. Then GreenSkill measured both versions **the same way**. For each, a snapshot of grandline's history (`git archive`, nothing written to their repo) is started on a fresh temporary database with 20 open exhibitions created through the public API, and queried over real HTTP like a browser (`Accept-Encoding: br, gzip`).

| `58d1845` (before `green:`) → `5eaf0ce` (after) | Before | After | Saved |
|---|---|---|---|
| `/` (HTML) on the wire | 8.3 KB | 2.9 KB | **65 %** |
| `/assets/app.js` on the wire | 23.4 KB | 7.4 KB | **68 %** |
| `/assets/app.css` on the wire | 26.9 KB | 6.5 KB | **76 %** |
| `/api/exhibitions` (JSON) on the wire | 44.9 KB | 3.6 KB | **92 %** |
| **First visit + exhibitions, total** | **103.5 KB** | **20.3 KB** | **80 %** |
| **Repeat visit: assets downloaded again** | **50.3 KB** | **0 KB** (`Cache-Control: public, max-age=3600`) | **100 %** |
| SQL queries per `GET /api/exhibitions` | 21 | 2 | **90 %** |
| SQL queries per `curate()` with 12 items (id check) | 12 | 1 | **92 %** |
| Disk reads per page view (`index.html`) | 1 | 0 | **100 %** |
| CO2e per first visit (estimate*) | 0.016 g | 0.003 g | 80 % |

**What we do not claim:** the server time of `/api/exhibitions` over HTTP. Across 3 runs, the SQL fix alone saves 4 to 34 %: that is inside the noise, because HTTP and JSON cost more than the 19 queries we removed. Measured in-process (table below), the SQL fix saves 50 %. On localhost, gzip adds 1 to 3 ms of CPU per JSON response. That trade is worth it on any real network: the 41.3 KB saved on this response alone are about 34 ms on a 10 Mbit/s 4G link.

Proof: `node proofs/grandline/bench-http.mjs ../../grandline/app 58d1845 5eaf0ce` (output in `proofs/grandline/http-before-after.txt`).
*Estimate, not a measurement: bytes × Sustainable Web Design v4 (CO2.js, about 148 g CO2e/GB). At 10 000 first visits that is about 160 g → 30 g CO2e.

## grandline/app: second pass (`e108d75` → `20c4434`)
A later read-only pass found one more real N+1, in `src/domain/parcours.ts`: `byTitle()` made 2 queries for each work of the guided tour and of the «hasards» collection. b5 applied our proposal: one batched `title_key` lookup, then `getByIds()` (one `WHERE id IN (…)`). GreenSkill re-measured **the real code at both commits** (snapshots, fresh temporary database, SQL counted per call):

| Request | SQL before | SQL after | Answer |
|---|---|---|---|
| `GET /api/visite` | 10 | 2 | same works, same order, same text |
| `GET /api/collections/hasards` | 10 | 2 | same works, same order, same text |

Every field of the old answer is unchanged in the new one; the same commit also adds 3 fields (`who`, `why`, `image`), which are not part of this fix. Proof: `node proofs/grandline/bench-parcours-commits.mjs ../../grandline/app e108d75 20c4434` (output in [proofs/grandline/parcours-e108d75-20c4434.txt](proofs/grandline/parcours-e108d75-20c4434.txt)).

The same commit replaces `max-age=3600` on `/assets/*` with `Cache-Control: no-cache` + a weak `ETag`, as we advised: the file names are not hashed, so a 1-hour cache could serve a stale file after a deploy. A repeat visit now asks once per asset and gets a `304` with no body, so the assets are still not downloaded again (b5 checked the 304 live; GreenSkill did not re-measure it). The 2nd pass also showed that `fresque.ts:115` was a false positive of our scanner (a query in a `for…of` header runs once): fixed in the scanner, with a test.

## grandline/app: the proposals as sent (measured before they were applied)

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

## Musée 2046 (maurinight/app): our national project, at `f77ff32`

The challenge targets «le code développé dans le cadre de la réponse au sujet national» (see [CONFORMITE-DEFI.md](CONFORMITE-DEFI.md)), so this is the main run.

### The guide's AI calls (the biggest resource cost in the museum)
Every question asked to the guide calls `claude-opus-5-5`, **even when the same question about the same exhibit has already been answered**. That case is frequent: /copilote shows the jury 3 fixed test questions, and every judge types them. The rest of the guide is already sober: 1 call per question, no retries, a 12 s timeout, `effort: "low"`, no call on page load. We keep all of that.

**Applied** by the guide's owner in commit `bd82184` (branch `chemin`), after our proposal ([proofs/maurinight/route.proposed.ts](proofs/maurinight/route.proposed.ts), +13 lines, 1 changed in `src/app/api/guide/route.ts`). The committed version also shares one in-flight call between identical questions arriving together, and puts the model name in the key:
- keep each **AI** answer for 24 h, keyed on the exhibit and the normalised question;
- serve a hit before the rate limit, with `aiCalls: 0`, so the badge stays truthful;
- never cache fallbacks; at most 500 entries.

| Same scenario, `f77ff32` (before) vs `bd82184` (the fix as committed): 10 judges × the 3 /copilote questions + 20 visitors × «Qu'est-ce que je vois ici ?» | Before | After | Saved |
|---|---|---|---|
| Model calls | 50 | 4 | **92 %** |
| Data sent to the model | 92.7 KB | 7.4 KB | **92 %** |
| Answers in AI mode | 50 / 50 | 50 / 50 | same |

How it was measured: the **real** route and the **real** Anthropic SDK, from two `git archive` snapshots (nothing written to their repo). The model was a local fake API (`ANTHROPIC_BASE_URL`) that counts calls and bytes: no key, no cost. The scenario is stated, not observed: with fewer repeated questions the gain is lower, and with 0 repeats it is 0. Re-run: `node proofs/maurinight/bench-guide.mjs ../app f77ff32 bd82184` (output in [proofs/maurinight/guide-f77ff32-bd82184.txt](proofs/maurinight/guide-f77ff32-bd82184.txt)); the committed fix gives exactly the figures measured on the proposal ([guide-before-after.txt](proofs/maurinight/guide-before-after.txt)).

Left to the guide's owner (not measured, so not claimed):
- a lighter model than Opus for 2–3 sentence answers, since it changes answer quality;
- a shared cache if the app runs on several serverless instances.

### Page weight (measured at `f77ff32`, no fix needed)
Production build of a `git archive` snapshot, `next start`, headless Chromium at 390 px with a cold cache ([proofs/maurinight/pages-f77ff32.json](proofs/maurinight/pages-f77ff32.json)):

| Page | Requests | Transferred | LCP |
|---|---|---|---|
| `/` | 14 | 245.7 KB | 228 ms |
| `/salles/sante` | 13 | 240.5 KB | 192 ms |
| `/visite/vaccin-hpv` | 16 | 248.5 KB | 216 ms |
| `/copilote` | 13 | 240.9 KB | 276 ms |

The whole bundle: 15 JS files at 190.4 KB gzip, 3 CSS files at 6.1 KB gzip, 1 image (11.6 KB). Every page is under 250 KB and paints in under 0.3 s, measured locally, so the network is not counted. Nothing here is worth a change: the cost of the museum is the AI guide above, not the pages. Re-run: `node proofs/maurinight/bench-pages.mjs ../app f77ff32` (under the heavy-job lock). The snapshot sets `turbopack.root` so it can use the app's `node_modules`; this changes file resolution only.

### After the merge (`305d935`: museum + Data Detective + offline assistant + MCP)
The three ports from vallomar (Réserver/Data Detective, the offline assistant, «Pour les IA») joined the museum. Same method: production build of a snapshot, headless Chromium at 390 px, cold cache ([proofs/maurinight/pages-305d935.json](proofs/maurinight/pages-305d935.json)).

| Page | Requests | Transferred | LCP |
|---|---|---|---|
| `/` | 16 | 265.2 KB | 460 ms |
| `/salles/sante` | 22 | 547.9 KB | 448 ms |
| `/reservations` | 29 | 302.5 KB | 272 ms |
| `/reservations/S-2030-SAM-14/verifier` | 22 | 286.4 KB | 288 ms |
| `/assistant` | 19 | 295.4 KB | 184 ms |
| `/mcp` | 22 | 273.5 KB | 236 ms |

Bundle: 23 JS files at 418.4 KB gzip (190.4 KB before the ports), 7 CSS files at 17.3 KB gzip. `/salles/sante` is a new design since `f77ff32` (one page per room, with its images), so its two figures are not compared here.

**One real cost found and fixed: a page left open keeps asking the server.** The Réserver page shares its places live with the AIs, so it asked `/api/site` every 3 s, even when nothing changed. A visitor who leaves the tab open costs 20 requests a minute. Fix in `src/lib/store.ts` (`29a5fa1`): 3 s for 30 s after the page opens, after a change from the server or after the visitor's own action, then 15 s while nothing changes. The Concierge page keeps its 1.2 s live mode.

| `/reservations` open and idle for 120 s | `305d935` | `29a5fa1` | Saved |
|---|---|---|---|
| Requests to `/api/site` | 40 | 16 | **60 %** |
| Bytes received | 18.9 KB | 7.5 KB | **60 %** |
| After the first 30 s | 20 per minute | 4 per minute | **80 %** |
| Page load (requests / bytes) | 29 / 302.5 KB | 29 / 302.7 KB | same |

The cost: when the page has been idle for over 30 s, a booking made by an AI appears within 15 s instead of 3 s. Re-run: `node proofs/maurinight/bench-pages.mjs ../app <rev> <out.json> "/reservations" "/reservations:120"` (logs in `proofs/maurinight/idle-*.log`).

Scanner on `305d935`: 98 findings. None of the others is a runtime cost:
- 34 «heavy images» are captures in `docs/`, never served;
- `public/sw.js` fetches a few CSS files once, at install;
- the rest is build scripts and the local-dev file store.

It also found a false positive of the scanner itself (an apostrophe in a comment, `// point d'accès`, hid a `useEffect` dependency array): fixed in GreenSkill with a test (`f45c6bb`).

### Scanner on the museum
9 findings: 4 high, 5 low. None of them is a runtime cost:

| Finding | Verdict |
|---|---|
| `heavy-image` × 4: `docs/*.png` (0.3–1.1 MB) | README captures. They are referenced by no page and not even by the README, so they are never downloaded by a visitor. Optional: WebP if they are ever shown |
| `use-client-heavy`: Guide, LazyGuide, SiteHeader, TourNav | Small leaves that need state. The guide is already loaded after the exhibit (`next/dynamic`, `ssr: false`) |
| `inline-object-prop`: `TourNav.tsx:59` | `transform` changes on every step, so it cannot be hoisted |
| (fixed in GreenSkill) `console-in-prod` in `fallback.test.ts` | A false positive of our scanner on a test file: fixed, with a test |

## maurinight/app: already sober (first run, earlier in the night)
| Finding | Why it stays |
|---|---|
| `use-client-heavy`: `SiteHeader.tsx`, `TourNav.tsx` | Two small leaves (scroll shadow, tour navigation): `"use client"` is on the leaves only, as recommended |
| `inline-object-prop`: `TourNav.tsx:47` `style={{ transform: scaleX(...) }}` | The value changes on every step: it can't be hoisted, and the animation uses `transform`, which is the right choice |

The scan also produced a false positive on `SiteHeader`'s `useEffect` (it does have `[]`). It is fixed in the scanner and covered by a test.
The bundle, request and LCP measurements are in the Musée 2046 section above («Page weight»).

## Re-run
```bash
cd maurinight/greenskill
node skills/greenskill-analyser/scripts/scan.mjs ../../grandline/app
node proofs/grandline/bench-transfer.mjs ../../grandline/app
cd ../../grandline/app && npx tsx ../../maurinight/greenskill/proofs/grandline/bench-domain.ts
```
