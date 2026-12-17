import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { backupDatabase } from "../src/server/db/backup.js";
import { closeDb, openDb } from "../src/server/db/index.js";

/** Backs up the database at `dbPath` into `outFile`; returns the confirmation message. */
export async function runBackup(opts: { dbPath: string; outFile: string }): Promise<string> {
  if (!existsSync(opts.dbPath)) throw new Error(`Il database ${opts.dbPath} non esiste.`);
  const db = openDb(opts.dbPath);
  try {
    const bytes = await backupDatabase(db, opts.outFile);
    return `Backup salvato: ${opts.outFile} (${Math.ceil(bytes / 1024)} KB)`;
  } finally {
    closeDb(db);
  }
}

/** CLI entry; `argv` and `exit` are injectable for tests. */
export async function cli(
  argv: string[] = process.argv.slice(2),
  exit: (code: number) => never = process.exit,
): Promise<void> {
  const { values } = parseArgs({ args: argv, options: { db: { type: "string" }, out: { type: "string" } } });
  const dbPath = values.db ?? process.env.CARTOLINE_DB;
  if (!dbPath || !values.out) {
    console.error("Uso: npm run db:backup -- --out <file> [--db <percorso>] (oppure CARTOLINE_DB)");
    return exit(1);
  }
  try {
    console.log(await runBackup({ dbPath, outFile: values.out }));
  } catch (e) {
    console.error(`Errore: ${(e as Error).message}`);
    exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void cli();
