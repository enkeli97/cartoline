import type { Check } from "../../shared/trip.js";

/** Optimistic local update for one stop. */
export function applyCheck(checks: Check[], stopId: string, done: boolean, entry: Check): Check[] {
  const rest = checks.filter((c) => c.stopId !== stopId);
  return done ? [...rest, entry] : rest;
}
