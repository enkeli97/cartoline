import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { securityLog } from "../log.js";
import { listUsers } from "../users.js";
import { createMcpServer } from "./server.js";
import { logError, type McpActor } from "./tools/common.js";

export type McpEnv = { NODE_ENV?: string; VIAGGI_MCP_DEV_USER?: string };
export type McpAppOptions = {
  /** Loaded configuration: the single source of truth in production (env, public host and origin). */
  config?: Pick<Config, "nodeEnv" | "publicUrl" | "publicHost" | "mcpDevUser">;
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

type McpAppEnv = { Variables: { actor: McpActor } };

const MAX_BODY = 1024 * 1024;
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
 * Until OAuth (Plan 4) the only identity is a dev user from VIAGGI_MCP_DEV_USER, honoured
 * outside production, only for loopback hosts (never through Funnel) and only if the user exists.
 */
function resolveActor(db: Db, env: McpEnv, url: URL, headers: Headers): McpActor | null {
  if (env.NODE_ENV === "production" || !env.VIAGGI_MCP_DEV_USER) return null;
  // A loopback Host/URL is not proof of a local caller (absolute-form request targets, missing Host).
  // The real guard is: non-production + no x-forwarded-for + no tailscale-funnel-request.
  // Anything that came through tailscaled (Funnel or serve) carries these headers: never a dev actor.
  if (headers.has("x-forwarded-for") || headers.has("tailscale-funnel-request")) return null;
  if (!LOOPBACK.has(url.hostname.toLowerCase())) return null;
  const user = listUsers(db).find((u) => u.id === env.VIAGGI_MCP_DEV_USER);
  return user ? { userId: user.id } : null;
}

const json = (status: number, error: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", ...headers } });

/** The public-surface app: only POST /mcp (stateless Streamable HTTP); everything else 404/405. */
export function createMcpApp(db: Db, opts: McpAppOptions = {}): Hono<McpAppEnv> {
  const cfg = opts.config;
  const env = (): McpEnv =>
    cfg
      ? { NODE_ENV: cfg.nodeEnv, VIAGGI_MCP_DEV_USER: cfg.mcpDevUser }
      : opts.env ?? {};
  // Loopback hosts (any port) always pass: local health checks use them even in production.
  const hosts = new Set(
    [...LOOPBACK, ...(opts.allowedHosts ?? []), ...(cfg?.publicHost ? [cfg.publicHost] : [])].map((h) => h.toLowerCase()),
  );
  const originList = [...(opts.allowedOrigins ?? []), ...(cfg?.publicUrl ? [cfg.publicUrl] : [])];
  const origins = originList.length > 0 ? new Set(originList.map((o) => o.toLowerCase())) : null;
  // Loopback origins (local tools, dev) are only accepted outside production and without an explicit list.
  const loopbackOrigins = env().NODE_ENV !== "production" && !opts.allowedOrigins;
  const app = new Hono<McpAppEnv>();

  app.use("*", async (c, next) => {
    if (!hostAllowed(new URL(c.req.url), hosts)) {
      securityLog("host_rejected", { reason: "host" });
      return json(403, "Host non consentito");
    }
    const origin = c.req.header("origin");
    if (origin !== undefined && !originAllowed(origin, origins, loopbackOrigins)) {
      securityLog("host_rejected", { reason: "origin" });
      return json(403, "Origine non consentita");
    }
    await next();
  });

  const notAllowed = () => json(405, "Metodo non consentito", { Allow: "POST" });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  app.post(
    "/mcp",
    // Auth first: nothing of the body is read for unauthenticated requests.
    async (c, next) => {
      const actor = resolveActor(db, env(), new URL(c.req.url), c.req.raw.headers);
      if (!actor) return json(401, "Accesso non autorizzato");
      c.set("actor", actor);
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

      const server = createMcpServer(db, c.get("actor"));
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
