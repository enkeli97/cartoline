import { isIP } from "node:net";

/** Expands an IPv6 address (no zone) to 8 numeric groups. */
function groups(addr: string): number[] | null {
  let a = addr;
  const v4 = a.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [b0, b1, b2, b3] = v4.slice(1).map(Number) as [number, number, number, number];
    a = a.slice(0, a.length - v4[0].length) + `${((b0 << 8) | b1).toString(16)}:${((b2 << 8) | b3).toString(16)}`;
  }
  const [head, tail, extra] = a.split("::");
  if (extra !== undefined) return null;
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail !== "" ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  if (fill < 0 || (tail === undefined && h.length !== 8)) return null;
  const all = [...h, ...Array<string>(fill).fill("0"), ...t].map((g) => parseInt(g, 16));
  return all.length === 8 && all.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? all : null;
}

function normalise(addr: string): string {
  if (isIP(addr) === 4) return addr;
  const g = groups(addr.split("%")[0]!);
  if (!g) return "local";
  // IPv4-mapped (::ffff:a.b.c.d): same bucket as the plain IPv4 address
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff)
    return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  // Any host in a /64 belongs to one subscriber: key by the prefix
  const prefix = g.slice(0, 4).map((n) => n.toString(16)).join(":");
  const trimmed = prefix.replace(/(:0)+$/, "");
  return `${trimmed === "0" ? "" : trimmed}::/64`;
}

/**
 * Client address as set by tailscaled: the rightmost `X-Forwarded-For` entry, if it is an IP.
 * IPv4-mapped IPv6 becomes IPv4, other IPv6 is keyed by its /64. The listener is loopback-only,
 * so anything else is a local process: "local".
 */
export function clientIp(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  if (!xff) return "local";
  const last = xff.split(",").pop()?.trim() ?? "";
  return isIP(last) ? normalise(last) : "local";
}
