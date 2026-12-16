import { serve } from "@hono/node-server";
import { pathToFileURL } from "node:url";
import { openDb } from "./db/index.js";
import { createWebApp } from "./http/app.js";

function start(): void {
  const dbPath = process.env.VIAGGI_DB;
  if (!dbPath) {
    console.error("Errore: indica il database con la variabile VIAGGI_DB.");
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? 3000);
  const app = createWebApp(openDb(dbPath));
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
  console.log(`Viaggi in ascolto su http://127.0.0.1:${port}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
