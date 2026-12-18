import type { MiddlewareHandler } from "hono";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

/**
 * CSRF guard for /api writes. Behind `tailscale serve` every request from the
 * phone carries the identity header, so any web page could otherwise send a
 * "simple" cross-site POST. Writes are refused (403) when the browser says the
 * request is cross-site (Sec-Fetch-Site) or when Origin names another host.
 * Behind tailscaled the host is X-Forwarded-Host alone: it always sets that header, and for a unix
 * socket target it sends Host "localhost", which must not make http://localhost an allowed origin.
 * Requests with neither header (curl, scripts) are allowed; they are not
 * browser-driven. Bodiless routes (restore, delete) are covered too, which
 * Hono's csrf() would skip. Content-Type is enforced separately on JSON bodies.
 */
export function sameOriginWrites(): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    const forbidden = () => c.json({ error: "Richiesta non consentita" }, 403);

    const site = c.req.header("sec-fetch-site");
    if (site !== undefined && !ALLOWED_FETCH_SITES.has(site.toLowerCase())) return forbidden();

    const origin = c.req.header("origin");
    if (origin !== undefined) {
      let originHost: string;
      try {
        originHost = new URL(origin).host; // "null" and garbage throw
      } catch {
        return forbidden();
      }
      const forwarded = c.req.header("x-forwarded-host");
      const hosts = (forwarded ? [forwarded] : [c.req.header("host"), new URL(c.req.url).host])
        .filter((h): h is string => !!h)
        .map((h) => h.toLowerCase());
      if (!hosts.includes(originHost.toLowerCase())) return forbidden();
    }
    return next();
  };
}
