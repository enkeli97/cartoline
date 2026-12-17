import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { closeDb, openDb } from "../src/server/db/index.js";
import { revokeUserGrants } from "../src/server/oauth/store.js";
import { listUsers } from "../src/server/users.js";

/** Revokes a user's OAuth grants; returns the confirmation message. */
export function runRevoke(opts: { dbPath: string; user: string; client?: string }): string {
  const db = openDb(opts.dbPath);
  try {
    const user = listUsers(db).find((u) => u.id === opts.user);
    if (!user) throw new Error(`Utente sconosciuto: ${opts.user}`);
    const n = revokeUserGrants(db, user.id, opts.client, new Date());
    return `Revocate ${n} autorizzazioni di ${user.name}.`;
  } finally {
    closeDb(db);
  }
}

const USAGE = "Uso: npm run oauth:revoke -- --user <id> [--client <id>] [--db <percorso>] (oppure CARTOLINE_DB)";

/** CLI entry; `argv` and `exit` are injectable for tests. */
export function cli(argv: string[] = process.argv.slice(2), exit: (code: number) => never = process.exit): void {
  let values: { user?: string; client?: string; db?: string };
  try {
    ({ values } = parseArgs({ args: argv, options: { user: { type: "string" }, client: { type: "string" }, db: { type: "string" } } }));
  } catch {
    console.error(USAGE);
    return exit(1);
  }
  const dbPath = values.db ?? process.env.CARTOLINE_DB;
  if (!dbPath || !values.user) {
    console.error(USAGE);
    return exit(1);
  }
  if (!existsSync(dbPath)) {
    console.error(`Errore: il database ${dbPath} non esiste.`);
    return exit(1);
  }
  try {
    console.log(runRevoke({ dbPath, user: values.user, client: values.client }));
  } catch (e) {
    console.error(`Errore: ${(e as Error).message}`);
    exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
