import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Db } from "../db/index.js";
import { listUsers } from "../users.js";
import { createMcpServer } from "./server.js";
import type { McpActor } from "./tools/common.js";

export type McpEnv = { NODE_ENV?: string; VIAGGI_MCP_DEV_USER?: string };
export type McpAppOptions = {
  env?: McpEnv;
  /** `host[:port]` values accepted in the request URL (DNS-rebinding guard). Unset: no check. */
  allowedHosts?: string[];
};

type McpAppEnv = { Variables: { actor: McpActor } };

const MAX_BODY = 1024 * 1024;

/**
 * Until OAuth (Plan 4) the only identity is a dev user from VIAGGI_MCP_DEV_USER,
 * honoured outside production and only if that user exists.
 */
function resolveActor(db: Db, env: McpEnv): McpActor | null {
  if (env.NODE_ENV === "production" || !env.VIAGGI_MCP_DEV_USER) return null;
  const user = listUsers(db).find((u) => u.id === env.VIAGGI_MCP_DEV_USER);
  return user ? { userId: user.id } : null;
}

/** The public-surface app: only POST /mcp (stateless Streamable HTTP); everything else 404/405. */
export function createMcpApp(db: Db, opts: McpAppOptions = {}): Hono<McpAppEnv> {
  const env = (): McpEnv =>
    opts.env ?? { NODE_ENV: process.env.NODE_ENV, VIAGGI_MCP_DEV_USER: process.env.VIAGGI_MCP_DEV_USER };
  const app = new Hono<McpAppEnv>();

  if (opts.allowedHosts) {
    const allowed = new Set(opts.allowedHosts.map((h) => h.toLowerCase()));
    app.use("*", async (c, next) => {
      if (!allowed.has(new URL(c.req.url).host.toLowerCase())) return c.json({ error: "Host non consentito" }, 403);
      await next();
    });
  }

  const notAllowed = () =>
    new Response(JSON.stringify({ error: "Metodo non consentito" }), {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "POST" },
    });
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  app.post(
    "/mcp",
    bodyLimit({ maxSize: MAX_BODY, onError: (c) => c.json({ error: "Richiesta troppo grande" }, 413) }),
    async (c, next) => {
      const actor = resolveActor(db, env());
      if (!actor) return c.json({ error: "Accesso non autorizzato" }, 401);
      c.set("actor", actor);
      await next();
    },
    async (c) => {
      const server = createMcpServer(db, c.get("actor"));
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      try {
        await server.connect(transport);
        return await transport.handleRequest(c.req.raw);
      } finally {
        await server.close();
      }
    },
  );

  app.notFound((c) => c.json({ error: "Risorsa non trovata" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "Errore interno" }, 500);
  });
  return app;
}
