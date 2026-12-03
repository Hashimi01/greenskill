import { db } from "./db";

export function heights() {
  const h = new Array(10).fill(0);
  for (const r of db.prepare("SELECT x, COUNT(*) AS n FROM t GROUP BY x").all()) {
    h[r.x] = r.n;
  }
  for (const id of [1, 2, 3]) {
    db.prepare("SELECT * FROM t WHERE id = ?").get(id);
  }
  return h;
}
