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

/** Numbers toggle requests per stop so a stale failure never rolls back a newer toggle. */
export function createCheckSequencer() {
  const last = new Map<string, number>();
  return {
    /** Registers a new request for the stop and returns its number. */
    next(stopId: string): number {
      const n = (last.get(stopId) ?? 0) + 1;
      last.set(stopId, n);
      return n;
    },
    /** True while no newer request exists for the stop. */
    isLatest(stopId: string, seq: number): boolean {
      return last.get(stopId) === seq;
    },
  };
}
