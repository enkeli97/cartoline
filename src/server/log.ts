export type SecurityEvent =
  | "login_failed"
  | "login_locked"
  | "refresh_reuse"
  | "refresh_retry"
  | "dcr_rejected"
  | "rate_limited"
  | "host_rejected"
  | "proxy_header_missing";

/** `suppressed`: how many lines of the same event and reason were dropped since the last one (a count, never data). */
export type SecurityFields = { userId?: string; clientId?: string; ip?: string; reason?: string; suppressed?: number };

const ALLOWED = ["userId", "clientId", "ip", "reason"] as const;
const MAX_VALUE = 100;

/** One JSON line on stderr via console.warn; only allow-listed fields, values truncated. Never pass secrets. */
export function securityLog(event: SecurityEvent, fields: SecurityFields = {}): void {
  const line: Record<string, string | number> = { event };
  for (const key of ALLOWED) {
    const v = fields[key];
    if (typeof v === "string") line[key] = v.slice(0, MAX_VALUE);
  }
  const n = fields.suppressed;
  if (typeof n === "number" && Number.isSafeInteger(n) && n > 0) line.suppressed = n;
  console.warn(JSON.stringify(line));
}

/** Logs only the error itself (name, message, stack): never request bodies or headers. */
export function logError(err: unknown): void {
  console.error(err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : "Errore non previsto");
}

const MAX_KEYS = 10_000;

/**
 * At most one `securityLog` line per event, reason and ip (when given) and window; the lines
 * dropped in between are counted and reported as `suppressed` on the next line written for the
 * same key. Keeps a flood out of journald. Memory is bounded (oldest keys dropped first).
 */
export class SecurityLogThrottle {
  private readonly windowMs: number;
  private readonly clock: () => number;
  private readonly state = new Map<string, { last: number; suppressed: number }>();

  constructor(opts: { windowMs?: number; now?: () => number } = {}) {
    this.windowMs = opts.windowMs ?? 60_000;
    this.clock = opts.now ?? Date.now;
  }

  log(event: SecurityEvent, fields: SecurityFields = {}): void {
    const key = `${event}\u0000${fields.reason ?? ""}\u0000${fields.ip ?? ""}`;
    const now = this.clock();
    const s = this.state.get(key);
    if (s && now - s.last < this.windowMs) {
      s.suppressed++;
      return;
    }
    securityLog(event, { ...fields, suppressed: s?.suppressed ?? 0 });
    this.state.delete(key);
    if (this.state.size >= MAX_KEYS) this.sweep(now);
    this.state.set(key, { last: now, suppressed: 0 });
  }

  private sweep(now: number): void {
    for (const [k, v] of this.state) if (now - v.last >= this.windowMs && v.suppressed === 0) this.state.delete(k);
    while (this.state.size >= MAX_KEYS) {
      const oldest = this.state.keys().next().value;
      if (oldest === undefined) break;
      this.state.delete(oldest);
    }
  }
}
