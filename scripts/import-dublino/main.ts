import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { createTrip } from "../../src/server/trips/revisions.js";
import { upsertUser } from "../../src/server/users.js";
import { dublinToPlan, extractAppData } from "./convert.js";

const DEFAULT_HTML = "legacy/dublino_26_antonio_francesca.html";

/**
 * Imports the Dublin trip. Idempotent: if the trip already exists nothing is
 * touched (users are only seeded on the first import, not on later runs).
 */
export function runImport(opts: { dbPath: string; htmlPath: string }): { tripId: string; created: boolean } {
  const db = openDb(opts.dbPath);
  try {
    const plan = dublinToPlan(extractAppData(readFileSync(opts.htmlPath, "utf8")));
    if (loadPlan(db, plan.id)) return { tripId: plan.id, created: false };
    upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@tailnet.invalid" });
    upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "francesca@tailnet.invalid" });
    createTrip(db, "antonio", "Import dalla pagina Dublino originale", plan);
    return { tripId: plan.id, created: true };
  } finally {
    closeDb(db);
  }
}

function cli(): void {
  const { values } = parseArgs({
    options: { db: { type: "string" }, html: { type: "string" } },
  });
  const dbPath = values.db ?? process.env.CARTOLINE_DB;
  if (!dbPath) {
    console.error("Errore: indica il database con --db <percorso> oppure con la variabile CARTOLINE_DB.");
    process.exit(1);
  }
  const { tripId, created } = runImport({ dbPath, htmlPath: values.html ?? DEFAULT_HTML });
  console.log(created ? `Importato ${tripId}` : `${tripId} già presente, nulla da fare`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
