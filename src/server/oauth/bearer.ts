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
  /** Failed authentications per client IP before 429 (default 60 per minute). */
  failLimit?: number;
};

export type BearerEnv = { Variables: { actor: McpActor; grantId?: string } };

const MAX_TOKEN = 256;
const FAIL_WINDOW = 60_000;
const DEFAULT_FAIL_LIMIT = 60;
// Base64url token (opaque, 32 bytes = 43 chars) after a case-insensitive "Bearer ".
const BEARER = /^bearer ([A-Za-z0-9\-._~+/]+=*)$/i;

const json = (status: number, error: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", ...headers } });

/**
 * Authenticates `Authorization: Bearer <token>` against the OAuth store for the canonical resource.
 * Only the header is read (never query, cookie or body; never `Tailscale-*`). The actor comes only
 * from the token's grant. Failures are counted per client IP; over the limit the answer is 429
 * before any token lookup.
 */
export function bearerAuth(deps: BearerDeps): MiddlewareHandler<BearerEnv> {
  if (!deps.config.publicUrl) throw new Error("VIAGGI_PUBLIC_URL è obbligatoria per l'accesso con token.");
  const pub = deps.config.publicUrl;
  const resource = `${pub}/mcp`;
  const now = deps.now ?? (() => new Date());
  const challenge = `Bearer resource_metadata="${pub}/.well-known/oauth-protected-resource/mcp", scope="viaggi"`;
  const failures = new RateLimiter({ limit: deps.failLimit ?? DEFAULT_FAIL_LIMIT, windowMs: FAIL_WINDOW, now: () => now().getTime() });

  return async (c, next) => {
    const ip = clientIp(c.req.raw.headers);
    const blocked = failures.peek(ip);
    if (!blocked.ok) return json(429, "Troppe richieste", { "Retry-After": String(blocked.retryAfterS) });

    const header = c.req.header("authorization");
    const match = header !== undefined && header.length <= MAX_TOKEN + 7 ? BEARER.exec(header) : null;
    const token = match && match[1]!.length <= MAX_TOKEN ? match[1]! : null;
    const auth = token ? authenticateAccessToken(deps.db, token, resource, now()) : null;
    if (!auth) {
      const hit = failures.hit(ip);
      if (!hit.ok) securityLog("rate_limited", { ip, reason: "mcp_auth" });
      const wwwAuth = header !== undefined ? `${challenge}, error="invalid_token"` : challenge;
      return json(401, "Accesso non autorizzato", { "WWW-Authenticate": wwwAuth });
    }
    c.set("actor", { userId: auth.userId });
    c.set("grantId", auth.grantId);
    await next();
  };
}
