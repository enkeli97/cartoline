import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { closeDb, openDb } from "../src/server/db/index.js";
import { setPassword } from "../src/server/oauth/password.js";
import { listUsers } from "../src/server/users.js";

/** Reads exactly one line (trailing newline stripped, nothing else trimmed). */
export async function readLine(input: NodeJS.ReadableStream): Promise<string> {
  const rl = createInterface({ input, crlfDelay: Infinity, terminal: false });
  try {
    for await (const line of rl) return line;
    return "";
  } finally {
    rl.close();
  }
}

/** Asks for a line on the TTY without echoing it. */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(question);
    let buf = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stderr.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          done();
          return resolve(buf);
        }
        if (ch === "\u0003") {
          done();
          return reject(new Error("Operazione annullata"));
        }
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Sets a user's password; returns the confirmation message. */
export async function runSetPassword(opts: { dbPath: string; user: string; password: string }): Promise<string> {
  const db = openDb(opts.dbPath);
  try {
    await setPassword(db, opts.user, opts.password);
    const name = listUsers(db).find((u) => u.id === opts.user)!.name;
    return `Password di ${name} impostata.`;
  } finally {
    closeDb(db);
  }
}

const USAGE = "Uso: npm run user:set-password -- --user <id> [--db <percorso>] [--stdin] (oppure CARTOLINE_DB)";

/** CLI entry; `argv`, `exit` and `stdin` are injectable for tests. */
export async function cli(
  argv: string[] = process.argv.slice(2),
  exit: (code: number) => never = process.exit,
  stdin: NodeJS.ReadableStream = process.stdin,
): Promise<void> {
  let values: { user?: string; db?: string; stdin?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { user: { type: "string" }, db: { type: "string" }, stdin: { type: "boolean" } },
    }));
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
    let password: string;
    if (values.stdin) password = await readLine(stdin);
    else {
      if (!process.stdin.isTTY) throw new Error("Serve un terminale interattivo, oppure usa --stdin");
      password = await promptHidden("Nuova password: ");
      if (password !== (await promptHidden("Ripeti la password: "))) throw new Error("Le password non coincidono");
    }
    console.log(await runSetPassword({ dbPath, user: values.user, password }));
  } catch (e) {
    console.error(`Errore: ${(e as Error).message}`);
    exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void cli();
