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
  if (Number.isSafeInteger(fields.suppressed) && fields.suppressed! > 0) line.suppressed = fields.suppressed!;
  console.warn(JSON.stringify(line));
}

/** Logs only the error itself (name, message, stack): never request bodies or headers. */
export function logError(err: unknown): void {
  console.error(err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : "Errore non previsto");
}

/**
 * At most one `securityLog` line per event, reason and window; the lines dropped in between are
 * counted and reported as `suppressed` on the next line written. Keeps a flood out of journald.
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
    const key = `${event}\u0000${fields.reason ?? ""}`;
    const now = this.clock();
    const s = this.state.get(key);
    if (s && now - s.last < this.windowMs) {
      s.suppressed++;
      return;
    }
    securityLog(event, { ...fields, suppressed: s?.suppressed ?? 0 });
    this.state.set(key, { last: now, suppressed: 0 });
  }
}
