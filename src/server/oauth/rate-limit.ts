const MAX_KEYS = 10_000;

type Entry = { count: number; resetAt: number; prevResetAt?: number };

/**
 * Fixed-window counter in memory. When the count reaches the limit the window restarts, so a key
 * that hits the limit stays blocked for a full `windowMs` from that moment.
 */
export class RateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly clock: () => number;
  private readonly entries = new Map<string, Entry>();

  constructor(opts: { limit: number; windowMs: number; now?: () => number }) {
    this.limit = opts.limit;
    this.windowMs = opts.windowMs;
    this.clock = opts.now ?? Date.now;
  }

  get size(): number {
    return this.entries.size;
  }

  private live(key: string, now: number): Entry | undefined {
    const e = this.entries.get(key);
    if (e && e.resetAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }

  private status(e: Entry | undefined, now: number, allowed: number): { ok: boolean; retryAfterS: number } {
    if (!e || e.count <= allowed) return { ok: true, retryAfterS: 0 };
    return { ok: false, retryAfterS: Math.max(1, Math.ceil((e.resetAt - now) / 1000)) };
  }

  /** Counts one event. `ok` is false once more than `limit` events were counted. */
  hit(key: string): { ok: boolean; retryAfterS: number } {
    const now = this.clock();
    let e = this.live(key, now);
    if (!e) {
      if (this.entries.size >= MAX_KEYS) this.sweep(now);
      e = { count: 0, resetAt: now + this.windowMs };
      this.entries.set(key, e);
    }
    const wasBlocked = e.count >= this.limit;
    e.count++;
    if (!wasBlocked && e.count >= this.limit) {
      e.prevResetAt = e.resetAt;
      e.resetAt = now + this.windowMs;
    }
    return this.status(e, now, this.limit);
  }

  /** Whether the key is still under the limit (fewer than `limit` events counted), without counting. */
  peek(key: string): { ok: boolean; retryAfterS: number } {
    const now = this.clock();
    return this.status(this.live(key, now), now, this.limit - 1);
  }

  /** Takes back one `hit` (e.g. for a success or a refused attempt), restoring the window if that hit restarted it. */
  undo(key: string): void {
    const e = this.live(key, this.clock());
    if (!e) return;
    if (e.count === this.limit && e.prevResetAt !== undefined) {
      e.resetAt = e.prevResetAt;
      e.prevResetAt = undefined;
    }
    e.count--;
    if (e.count <= 0) this.entries.delete(key);
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  private sweep(now: number): void {
    for (const [k, e] of this.entries) if (e.resetAt <= now) this.entries.delete(k);
    while (this.entries.size >= MAX_KEYS) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
