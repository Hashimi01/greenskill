// FIXED by GreenSkill: same output, a fraction of the resources.
import { readFileSync } from "node:fs";

// read + parse once, at module load (fix: sync-io-in-loop, repeated-parse-in-loop)
const labels = JSON.parse(readFileSync(new URL("../data/labels.json", import.meta.url), "utf8"));

export async function buildTour(api, ids) {
  // one batched request instead of one per exhibit (fix: network-in-loop)
  const exhibits = await (await fetch(`${api}/exhibits?ids=${ids.join(",")}`)).json();
  // fetch each distinct room once (fix: n-plus-1-query)
  const roomIds = [...new Set(exhibits.map((e) => e.roomId))];
  const rooms = await (await fetch(`${api}/rooms?ids=${roomIds.join(",")}`)).json();
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const byId = new Map(exhibits.map((e) => [e.id, e]));
  // keep only the fields we need, no deep copy, no array re-copy (fix: deep-clone-json, copy-in-loop)
  const tour = [];
  for (const id of ids) {
    const { title, year, roomId } = byId.get(id);
    tour.push({ id, title, year, roomName: roomName.get(roomId), badge: year > 2026 ? labels.future : labels.badge });
  }
  return tour;
}
