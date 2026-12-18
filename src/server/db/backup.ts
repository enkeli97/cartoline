import { existsSync, rmSync, statSync } from "node:fs";
import Database from "better-sqlite3";
import type { Db } from "./index.js";

/** Online backup of a live database to a new file; returns the size in bytes. Never overwrites. */
export async function backupDatabase(db: Pick<Db, "$client">, outFile: string): Promise<number> {
  if (existsSync(outFile)) throw new Error(`Il file ${outFile} esiste già: non lo sovrascrivo.`);
  try {
    await db.$client.backup(outFile);
  } catch (e) {
    rmSync(outFile, { force: true }); // outFile did not exist before this call
    throw e;
  }
  return statSync(outFile).size;
}

/** Switches a fresh copy to rollback-journal mode: it inherits WAL, which would leave -wal/-shm files. */
export function makeSelfContained(file: string): void {
  const w = new Database(file, { fileMustExist: true });
  try {
    w.pragma("journal_mode = DELETE");
  } finally {
    w.close();
  }
}

/**
 * Opens `file` read-only and throws unless `PRAGMA integrity_check` answers "ok" and there is a
 * trips table (an empty file is a valid SQLite database too). Returns how many trips it holds.
 */
export function verifyBackup(file: string): number {
  const b = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const result = b.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(`Backup non valido (${file}): integrity_check = ${String(result)}`);
    const table = b.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'trips'").get();
    if (!table) throw new Error(`Backup non valido (${file}): manca la tabella trips`);
    return b.prepare("SELECT count(*) FROM trips").pluck().get() as number;
  } finally {
    b.close();
  }
}
