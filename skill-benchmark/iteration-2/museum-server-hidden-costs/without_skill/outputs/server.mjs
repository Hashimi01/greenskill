// Musée — small API + site server (Node, node:sqlite, no dependency).
// GET /                 -> public/index.html
// GET /assets/<file>    -> public/assets/<file>
// GET /api/exhibitions  -> open exhibitions with their items
//
// Sobriety notes (same bodies as before, less work and fewer bytes):
// - prepared statements are created once, not on every call;
// - /api/exhibitions runs 2 queries instead of 1 + N + N*M (N+1 removed);
// - the JSON is serialized once and reused until the database changes
//   (checked with SQLite total_changes(), so writes through `db` are seen);
// - static files are read once and kept in memory (re-read only if the file
//   changes on disk), no more synchronous disk read on every request;
// - responses are compressed (brotli / gzip, computed once per content
//   version) when the client accepts it, and carry an ETag so browsers get
//   a body-less 304 when they already have the content.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { brotliCompressSync, gzipSync, constants as zc } from "node:zlib";

const here = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC = join(here, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

export const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE exhibitions (id INTEGER PRIMARY KEY, title TEXT, intro TEXT);
  CREATE TABLE achievements (id INTEGER PRIMARY KEY, title TEXT, year INTEGER, summary TEXT);
  CREATE TABLE items (exhibition_id INTEGER, achievement_id INTEGER, position INTEGER);
`);
{
  // Seed in one transaction with statements prepared once.
  const insA = db.prepare("INSERT INTO achievements VALUES (?, ?, ?, ?)");
  const insE = db.prepare("INSERT INTO exhibitions VALUES (?, ?, ?)");
  const insI = db.prepare("INSERT INTO items VALUES (?, ?, ?)");
  db.exec("BEGIN");
  for (let a = 1; a <= 40; a++) insA.run(a, `Avancée ${a}`, 2006 + a, "Une avancée qui a changé la vie des gens. ".repeat(6));
  for (let e = 1; e <= 20; e++) {
    insE.run(e, `Exposition ${e}`, "Une exposition proposée par un visiteur.");
    for (let p = 0; p < 6; p++) insI.run(e, ((e + p) % 40) + 1, p);
  }
  db.exec("COMMIT");
}

const qExhibitions = db.prepare("SELECT id, title, intro FROM exhibitions ORDER BY id");
// One query for every item of every exhibition, in the same per-exhibition
// order as before (position). LEFT JOIN keeps links to missing achievements
// (they were `undefined` before and still are).
const qItems = db.prepare(`
  SELECT i.exhibition_id AS eid, a.id AS id, a.title AS title, a.year AS year, a.summary AS summary, a.id IS NOT NULL AS found
  FROM items i LEFT JOIN achievements a ON a.id = i.achievement_id
  ORDER BY i.exhibition_id, i.position, i.rowid`);
const qChanges = db.prepare("SELECT total_changes() AS n");

export function listExhibitions() {
  const byExhibition = new Map();
  for (const r of qItems.all()) {
    let list = byExhibition.get(r.eid);
    if (!list) byExhibition.set(r.eid, (list = []));
    if (!r.found) { list.push(undefined); continue; }
    // Same shape as a node:sqlite row (null prototype, same key order).
    const a = Object.create(null);
    a.id = r.id; a.title = r.title; a.year = r.year; a.summary = r.summary;
    list.push(a);
  }
  return qExhibitions.all().map((row) => ({ id: row.id, title: row.title, intro: row.intro, items: byExhibition.get(row.id) ?? [] }));
}

// ---------- response cache: body + precompressed variants + ETag ----------

const MIN_COMPRESS = 1024; // below this, compression costs more than it saves

function makeEntry(type, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const entry = { type, body: buf, etag: `"${createHash("sha1").update(buf).digest("base64url")}"`, br: null, gzip: null };
  if (buf.length >= MIN_COMPRESS) {
    entry.br = brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    entry.gzip = gzipSync(buf, { level: 9 });
  }
  return entry;
}

function accepts(header, coding) {
  if (!header) return false;
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (name.trim().toLowerCase() !== coding) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return !q || Number(q.slice(2)) > 0;
  }
  return false;
}

function sendEntry(req, res, entry, cacheControl) {
  const headers = { "content-type": entry.type, etag: entry.etag, "cache-control": cacheControl };
  if (entry.br) headers.vary = "Accept-Encoding";
  const inm = req.headers["if-none-match"];
  if (inm && inm.split(",").some((t) => t.trim().replace(/^W\//, "") === entry.etag)) {
    res.writeHead(304, headers);
    return res.end();
  }
  let body = entry.body;
  if (entry.br) {
    const ae = req.headers["accept-encoding"];
    if (accepts(ae, "br")) { body = entry.br; headers["content-encoding"] = "br"; }
    else if (accepts(ae, "gzip")) { body = entry.gzip; headers["content-encoding"] = "gzip"; }
  }
  headers["content-length"] = body.length;
  res.writeHead(200, headers);
  res.end(body);
}

function send(res, status, type, body) {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

// API cache, invalidated when the database content changes.
let apiCache = null;
let apiVersion = -1;
function apiEntry() {
  const v = qChanges.get().n;
  if (!apiCache || v !== apiVersion) {
    apiCache = makeEntry(TYPES[".json"], JSON.stringify(listExhibitions()));
    apiVersion = v;
  }
  return apiCache;
}

// Static file cache, re-read only when mtime/size change on disk. The disk
// check itself (a stat, ~0.1-0.3 ms on Windows) is done at most once per
// REVALIDATE_MS per file, so an edited file is served at most 1 s late.
// Only existing files are cached, so the map stays bounded by public/.
const REVALIDATE_MS = 1000;
const fileCache = new Map();
function fileEntry(file, type) {
  const now = Date.now();
  const hit = fileCache.get(file);
  if (hit && now - hit.checked < REVALIDATE_MS) return hit.entry;
  let st;
  try { st = statSync(file); } catch { fileCache.delete(file); return null; }
  if (!st.isFile()) { fileCache.delete(file); return null; }
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) { hit.checked = now; return hit.entry; }
  const entry = makeEntry(type, readFileSync(file));
  fileCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, checked: now, entry });
  return entry;
}

export function handler(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/exhibitions") return sendEntry(req, res, apiEntry(), "no-cache");
  if (url.pathname.startsWith("/assets/")) {
    const file = join(PUBLIC, "assets", url.pathname.slice(8).replace(/\.\./g, ""));
    const entry = fileEntry(file, TYPES[extname(file)] ?? "application/octet-stream");
    if (!entry) return send(res, 404, "text/plain", "not found");
    return sendEntry(req, res, entry, "no-cache");
  }
  const entry = fileEntry(join(PUBLIC, "index.html"), TYPES[".html"]);
  if (!entry) return send(res, 500, "text/plain", "index.html missing");
  return sendEntry(req, res, entry, "no-cache");
}

/** Starts the server; resolves to { url, close }. */
export function start(port = 0) {
  const server = createServer(handler);
  return new Promise((ok) => server.listen(port, "127.0.0.1", () =>
    ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { url } = await start(Number(process.env.PORT ?? 3000));
  console.log(`musée on ${url}`);
}
