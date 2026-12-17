import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { closeDb, openDb } from "../src/server/db/index.js";
import { setTailscaleLogin, listUsers } from "../src/server/users.js";

/** Sets a user's Tailscale login; returns the confirmation message. */
export function runSetLogin(opts: { dbPath: string; user: string; login: string }): string {
  const db = openDb(opts.dbPath);
  try {
    setTailscaleLogin(db, opts.user, opts.login);
    const name = listUsers(db).find((u) => u.id === opts.user)!.name;
    return `Login di ${name} impostato: ${opts.login}`;
  } finally {
    closeDb(db);
  }
}

function cli(): void {
  const { values } = parseArgs({
    options: { user: { type: "string" }, login: { type: "string" }, db: { type: "string" } },
  });
  const dbPath = values.db ?? process.env.CARTOLINE_DB;
  if (!dbPath || !values.user || !values.login) {
    console.error("Uso: npm run user:set-login -- --user <id> --login <login> [--db <percorso>] (oppure CARTOLINE_DB)");
    process.exit(1);
  }
  try {
    console.log(runSetLogin({ dbPath, user: values.user, login: values.login }));
  } catch (e) {
    console.error(`Errore: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
