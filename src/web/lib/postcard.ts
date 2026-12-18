/**
 * How a postcard lies on the table, from -1 to 1: always the same for the same trip id, so it
 * never jumps between visits. 32-bit FNV-1a, then an avalanche step (murmur3) to spread similar ids.
 */
export function tiltFor(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** What the postmark of a past trip says: the place (destination up to the comma, else the title) and the last day. */
export function postmarkLabel(trip: { destination: string; title: string; endDate: string }): { place: string; date: string } {
  const name = [...(trip.destination.split(",")[0]!.trim() || trip.title.trim()).toLocaleUpperCase("it")];
  const [y, m, d] = trip.endDate.split("-") as [string, string, string];
  return { place: name.length > 12 ? `${name.slice(0, 11).join("")}…` : name.join(""), date: `${d}·${m}·${y.slice(2)}` };
}
