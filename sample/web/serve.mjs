// Serves sample/web/<variant>/ plus a tiny museum API (30 ms latency per request).
// Usage: node sample/web/serve.mjs before|after [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const variant = process.argv[2] ?? "before";
const port = Number(process.argv[3] ?? 4100);
const root = join(fileURLToPath(new URL(".", import.meta.url)), variant);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".avif": "image/avif", ".webp": "image/webp", ".json": "application/json" };
const exhibits = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: `Exhibit ${i + 1}`, year: 2006 + i * 5, text: "A human achievement worth remembering. ".repeat(6) }));

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (body, type = "application/json") => setTimeout(() => { res.writeHead(200, { "content-type": type }); res.end(body); }, 30);
  if (url.pathname === "/api/exhibits") {
    const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number);
    return send(JSON.stringify(exhibits.filter((e) => ids.includes(e.id))));
  }
  if (url.pathname.startsWith("/api/exhibits/")) return send(JSON.stringify(exhibits.find((e) => e.id === Number(url.pathname.split("/")[3]))));
  if (url.pathname === "/api/visitors") return send(JSON.stringify({ now: Math.floor(Math.random() * 100) }));
  const file = normalize(join(root, url.pathname === "/" ? "index.html" : url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try { const body = await readFile(file); res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(port, () => console.log(`${variant} on http://localhost:${port}`));
