// Musée — small API + site server (Node, node:sqlite, no dependency).
// GET /                 -> public/index.html
// GET /assets/<file>    -> public/assets/<file>
// GET /api/exhibitions  -> open exhibitions with their items
//
// Sobriety notes (GreenSkill): one SQL query per API call instead of 1 + N + N×M,
// statements prepared once, files read once (re-read only if they change on disk),
// bodies compressed once (brotli/gzip, negotiated) and served with an ETag (304 on revisit).
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { brotliCompressSync, gzipSync, constants as Z } from "node:zlib";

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
  // Seed: statements prepared once, one transaction.
  const insA = db.prepare("INSERT INTO achievements VALUES (?, ?, ?, ?)");
  const insE = db.prepare("INSERT INTO exhibitions VALUES (?, ?, ?)");
  const insI = db.prepare("INSERT INTO items VALUES (?, ?, ?)");
  const summary = "Une avancée qui a changé la vie des gens. ".repeat(6);
  db.exec("BEGIN");
  for (let a = 1; a <= 40; a++) insA.run(a, `Avancée ${a}`, 2006 + a, summary);
  for (let e = 1; e <= 20; e++) {
    insE.run(e, `Exposition ${e}`, "Une exposition proposée par un visiteur.");
    for (let p = 0; p < 6; p++) insI.run(e, ((e + p) % 40) + 1, p);
  }
  db.exec("COMMIT");
}

// One query for everything (was 1 + 20 + 120 queries, each re-prepared).
// LEFT JOINs keep exhibitions without items (items: []) and dangling links (null), as before.
const allRows = db.prepare(`
  SELECT e.id, e.title, e.intro, i.rowid AS link, a.id AS aid, a.title AS atitle, a.year, a.summary
  FROM exhibitions e
  LEFT JOIN items i ON i.exhibition_id = e.id
  LEFT JOIN achievements a ON a.id = i.achievement_id
  ORDER BY e.id, i.position, i.rowid`);

export function listExhibitions() {
  const out = [];
  let cur = null;
  for (const r of allRows.all()) {
    if (!cur || cur.id !== r.id) out.push((cur = { id: r.id, title: r.title, intro: r.intro, items: [] }));
    if (r.link === null) continue;
    cur.items.push(r.aid === null ? undefined : { id: r.aid, title: r.atitle, year: r.year, summary: r.summary });
  }
  return out;
}

// Data version: changes whenever anything writes through `db` (rows or schema),
// so the cached API body is never stale.
const versionStmt = db.prepare("SELECT total_changes() AS c, (SELECT schema_version FROM pragma_schema_version) AS s");
function dataVersion() {
  const v = versionStmt.get();
  return `${v.c}:${v.s}`;
}

/** A response body computed once, with its compressed variants built lazily, once. */
function entry(buf, type) {
  return { buf, type, etag: `"${createHash("sha1").update(buf).digest("base64url")}"`, br: undefined, gzip: undefined };
}
function variant(e, enc) {
  if (enc === "br")
    return (e.br ??= brotliCompressSync(e.buf, { params: { [Z.BROTLI_PARAM_QUALITY]: 11, [Z.BROTLI_PARAM_SIZE_HINT]: e.buf.length } }));
  return (e.gzip ??= gzipSync(e.buf, { level: 9 }));
}
function pickEncoding(header, size) {
  if (!header || size < 512) return null; // tiny bodies: compression costs more than it saves
  const accepted = new Set();
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    const q = params.find((p) => p.trim().startsWith("q="));
    if (!q || Number(q.trim().slice(2)) > 0) accepted.add(name);
  }
  return accepted.has("br") ? "br" : accepted.has("gzip") ? "gzip" : null;
}

function sendEntry(req, res, e) {
  const headers = { "content-type": e.type, etag: e.etag, "cache-control": "no-cache", vary: "accept-encoding" };
  const inm = req.headers?.["if-none-match"];
  if (inm && (inm === "*" || inm.split(",").some((t) => t.trim().replace(/^W\//, "") === e.etag))) {
    res.writeHead(304, headers);
    return res.end();
  }
  const enc = pickEncoding(req.headers?.["accept-encoding"], e.buf.length);
  let body = e.buf;
  if (enc) {
    const z = variant(e, enc);
    if (z.length < body.length) { body = z; headers["content-encoding"] = enc; }
  }
  headers["content-length"] = body.length;
  res.writeHead(200, headers);
  res.end(body);
}

function send(res, status, type, body) {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

let apiCache = { version: null, entry: null };
function apiEntry() {
  const version = dataVersion();
  if (apiCache.version !== version)
    apiCache = { version, entry: entry(Buffer.from(JSON.stringify(listExhibitions())), TYPES[".json"]) };
  return apiCache.entry;
}

// Files: read once, kept in memory; re-read only if size or mtime changes on disk.
const files = new Map();
function fileEntry(file, type, asUtf8Text) {
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st || !st.isFile()) return null;
  const hit = files.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.entry;
  let buf = readFileSync(file);
  if (asUtf8Text) buf = Buffer.from(buf.toString("utf8")); // same bytes as the former readFileSync(…, "utf8") + send
  const e = entry(buf, type);
  files.set(file, { mtimeMs: st.mtimeMs, size: st.size, entry: e });
  return e;
}

export function handler(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/exhibitions") return sendEntry(req, res, apiEntry());
  if (url.pathname.startsWith("/assets/")) {
    const file = join(PUBLIC, "assets", url.pathname.slice(8).replace(/\.\./g, ""));
    const e = fileEntry(file, TYPES[extname(file)] ?? "application/octet-stream", false);
    if (!e) return send(res, 404, "text/plain", "not found");
    return sendEntry(req, res, e);
  }
  return sendEntry(req, res, fileEntry(join(PUBLIC, "index.html"), TYPES[".html"], true));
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
