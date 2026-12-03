// Builds the guided tour of the museum.
// 2 batched HTTP requests in total (exhibits, then their distinct rooms) instead of 2 per exhibit,
// labels read from disk once per process, no deep copies, no array re-copying.
import { readFile } from "node:fs/promises";

let labelsPromise;
const loadLabels = () =>
  (labelsPromise ??= readFile(new URL("../data/labels.json", import.meta.url), "utf8").then(JSON.parse));

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.json();
}

export async function buildTour(api, ids) {
  if (ids.length === 0) return [];
  const uniqueIds = [...new Set(ids)];

  // Labels (disk) and exhibits (network) in parallel.
  const [labels, exhibits] = await Promise.all([
    loadLabels(),
    getJson(`${api}/exhibits?ids=${uniqueIds.join(",")}`),
  ]);
  const exhibitById = new Map(exhibits.map((e) => [e.id, e]));

  const roomIds = [...new Set(exhibits.map((e) => e.roomId))];
  const rooms = await getJson(`${api}/rooms?ids=${roomIds.join(",")}`);
  const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));

  // Same order (and duplicates) as the input ids, same shape as before.
  return ids.map((id) => {
    const exhibit = exhibitById.get(id);
    if (!exhibit) throw new Error(`exhibit ${id} not found`);
    const { title, year, roomId } = exhibit;
    if (!roomNameById.has(roomId)) throw new Error(`room ${roomId} not found`);
    return {
      id: exhibit.id,
      title,
      year,
      roomName: roomNameById.get(roomId),
      badge: year > 2026 ? labels.future : labels.badge,
    };
  });
}
