// Server-side CPU cost: each server runs in its own child process; we send the
// same load (page visits: /, /api/exhibitions, /assets/app.js, /assets/app.css)
// and read the child's own CPU time. Usage: node bench/load.mjs
import { fork } from "node:child_process";
import { request, Agent } from "node:http";
import { fileURLToPath } from "node:url";

if (process.argv[2] === "child") {
  const mod = await import(process.argv[3]);
  const { url } = await mod.start();
  process.on("message", (m) => { if (m === "cpu") { const c = process.cpuUsage(); process.send({ cpu: (c.user + c.system) / 1000, rss: process.memoryUsage().rss }); } });
  process.send({ url });
} else {
  const self = fileURLToPath(import.meta.url);
  const PATHS = ["/", "/api/exhibitions", "/assets/app.js", "/assets/app.css"];
  const N = 4000, CONC = 16;
  async function run(name, modPath, headers) {
    const child = fork(self, ["child", modPath], { execArgv: ["--no-warnings"] });
    const next = () => new Promise((ok) => child.once("message", ok));
    const { url } = await next();
    const agent = new Agent({ keepAlive: true, maxSockets: CONC });
    const one = (p) => new Promise((ok, ko) => request(url + p, { agent, headers }, (res) => { let n = 0; res.on("data", (c) => (n += c.length)); res.on("end", () => ok(n)); }).on("error", ko).end());
    for (const p of PATHS) await one(p); // warm-up
    child.send("cpu"); const c0 = (await next()).cpu;
    let i = 0, bytes = 0; const t0 = performance.now();
    await Promise.all(Array.from({ length: CONC }, async () => { while (i < N) { const n = await one(PATHS[i++ % PATHS.length]); bytes += n; } }));
    const ms = performance.now() - t0;
    child.send("cpu"); const { cpu, rss } = await next();
    child.kill(); agent.destroy();
    return { server: name, headers: JSON.stringify(headers), req_s: Math.round(N / ms * 1000), server_cpu_ms: Math.round(cpu - c0), cpu_us_per_req: Math.round((cpu - c0) * 1000 / N), MB_sent: +(bytes / 1e6).toFixed(2), rss_MB: Math.round(rss / 1e6) };
  }
  const orig = new URL("./server.orig.mjs", import.meta.url).href, opt = new URL("../server.mjs", import.meta.url).href;
  const rows = [];
  for (const h of [{ "accept-encoding": "identity" }, { "accept-encoding": "br, gzip" }]) {
    rows.push(await run("original", orig, h), await run("optimized", opt, h));
  }
  console.table(rows);
}
