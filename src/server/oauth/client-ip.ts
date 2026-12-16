import { isIP } from "node:net";

/**
 * Client address as set by tailscaled: the rightmost `X-Forwarded-For` entry, if it is an IP.
 * The listener is loopback-only, so anything else is a local process: "local".
 */
export function clientIp(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  if (!xff) return "local";
  const last = xff.split(",").pop()?.trim() ?? "";
  return isIP(last) ? last : "local";
}
