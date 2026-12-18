import { copyFileSync, lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifyBackup } from "../src/server/db/backup.js";
import { closeDb, openDb } from "../src/server/db/index.js";
import { listChecks, listNotes } from "../src/server/trips/diary.js";
import { loadPlan } from "../src/server/trips/plan-store.js";
import { listRevisions, revertToRevision } from "../src/server/trips/revisions.js";

export interface TripReport {
  id: string;
  title: string;
  days: number;
  revisions: number;
  checks: number;
  notes: number;
  /** Summary of the change that was reverted in the copy; null if the trip was never edited. */
  reverted: string | null;
}

/**
 * Proves that a backup can be restored: copies it to a private temporary directory, opens the
 * copy as the app does (migrations included), reads every trip and reverts its latest change
 * there, then deletes the copy. The backup itself and the live database are never opened.
 */
export function checkBackup(file: string, tmpRoot: string = tmpdir()): TripReport[] {
  if (!lstatSync(file).isFile()) throw new Error(`${file} non è un file normale.`);
  const dir = mkdtempSync(join(tmpRoot, "cartoline-check-"));
  try {
    const copy = join(dir, "cartoline.db");
    copyFileSync(file, copy);
    verifyBackup(copy);
    const db = openDb(copy);
    try {
      const ids = db.$client.prepare("SELECT id FROM trips ORDER BY start_date, id").pluck().all() as string[];
      if (ids.length === 0) throw new Error("il backup non contiene nessun viaggio.");
      return ids.map((id) => {
        const plan = loadPlan(db, id)!;
        const revisions = listRevisions(db, id);
        const report = {
          id,
          title: plan.title,
          days: plan.days.length,
          revisions: revisions.length,
          checks: listChecks(db, id).length,
          notes: listNotes(db, id).length,
        };
        // The creation revision has no snapshot, so it cannot be reverted.
        const last = db.$client
          .prepare("SELECT id, summary FROM revisions WHERE trip_id = ? AND snapshot_json <> 'null' ORDER BY id DESC LIMIT 1")
          .get(id) as { id: number; summary: string } | undefined;
        if (last) revertToRevision(db, id, last.id, "antonio");
        return { ...report, reverted: last?.summary ?? null };
      });
    } finally {
      closeDb(db);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** CLI entry; `argv` and `exit` are injectable for tests. */
export function cli(argv: string[] = process.argv.slice(2), exit: (code: number) => never = process.exit): void {
  const { values } = parseArgs({ args: argv, options: { file: { type: "string" } } });
  if (!values.file) {
    console.error("Uso: npm run db:check-backup -- --file <backup.db>");
    return exit(1);
  }
  try {
    for (const t of checkBackup(values.file)) {
      console.log(`${t.title} (${t.id}): ${t.days} giorni, ${t.revisions} revisioni, ${t.checks} spunte, ${t.notes} note`);
      console.log(t.reverted === null ? "  nessuna modifica da annullare" : `  annullata nella copia la modifica: ${t.reverted}`);
    }
    console.log(`Backup ripristinabile: ${values.file}`);
  } catch (e) {
    console.error(`Errore: backup non ripristinabile. ${(e as Error).message}`);
    exit(1);
  }
}

// realpath: import.meta.url is already resolved, argv is not (/opt/cartoline/current is a link).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) cli();
