import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Db } from "../db/index.js";
import { listUsers } from "../users.js";
import { createMcpServer } from "./server.js";
import { logError, type McpActor } from "./tools/common.js";

export type McpEnv = { NODE_ENV?: string; VIAGGI_MCP_DEV_USER?: string };
export type McpAppOptions = {
  env?: McpEnv;
  /**
   * Accepted request hosts (DNS-rebinding guard): `host` (any port) or `host:port`.
   * Default: loopback hosts only. Plan 4 adds the tailnet host name.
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

function originAllowed(origin: string, allowed: Set<string> | null): boolean {
  if (allowed) return allowed.has(origin.toLowerCase());
  try {
    return LOOPBACK.has(new URL(origin).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Until OAuth (Plan 4) the only identity is a dev user from VIAGGI_MCP_DEV_USER, honoured
 * outside production, only for loopback hosts (never through Funnel) and only if the user exists.
 */
function resolveActor(db: Db, env: McpEnv, url: URL): McpActor | null {
  if (env.NODE_ENV === "production" || !env.VIAGGI_MCP_DEV_USER) return null;
  if (!LOOPBACK.has(url.hostname.toLowerCase())) return null;
  const user = listUsers(db).find((u) => u.id === env.VIAGGI_MCP_DEV_USER);
  return user ? { userId: user.id } : null;
}

const json = (status: number, error: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json", ...headers } });

/** The public-surface app: only POST /mcp (stateless Streamable HTTP); everything else 404/405. */
export function createMcpApp(db: Db, opts: McpAppOptions = {}): Hono<McpAppEnv> {
  const env = (): McpEnv =>
    opts.env ?? { NODE_ENV: process.env.NODE_ENV, VIAGGI_MCP_DEV_USER: process.env.VIAGGI_MCP_DEV_USER };
  const hosts = new Set((opts.allowedHosts ?? [...LOOPBACK]).map((h) => h.toLowerCase()));
  const origins = opts.allowedOrigins ? new Set(opts.allowedOrigins.map((o) => o.toLowerCase())) : null;
  const app = new Hono<McpAppEnv>();

  app.use("*", async (c, next) => {
    if (!hostAllowed(new URL(c.req.url), hosts)) return json(403, "Host non consentito");
    const origin = c.req.header("origin");
    if (origin !== undefined && !originAllowed(origin, origins)) return json(403, "Origine non consentita");
    await next();
  });

  const notAllowed = () => json(405, "Metodo non consentito", { Allow: "POST" });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  app.post(
    "/mcp",
    // Auth first: nothing of the body is read for unauthenticated requests.
    async (c, next) => {
      const actor = resolveActor(db, env(), new URL(c.req.url));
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
