import type { Db } from "../db/index.js";
import { RateLimiter } from "../oauth/rate-limit.js";

const MINUTE = 60_000;
const HOUR = 3_600_000;

export type TakeResult = { ok: true } | { ok: false; retryAfterS: number };

/**
 * MCP write throttling, per key (the OAuth grant id; `dev:<userId>` for the dev actor): at most
 * `perMinute` writes a minute and `perHour` an hour. A refused write is not counted. One instance per process.
 */
export class WriteThrottle {
  private readonly minute: RateLimiter;
  private readonly hour: RateLimiter;
  /** One security log line per key and minute while it is throttled. */
  private readonly logged: RateLimiter;

  constructor(opts: { perMinute?: number; perHour?: number; now?: () => number } = {}) {
    const now = opts.now ?? Date.now;
    this.minute = new RateLimiter({ limit: opts.perMinute ?? 20, windowMs: MINUTE, now });
    this.hour = new RateLimiter({ limit: opts.perHour ?? 200, windowMs: HOUR, now });
    this.logged = new RateLimiter({ limit: 1, windowMs: MINUTE, now });
  }

  take(key: string): TakeResult {
    // peek: ok while the next write stays within the limit.
    const m = this.minute.peek(key);
    const h = this.hour.peek(key);
    if (!m.ok || !h.ok) return { ok: false, retryAfterS: Math.max(m.retryAfterS, h.retryAfterS) };
    this.minute.hit(key);
    this.hour.hit(key);
    return { ok: true };
  }

  /** True for the first refusal of a key in a minute: log that one, not every refused write. */
  firstRefusal(key: string): boolean {
    return this.logged.hit(key).ok;
  }
}

/** Per-trip revision budget for MCP writes (the web app is not limited). */
export const REVISION_BUDGET = { maxRevisions: 2000, maxBytes: 200 * 1024 * 1024 };

/**
 * Revisions and snapshot bytes of one trip; `ok` is false once either limit is reached. The count
 * (cheap, on the `revisions(trip_id, id)` index) comes first; the size is measured only under the
 * count limit (`bytes` is null otherwise). `octet_length` counts UTF-8 bytes and needs
 * SQLite >= 3.43 (better-sqlite3 bundles 3.54; a test pins it).
 */
export function revisionBudget(
  db: Db,
  tripId: string,
  limits: { maxRevisions: number; maxBytes: number } = REVISION_BUDGET,
): { count: number; bytes: number | null; ok: boolean } {
  const { count } = db.$client.prepare("SELECT count(*) AS count FROM revisions WHERE trip_id = ?").get(tripId) as { count: number };
  if (count >= limits.maxRevisions) return { count, bytes: null, ok: false };
  const { bytes } = db.$client
    .prepare("SELECT coalesce(sum(octet_length(snapshot_json)), 0) AS bytes FROM revisions WHERE trip_id = ?")
    .get(tripId) as { bytes: number };
  return { count, bytes, ok: bytes < limits.maxBytes };
}
