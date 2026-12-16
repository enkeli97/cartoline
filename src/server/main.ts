import { serve } from "@hono/node-server";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openDb } from "./db/index.js";
import { createWebApp } from "./http/app.js";
import { createMcpApp } from "./mcp/http.js";

const staticDir = fileURLToPath(new URL("../../dist/web", import.meta.url));

function start(): void {
  const dbPath = process.env.VIAGGI_DB;
  if (!dbPath) {
    console.error("Errore: indica il database con la variabile VIAGGI_DB.");
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? 3000);
  const mcpPort = Number(process.env.MCP_PORT ?? 3001);
  const db = openDb(dbPath);

  const app = createWebApp(db, { staticDir });
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
  console.log(`Viaggi in ascolto su http://127.0.0.1:${port}`);

  // Public surface (Funnel in Plan 4): only /mcp. Plan 4 adds the tailnet host name to allowedHosts.
  const mcp = createMcpApp(db, { allowedHosts: [`127.0.0.1:${mcpPort}`, `localhost:${mcpPort}`] });
  serve({ fetch: mcp.fetch, hostname: "127.0.0.1", port: mcpPort });
  console.log(`MCP in ascolto su http://127.0.0.1:${mcpPort}/mcp`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
