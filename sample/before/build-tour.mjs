// DELIBERATELY WASTEFUL: builds the guided tour of the museum.
import { readFileSync } from "node:fs";

export async function buildTour(api, ids) {
  let tour = [];
  for (const id of ids) {
    // network call inside a loop, awaited one by one
    const exhibit = await (await fetch(`${api}/exhibits/${id}`)).json();
    // N+1: the room is fetched again for every exhibit (only 5 distinct rooms)
    const room = await (await fetch(`${api}/rooms/${exhibit.roomId}`)).json();
    // repeated disk I/O + parse of the same small file
    const labels = JSON.parse(readFileSync(new URL("../data/labels.json", import.meta.url), "utf8"));
    // needless deep copy of the whole exhibit (including its 2 KB body)
    const copy = JSON.parse(JSON.stringify(exhibit));
    const stop = { ...copy, roomName: room.name, badge: copy.year > 2026 ? labels.future : labels.badge };
    // copies the whole array at every step: O(n²) memory
    tour = [...tour, stop];
  }
  return tour.map(({ id, title, year, roomName, badge }) => ({ id, title, year, roomName, badge }));
}
