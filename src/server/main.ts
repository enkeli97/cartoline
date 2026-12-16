import { serve } from "@hono/node-server";
import { pathToFileURL } from "node:url";
import { ConfigError, loadConfig, type Config } from "./config.js";
import { openDb } from "./db/index.js";
import { createWebApp } from "./http/app.js";
import { createMcpApp } from "./mcp/http.js";
import { logError } from "./mcp/tools/common.js";
import { purgeExpired } from "./oauth/store.js";
import { projectPath } from "./paths.js";

const staticDir = projectPath("dist", "web");

function start(): void {
  let config: Config;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`Errore di configurazione: ${err.message}`);
    process.exit(1);
  }
  const db = openDb(config.dbPath);

  setInterval(() => {
    try {
      purgeExpired(db, new Date());
    } catch (err) {
      logError(err);
    }
  }, 3600_000).unref();

  const app = createWebApp(db, { staticDir, config });
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port: config.port });
  console.log(`Viaggi in ascolto su http://127.0.0.1:${config.port}`);

  // Public surface (Funnel): /mcp with bearer tokens, plus /oauth/* and /.well-known/* when VIAGGI_PUBLIC_URL is set.
  const mcp = createMcpApp(db, { config });
  serve({ fetch: mcp.fetch, hostname: "127.0.0.1", port: config.mcpPort });
  console.log(`MCP in ascolto su http://127.0.0.1:${config.mcpPort}/mcp`);
  if (config.publicUrl) console.log(`Indirizzo pubblico: ${config.publicUrl}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
