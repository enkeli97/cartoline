import { existsSync, rmSync, statSync } from "node:fs";
import type { Db } from "./index.js";

/** Online backup of a live database to a new file; returns the size in bytes. Never overwrites. */
export async function backupDatabase(db: Db, outFile: string): Promise<number> {
  if (existsSync(outFile)) throw new Error(`Il file ${outFile} esiste già: non lo sovrascrivo.`);
  try {
    await db.$client.backup(outFile);
  } catch (e) {
    rmSync(outFile, { force: true }); // outFile did not exist before this call
    throw e;
  }
  return statSync(outFile).size;
}
