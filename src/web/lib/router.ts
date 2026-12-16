export type Route = { name: "trips" } | { name: "trip"; tripId: string; section: string };

const FIXED = ["food", "art", "history", "tips", "info", "diary", "history-log", "today"];

function validSection(s: string): boolean {
  return FIXED.includes(s) || (s.startsWith("day:") && s.length > 4);
}

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/");
  if (parts[0] !== "trip" || parts.length < 2 || parts.length > 3 || !parts[1]) return { name: "trips" };
  let tripId: string;
  let section: string;
  try {
    tripId = decodeURIComponent(parts[1]);
    section = parts[2] === undefined ? "info" : decodeURIComponent(parts[2]);
  } catch {
    return { name: "trips" };
  }
  if (!validSection(section)) return { name: "trips" };
  return { name: "trip", tripId, section };
}

export function toHash(route: Route): string {
  if (route.name === "trips") return "#/";
  return `#/trip/${encodeURIComponent(route.tripId)}/${encodeURIComponent(route.section)}`;
}
