import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { nightlyBackup } from "../src/server/db/nightly.js";

/** Run by deploy/cartoline-backup.service; the database comes from CARTOLINE_DB (/etc/cartoline/env). */
export async function cli(
  env: NodeJS.ProcessEnv = process.env,
  exit: (code: number) => never = process.exit,
): Promise<void> {
  const dbPath = env.CARTOLINE_DB;
  if (!dbPath || !isAbsolute(dbPath)) {
    console.error("Errore: CARTOLINE_DB deve essere il percorso assoluto del database.");
    return exit(1);
  }
  try {
    const { file, bytes, removed, warnings } = await nightlyBackup({ dbPath });
    for (const w of warnings) console.warn(`Attenzione: ${w}`);
    for (const n of removed) console.log(`Rimosso il vecchio backup ${n}`);
    if (file) console.log(`Backup notturno verificato: ${file} (${Math.ceil(bytes / 1024)} KB)`);
  } catch (e) {
    console.error(`Errore: backup notturno non riuscito. ${(e as Error).message}`);
    exit(1);
  }
}

// realpath: import.meta.url is already resolved, argv is not (/opt/cartoline/current is a link).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) void cli();
