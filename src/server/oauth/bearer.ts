import type { MiddlewareHandler } from "hono";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { securityLog } from "../log.js";
import type { McpActor } from "../mcp/tools/common.js";
import { clientIp } from "./client-ip.js";
import { RateLimiter } from "./rate-limit.js";
import { authenticateAccessToken } from "./store.js";

export type BearerDeps = {
  db: Db;
  config: Pick<Config, "publicUrl">;
  now?: () => Date;
};

export type BearerEnv = { Variables: { actor: McpActor; grantId?: string } };

const MAX_TOKEN = 256;
const FAIL_WINDOW = 60_000;
/** Failed checks per client IP and minute; beyond it a failed check answers 429 instead of 401. */
const FAIL_LIMIT = 60;
// Base64url token (opaque, 32 bytes = 43 chars) after a case-insensitive "Bearer ".
const BEARER = /^bearer ([A-Za-z0-9\-._~+/]+=*)$/i;

const json = (status: number, error: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", ...headers } });

/**
 * Authenticates `Authorization: Bearer <token>` against the OAuth store for the canonical resource.
 * Only the header is read (never query, cookie or body; never `Tailscale-*`). The actor comes only
 * from the token's grant. A valid token always passes. Only failed checks are counted per client
 * IP; once an IP is over the limit, a failed check answers 429 instead of 401.
 */
export function bearerAuth(deps: BearerDeps): MiddlewareHandler<BearerEnv> {
  if (!deps.config.publicUrl) throw new Error("CARTOLINE_PUBLIC_URL è obbligatoria per l'accesso con token.");
  const pub = deps.config.publicUrl;
  const resource = `${pub}/mcp`;
  const now = deps.now ?? (() => new Date());
  const challenge = `Bearer resource_metadata="${pub}/.well-known/oauth-protected-resource/mcp", scope="cartoline"`;
  const clock = () => now().getTime();
  const failures = new RateLimiter({ limit: FAIL_LIMIT, windowMs: FAIL_WINDOW, now: clock });
  // One log line per IP and window while it is throttled.
  const logged = new RateLimiter({ limit: 1, windowMs: FAIL_WINDOW, now: clock });

  return async (c, next) => {
    const header = c.req.header("authorization");
    const match = header !== undefined && header.length <= MAX_TOKEN + 7 ? BEARER.exec(header) : null;
    const token = match && match[1]!.length <= MAX_TOKEN ? match[1]! : null;
    const auth = token ? authenticateAccessToken(deps.db, token, resource, now()) : null;
    if (!auth) {
      const ip = clientIp(c.req.raw.headers);
      const hit = failures.hit(ip);
      if (!hit.ok) {
        if (logged.hit(ip).ok) securityLog("rate_limited", { ip, reason: "mcp_auth" });
        return json(429, "Troppe richieste", { "Retry-After": String(hit.retryAfterS) });
      }
      const wwwAuth = header !== undefined ? `${challenge}, error="invalid_token"` : challenge;
      return json(401, "Accesso non autorizzato", { "WWW-Authenticate": wwwAuth });
    }
    c.set("actor", { userId: auth.userId });
    c.set("grantId", auth.grantId);
    await next();
  };
}
