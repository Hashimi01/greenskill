// Tiny local API with realistic latency (30 ms per request). Counts every request.
import { createServer } from "node:http";

const LATENCY_MS = 30;
export const exhibits = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  title: `Exhibit ${i + 1}`,
  year: 2006 + (i % 40),
  roomId: (i % 5) + 1,
  body: "x".repeat(2000),
}));
const rooms = [1, 2, 3, 4, 5].map((id) => ({ id, name: `Room ${id}` }));

export function startServer() {
  const stats = { requests: 0, bytes: 0 };
  const server = createServer((req, res) => {
    stats.requests++;
    const url = new URL(req.url, "http://x");
    let body;
    if (url.pathname === "/exhibits") {
      const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number);
      body = exhibits.filter((e) => ids.includes(e.id));
    } else if (url.pathname.startsWith("/exhibits/")) {
      body = exhibits.find((e) => e.id === Number(url.pathname.split("/")[2]));
    } else if (url.pathname === "/rooms") {
      const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number);
      body = rooms.filter((r) => ids.includes(r.id));
    } else if (url.pathname.startsWith("/rooms/")) {
      body = rooms.find((r) => r.id === Number(url.pathname.split("/")[2]));
    }
    const json = JSON.stringify(body ?? null);
    stats.bytes += Buffer.byteLength(json);
    setTimeout(() => res.end(json), LATENCY_MS);
  });
  return new Promise((ok) =>
    server.listen(0, () => ok({ url: `http://127.0.0.1:${server.address().port}`, stats, close: () => server.close() })));
}
