import type { Check } from "../../shared/trip.js";

/** Optimistic local update for one stop. */
export function applyCheck(checks: Check[], stopId: string, done: boolean, entry: Check): Check[] {
  const rest = checks.filter((c) => c.stopId !== stopId);
  return done ? [...rest, entry] : rest;
}

/** Undo a failed request, but only if no newer toggle changed the stop since. */
export function revertCheck(checks: Check[], stopId: string, applied: boolean, had: Check | undefined): Check[] {
  const present = checks.some((c) => c.stopId === stopId);
  if (present !== applied) return checks;
  const rest = checks.filter((c) => c.stopId !== stopId);
  return had ? [...rest, had] : rest;
}
