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

/**
 * Sends check requests one at a time per stop, in click order, so the server
 * never sees a newer toggle before an older one. A failure matters only if no
 * newer request for the stop exists: then `onLatestFailed` runs (reload the
 * document); an older failure is superseded by the request queued after it.
 */
export function createCheckQueue() {
  const tails = new Map<string, Promise<void>>();
  const latest = new Map<string, number>();
  let counter = 0;
  return {
    enqueue(stopId: string, send: () => Promise<void>, onLatestFailed: (error: unknown) => void | Promise<void>): Promise<void> {
      const id = ++counter;
      latest.set(stopId, id);
      const run = (tails.get(stopId) ?? Promise.resolve()).then(async () => {
        try {
          await send();
        } catch (e) {
          if (latest.get(stopId) === id) {
            // The callback must never reject: that would poison this stop's tail.
            try {
              await onLatestFailed(e);
            } catch (cbErr) {
              console.error("check recovery failed", cbErr);
            }
          }
        }
      });
      tails.set(stopId, run);
      return run;
    },
  };
}
