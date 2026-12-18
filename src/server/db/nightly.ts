import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { backupDatabase, makeSelfContained, verifyBackup } from "./backup.js";

const KEEP = 30;
const NAME = /^nightly-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;
const STAGE = /^\.nightly-[A-Za-z0-9]{6}$/;
const COPY = "copy.db";
/** Longer than any run: the unit is stopped after 15 minutes. */
const STALE_MS = 3_600_000;

const nameFor = (d: Date) => `nightly-${d.toISOString().slice(0, 19).replaceAll(/[-:]/g, "")}Z.db`;

/** True only for a name this module could have written: exact format and a real date. */
function isNightlyName(name: string): boolean {
  const m = NAME.exec(name);
  if (!m) return false;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  return !Number.isNaN(d.getTime()) && nameFor(d) === name;
}

/** Removes only our own files: anything else in there makes rmdir fail, and stays. */
function removeStage(stage: string): void {
  for (const f of [COPY, `${COPY}-journal`, `${COPY}-wal`, `${COPY}-shm`]) rmSync(join(stage, f), { force: true });
  rmdirSync(stage);
}

function syncDir(dir: string): void {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Nightly backup (#28): copies `dbPath` to `backups/nightly-<UTC stamp>.db` beside it, then keeps
 * the newest `keep` nightly files. The copy is made and checked in a new directory inside
 * `backups/` and only then renamed, so a nightly name never points to an unchecked file; if
 * anything fails before that, nothing is deleted. A copy without any trip is never
 * kept, so it cannot push good ones out: `openDb` recreates a missing database, so if nightly
 * copies exist the data has probably disappeared and this throws. Without any (before the first
 * import) it returns `file: null` and a warning.
 *
 * `backups/` is writable by others (exFAT, group hdd-data), so its names are untrusted: only
 * regular files with an exact nightly name, not later than the new one, are counted or deleted,
 * and links are never followed. No chmod: on that mount the files are root's and it would fail.
 */
export async function nightlyBackup(opts: {
  dbPath: string;
  now?: Date;
  keep?: number;
  verify?: (file: string) => number;
}): Promise<{ file: string | null; bytes: number; removed: string[]; warnings: string[] }> {
  const { dbPath, now = new Date(), keep = KEEP, verify = verifyBackup } = opts;
  if (!existsSync(dbPath)) throw new Error(`Il database ${dbPath} non esiste.`);
  const dir = join(dirname(dbPath), "backups");
  mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir).isDirectory()) throw new Error(`${dir} non è una cartella.`);

  const name = nameFor(now);
  const file = join(dir, name);
  // lstat, not exists: a dangling link counts as taken.
  if (lstatSync(file, { throwIfNoEntry: false })) throw new Error(`Il file ${file} esiste già: non lo sovrascrivo.`);

  const warnings = removeStaleStages(dir, now);
  const stage = mkdtempSync(join(dir, ".nightly-"));
  let bytes: number;
  try {
    const copy = join(stage, COPY);
    // Read-only and without openDb: the job never migrates or changes the live database.
    const live = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      // Pins the snapshot: writes by the service during the copy neither restart it nor end up in it.
      live.exec("BEGIN");
      live.prepare("SELECT count(*) FROM sqlite_master").get();
      bytes = await backupDatabase({ $client: live }, copy);
    } finally {
      live.close();
    }
    makeSelfContained(copy);
    if (verify(copy) === 0) {
      const empty = `nessun viaggio nel database ${dbPath}`;
      if (nightlyNames(dir, name).length > 0)
        throw new Error(`${empty}, ma esistono backup notturni: i dati probabilmente sono spariti. Nessun backup è stato salvato o rimosso. Vedi docs/backup-restore.md.`);
      warnings.push(`${empty}: nessun backup da salvare.`);
      return { file: null, bytes: 0, removed: [], warnings };
    }
    renameSync(copy, file);
  } finally {
    // Must not hide the real error, nor fail a run whose copy is already in place.
    try {
      removeStage(stage);
    } catch (err) {
      warnings.push(`${stage} non rimossa: ${(err as Error).message}`);
    }
  }
  syncDir(dir); // the new name is on disk before any old file goes

  const removed = nightlyNames(dir, name).slice(keep);
  for (const n of removed) rmSync(join(dir, n), { force: true });
  return { file, bytes, removed, warnings };
}

/** Names of the nightly copies in `dir` (regular files only) not later than `newest`, newest first. */
function nightlyNames(dir: string, newest: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && isNightlyName(e.name) && e.name <= newest)
    .map((e) => e.name)
    .sort()
    .reverse();
}

/** Cleans up after runs that were killed; a problem here is a warning, never a missed backup. */
function removeStaleStages(dir: string, now: Date): string[] {
  const warnings: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !STAGE.test(e.name)) continue;
    const stage = join(dir, e.name);
    try {
      if (now.getTime() - lstatSync(stage).mtimeMs > STALE_MS) removeStage(stage);
    } catch (err) {
      warnings.push(`${stage} non rimossa: ${(err as Error).message}`);
    }
  }
  return warnings;
}
