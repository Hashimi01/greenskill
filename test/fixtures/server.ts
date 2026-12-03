// Fixture: hidden N+1 behind a helper, file read per request, uncompressed responses, static without cache.
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { readFileSync } from "node:fs";

declare const db: { prepare(sql: string): { get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] } };

function getItem(id: number) {
  return db.prepare("SELECT * FROM items WHERE id = ?").get(id);
}
function withDetails(row: { id: number }) {
  return { ...row, item: getItem(row.id) };
}
export function list(rows: { id: number }[]) {
  return rows.map(withDetails);
}

const app = new Hono();
const page = () => readFileSync("index.html", "utf8");
app.use("/assets/*", serveStatic({ root: "./public" }));
app.get("*", (c) => c.html(page()));
