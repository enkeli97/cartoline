import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { backupDatabase } from "../src/server/db/backup.js";
import { closeDb, openDb } from "../src/server/db/index.js";

/** Backs up the database at `dbPath` into `outFile`; returns the confirmation message. */
export async function runBackup(opts: { dbPath: string; outFile: string }): Promise<string> {
  const db = openDb(opts.dbPath);
  try {
    const bytes = await backupDatabase(db, opts.outFile);
    return `Backup salvato: ${opts.outFile} (${Math.ceil(bytes / 1024)} KB)`;
  } finally {
    closeDb(db);
  }
}

async function cli(): Promise<void> {
  const { values } = parseArgs({ options: { db: { type: "string" }, out: { type: "string" } } });
  const dbPath = values.db ?? process.env.VIAGGI_DB;
  if (!dbPath || !values.out) {
    console.error("Uso: npm run db:backup -- --out <file> [--db <percorso>] (oppure VIAGGI_DB)");
    process.exit(1);
  }
  try {
    console.log(await runBackup({ dbPath, outFile: values.out }));
  } catch (e) {
    console.error(`Errore: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void cli();
