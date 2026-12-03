// Proves the API stays identical to the original server, even when the data changes at runtime
// (cache invalidation) and on edge cases (exhibition without items, link to a missing achievement).
//   node check-same-json.mjs
import { strictEqual } from "node:assert";

const before = await import("./server.before.mjs");
const after = await import("./server.mjs");
const a = await before.start(0), b = await after.start(0);
const api = async (s) => (await fetch(s.url + "/api/exhibitions")).text();
let n = 0;
async function same(label, mutation) {
  if (mutation) { before.db.exec(mutation); after.db.exec(mutation); }
  for (let i = 0; i < 2; i++) strictEqual(await api(b), await api(a), label); // twice: miss then cache hit
  strictEqual(JSON.stringify(after.listExhibitions()), JSON.stringify(before.listExhibitions()), label);
  n++;
}
await same("seed");
await same("new exhibition without items", "INSERT INTO exhibitions VALUES (21, 'Vide', 'Sans objets')");
await same("link to a missing achievement", "INSERT INTO items VALUES (21, 999, 0)");
await same("update a title", "UPDATE achievements SET title = 'Changé' WHERE id = 3");
await same("reorder items", "UPDATE items SET position = 10 - position WHERE exhibition_id = 2");
await same("delete everything from items", "DELETE FROM items");
await same("drop + recreate table (schema change only)", "DROP TABLE items; CREATE TABLE items (exhibition_id INTEGER, achievement_id INTEGER, position INTEGER)");
await same("unicode + quotes", `INSERT INTO items VALUES (1, 1, 0); UPDATE achievements SET summary = 'é "ü" \\ 🎨' WHERE id = 1`);
a.close(); b.close();
console.log(`OK: ${n} scenarios, identical /api/exhibitions bodies and listExhibitions() output`);
