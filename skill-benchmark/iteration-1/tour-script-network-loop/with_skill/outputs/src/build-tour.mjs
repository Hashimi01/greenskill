// Builds the guided tour of the museum.
// 2 requests in total (one batched call for the exhibits, one for their distinct rooms),
// labels read once per call, no deep copy, no array copy per step.
import { readFileSync } from "node:fs";

export async function buildTour(api, ids) {
  if (ids.length === 0) return [];

  // One request for all exhibits. The batch endpoint returns them in its own order
  // (and once per id), so index them by id and walk `ids` to keep order and duplicates.
  const exhibits = await (await fetch(`${api}/exhibits?ids=${ids.join(",")}`)).json();
  const exhibitById = new Map(exhibits.map((e) => [e.id, e]));
  const ordered = ids.map((id) => exhibitById.get(Number(id)) ?? null);

  // One request for the distinct rooms only (5 rooms for 40 exhibits).
  const roomIds = [...new Set(ordered.map((e) => e.roomId))];
  const rooms = await (await fetch(`${api}/rooms?ids=${roomIds.join(",")}`)).json();
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  // Read and parse the labels once, not once per exhibit.
  const labels = JSON.parse(readFileSync(new URL("../data/labels.json", import.meta.url), "utf8"));

  // Keep only the fields the tour returns; the 2 KB body is never copied.
  return ordered.map(({ id, title, year, roomId }) => ({
    id,
    title,
    year,
    roomName: (roomById.get(roomId) ?? null).name,
    badge: year > 2026 ? labels.future : labels.badge,
  }));
}
