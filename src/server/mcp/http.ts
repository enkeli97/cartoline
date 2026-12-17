import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { SecurityLogThrottle, securityLog } from "../log.js";
import { bearerAuth } from "../oauth/bearer.js";
import { RateLimiter } from "../oauth/rate-limit.js";
import { registerOAuthRoutes } from "../oauth/routes.js";
import { listUsers } from "../users.js";
import { createMcpServer } from "./server.js";
import { WriteThrottle } from "./throttle.js";
import { logError, type McpActor } from "./tools/common.js";

export type McpEnv = { NODE_ENV?: string; CARTOLINE_MCP_DEV_USER?: string };
export type McpAppOptions = {
  /** Loaded configuration: the single source of truth in production (env, public host and origin). */
  config?: Pick<Config, "nodeEnv" | "publicUrl" | "publicHost" | "mcpDevUser" | "redirectUris">;
  /** Test clock for token expiry and request limits. */
  now?: () => Date;
  /** Test override for the environment; ignored when `config` is given. */
  env?: McpEnv;
  /**
   * Accepted request hosts (DNS-rebinding guard): `host` (any port) or `host:port`.
   * Loopback hosts and `config.publicHost` are always accepted; these are extra.
   */
  allowedHosts?: string[];
  /** Accepted `Origin` values (exact). Default: any loopback origin. Requests without Origin pass. */
  allowedOrigins?: string[];
};

type McpAppEnv = { Variables: { actor: McpActor; grantId?: string } };

const MAX_BODY = 1024 * 1024;
const GRANT_LIMIT = 120;
const MINUTE = 60_000;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

function hostAllowed(url: URL, allowed: Set<string>): boolean {
  return allowed.has(url.host.toLowerCase()) || allowed.has(url.hostname.toLowerCase());
}

function originAllowed(origin: string, allowed: Set<string> | null, loopbackOk: boolean): boolean {
  const o = origin.toLowerCase();
  if (allowed?.has(o)) return true;
  if (!loopbackOk) return false;
  try {
    return LOOPBACK.has(new URL(o).hostname);
  } catch {
    return false;
  }
}

/**
 * Until OAuth (Plan 4) the only identity is a dev user from CARTOLINE_MCP_DEV_USER, honoured
 * outside production, only for loopback hosts (never through Funnel) and only if the user exists.
 */
function resolveActor(db: Db, env: McpEnv, url: URL, headers: Headers): McpActor | null {
  if (env.NODE_ENV === "production" || !env.CARTOLINE_MCP_DEV_USER) return null;
  // A loopback Host/URL is not proof of a local caller (absolute-form request targets, missing Host).
  // The real guard is: non-production + no x-forwarded-for + no tailscale-funnel-request.
  // Anything that came through tailscaled (Funnel or serve) carries these headers: never a dev actor.
  if (headers.has("x-forwarded-for") || headers.has("tailscale-funnel-request")) return null;
  if (!LOOPBACK.has(url.hostname.toLowerCase())) return null;
  const user = listUsers(db).find((u) => u.id === env.CARTOLINE_MCP_DEV_USER);
  return user ? { userId: user.id } : null;
}

const json = (status: number, error: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", ...headers } });

/**
 * The public-surface app (Funnel): POST /mcp (stateless Streamable HTTP) and, when a public URL is
 * configured, the OAuth authorization server (/oauth/*, /.well-known/*). Everything else 404/405.
 */
export function createMcpApp(db: Db, opts: McpAppOptions = {}): Hono<McpAppEnv> {
  const cfg = opts.config;
  const now = opts.now ?? (() => new Date());
  const env = (): McpEnv =>
    cfg
      ? { NODE_ENV: cfg.nodeEnv, CARTOLINE_MCP_DEV_USER: cfg.mcpDevUser }
      : opts.env ?? {};
  // Loopback hosts (any port) always pass: local health checks use them even in production.
  const hosts = new Set(
    [...LOOPBACK, ...(opts.allowedHosts ?? []), ...(cfg?.publicHost ? [cfg.publicHost] : [])].map((h) => h.toLowerCase()),
  );
  const originList = [...(opts.allowedOrigins ?? []), ...(cfg?.publicUrl ? [cfg.publicUrl] : [])];
  const origins = originList.length > 0 ? new Set(originList.map((o) => o.toLowerCase())) : null;
  // Loopback origins (local tools, dev) are only accepted outside production and without an explicit list.
  const loopbackOrigins = env().NODE_ENV !== "production" && !opts.allowedOrigins;
  const publicHost = cfg?.publicHost ?? null;
  const app = new Hono<McpAppEnv>();
  // Per-request lines (bad Host/Origin, missing proxy header) must not flood journald: one line per reason a minute.
  const rejectLog = new SecurityLogThrottle({ now: () => now().getTime() });

  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (!hostAllowed(url, hosts)) {
      rejectLog.log("host_rejected", { reason: "host" });
      return json(403, "Host non consentito");
    }
    const origin = c.req.header("origin");
    if (origin !== undefined && !originAllowed(origin, origins, loopbackOrigins)) {
      rejectLog.log("host_rejected", { reason: "origin" });
      return json(403, "Origine non consentita");
    }
    // tailscaled always sets X-Forwarded-For; without it, the public name was reached some other way.
    if (publicHost !== null && url.hostname.toLowerCase() === publicHost && !c.req.header("x-forwarded-for"))
      rejectLog.log("proxy_header_missing", { reason: "x-forwarded-for" });
    await next();
  });

  if (cfg?.publicUrl) {
    const oauth = new Hono();
    registerOAuthRoutes(oauth, { db, config: { publicUrl: cfg.publicUrl, redirectUris: cfg.redirectUris }, now });
    app.route("/", oauth);
  }

  const notAllowed = () => json(405, "Metodo non consentito", { Allow: "POST" });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  const bearer = cfg?.publicUrl ? bearerAuth({ db, config: { publicUrl: cfg.publicUrl }, now }) : null;
  const perGrant = new RateLimiter({ limit: GRANT_LIMIT, windowMs: MINUTE, now: () => now().getTime() });
  // One log line per grant and minute while it is throttled.
  const throttleLogged = new RateLimiter({ limit: 1, windowMs: MINUTE, now: () => now().getTime() });
  // Process-wide: MCP servers are per request, the write budget is per grant.
  const writes = new WriteThrottle({ now: () => now().getTime() });

  app.post(
    "/mcp",
    // Auth first: nothing of the body is read for unauthenticated requests.
    async (c, next) => {
      // The dev actor is checked first only outside production: resolveActor returns null in production.
      const actor = resolveActor(db, env(), new URL(c.req.url), c.req.raw.headers);
      if (actor) {
        c.set("actor", actor);
        return next();
      }
      if (!bearer) return json(401, "Accesso non autorizzato");
      return bearer(c, next);
    },
    async (c, next) => {
      const grantId = c.get("grantId");
      if (grantId !== undefined) {
        const rl = perGrant.hit(grantId);
        if (!rl.ok) {
          if (throttleLogged.hit(grantId).ok) securityLog("rate_limited", { userId: c.get("actor").userId, reason: "mcp_grant" });
          return json(429, "Troppe richieste", { "Retry-After": String(rl.retryAfterS) });
        }
      }
      await next();
    },
    bodyLimit({ maxSize: MAX_BODY, onError: () => json(413, "Richiesta troppo grande") }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return json(400, "Corpo della richiesta non valido");
      }
      if (Array.isArray(body)) return json(400, "Richieste multiple non supportate");

      const actor = c.get("actor");
      const grantId = c.get("grantId");
      const server = createMcpServer(db, actor, {
        throttle: writes,
        throttleKey: grantId !== undefined ? `grant:${grantId}` : `dev:${actor.userId}`,
      });
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      try {
        await server.connect(transport);
        return await transport.handleRequest(c.req.raw, { parsedBody: body });
      } finally {
        await server.close();
      }
    },
  );

  app.notFound(() => json(404, "Risorsa non trovata"));
  app.onError((err) => {
    logError(err);
    return json(500, "Errore interno");
  });
  return app;
}
