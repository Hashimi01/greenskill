// Musée — small API + site server (Node, node:sqlite, no dependency).
// GET /                 -> public/index.html
// GET /assets/<file>    -> public/assets/<file>
// GET /api/exhibitions  -> open exhibitions with their items
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC = join(here, "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

export const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE exhibitions (id INTEGER PRIMARY KEY, title TEXT, intro TEXT);
  CREATE TABLE achievements (id INTEGER PRIMARY KEY, title TEXT, year INTEGER, summary TEXT);
  CREATE TABLE items (exhibition_id INTEGER, achievement_id INTEGER, position INTEGER);
`);
for (let a = 1; a <= 40; a++)
  db.prepare("INSERT INTO achievements VALUES (?, ?, ?, ?)").run(a, `Avancée ${a}`, 2006 + a, "Une avancée qui a changé la vie des gens. ".repeat(6));
for (let e = 1; e <= 20; e++) {
  db.prepare("INSERT INTO exhibitions VALUES (?, ?, ?)").run(e, `Exposition ${e}`, "Une exposition proposée par un visiteur.");
  for (let p = 0; p < 6; p++) db.prepare("INSERT INTO items VALUES (?, ?, ?)").run(e, ((e + p) % 40) + 1, p);
}

function getAchievement(id) {
  return db.prepare("SELECT id, title, year, summary FROM achievements WHERE id = ?").get(id);
}

function itemsOf(exhibitionId) {
  const links = db.prepare("SELECT achievement_id FROM items WHERE exhibition_id = ? ORDER BY position").all(exhibitionId);
  return links.map((l) => getAchievement(l.achievement_id));
}

function withItems(row) {
  return { id: row.id, title: row.title, intro: row.intro, items: itemsOf(row.id) };
}

export function listExhibitions() {
  const rows = db.prepare("SELECT id, title, intro FROM exhibitions ORDER BY id").all();
  return rows.map(withItems);
}

function send(res, status, type, body) {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

export function handler(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/exhibitions") return send(res, 200, TYPES[".json"], JSON.stringify(listExhibitions()));
  if (url.pathname.startsWith("/assets/")) {
    const file = join(PUBLIC, "assets", url.pathname.slice(8).replace(/\.\./g, ""));
    if (!existsSync(file)) return send(res, 404, "text/plain", "not found");
    return send(res, 200, TYPES[extname(file)] ?? "application/octet-stream", readFileSync(file));
  }
  const indexHtml = readFileSync(join(PUBLIC, "index.html"), "utf8");
  return send(res, 200, TYPES[".html"], indexHtml);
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
