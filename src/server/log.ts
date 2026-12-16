export type SecurityEvent =
  | "login_failed"
  | "login_locked"
  | "refresh_reuse"
  | "refresh_retry"
  | "dcr_rejected"
  | "rate_limited"
  | "host_rejected"
  | "proxy_header_missing";

export type SecurityFields = { userId?: string; clientId?: string; ip?: string; reason?: string };

const ALLOWED = ["userId", "clientId", "ip", "reason"] as const;
const MAX_VALUE = 100;

/** One JSON line on stderr via console.warn; only allow-listed fields, values truncated. Never pass secrets. */
export function securityLog(event: SecurityEvent, fields: SecurityFields = {}): void {
  const line: Record<string, string> = { event };
  for (const key of ALLOWED) {
    const v = fields[key];
    if (typeof v === "string") line[key] = v.slice(0, MAX_VALUE);
  }
  console.warn(JSON.stringify(line));
}
