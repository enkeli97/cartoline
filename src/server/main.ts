import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigError, loadConfig, type Config } from "./config.js";
import { openDb } from "./db/index.js";
import { createWebApp } from "./http/app.js";
import { listen, ListenError } from "./listen.js";
import { createMcpApp } from "./mcp/http.js";
import { logError } from "./log.js";
import { purgeExpired } from "./oauth/store.js";
import { projectPath } from "./paths.js";
import { backupInto, pruneDoneTrips } from "./trips/prune.js";

const staticDir = projectPath("dist", "web");

async function start(): Promise<void> {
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

  // History pruning of old "done" trips (spec §6.3): first run 5 minutes after start, then daily.
  const backup = backupInto(db, join(dirname(config.dbPath), "backups"));
  const prune = async () => {
    try {
      const { trips, deleted } = await pruneDoneTrips(db, new Date(), backup);
      if (deleted > 0) console.log(`Storico sfoltito: ${trips} viaggi, ${deleted} revisioni`);
    } catch (err) {
      logError(err);
    }
  };
  setTimeout(() => {
    void prune();
    setInterval(() => void prune(), 24 * 3600_000).unref();
  }, 5 * 60_000).unref();

  const app = createWebApp(db, { staticDir, config });
  // Public surface (Funnel): /mcp with bearer tokens, plus /oauth/* and /.well-known/* when CARTOLINE_PUBLIC_URL is set.
  const mcp = createMcpApp(db, { config });
  try {
    // MCP first: the deploy checks only the web app's /health, which then implies that both are up.
    await listen(mcp.fetch, { port: config.mcpPort });
    console.log(`MCP in ascolto su http://127.0.0.1:${config.mcpPort}/mcp`);
    const web = config.webListen;
    await listen(app.fetch, web);
    console.log(`Cartoline in ascolto su ${"path" in web ? `unix:${web.path}` : `http://127.0.0.1:${web.port}`}`);
  } catch (err) {
    if (!(err instanceof ListenError)) throw err;
    // Never keep running with only one of the two listeners.
    console.error(`Avvio non riuscito: ${err.message}`);
    process.exit(1);
  }
  if (config.publicUrl) console.log(`Indirizzo pubblico: ${config.publicUrl}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await start();
