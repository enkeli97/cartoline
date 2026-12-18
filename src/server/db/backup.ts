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

/** Opens `file` read-only and throws unless `PRAGMA integrity_check` answers "ok". */
export function verifyBackup(file: string): void {
  const b = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const result = b.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(`Backup non valido (${file}): integrity_check = ${String(result)}`);
  } finally {
    b.close();
  }
}
