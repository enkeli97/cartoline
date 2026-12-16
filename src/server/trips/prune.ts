import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { backupDatabase } from "../db/backup.js";
import type { Db } from "../db/index.js";
import { inTx } from "./plan-store.js";

/** "YYYY-MM-DD" of `now` (UTC) minus 12 calendar months; a trip must have ended before it. */
function cutoff(now: Date): string {
  const d = now.toISOString().slice(0, 10);
  return `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
}

/**
 * History pruning (spec §6.3): a trip with status "done" whose endDate is more than 12 calendar
 * months before `now` keeps only its first and last revision (lowest and highest id). Trips in any
 * other status are never touched, and neither are checks or notes. Before deleting anything it
 * awaits `backup("pre-prune-<YYYY-MM-DD>T<HHMMSS>.db")` (UTC); if that throws, nothing is deleted. Each trip is
 * pruned in its own transaction, which re-reads the first and last id (a write may have landed
 * during the backup).
 */
export async function pruneDoneTrips(
  db: Db,
  now: Date,
  backup: (file: string) => Promise<void>,
): Promise<{ trips: number; deleted: number }> {
  const eligible = db.$client
    .prepare(
      `SELECT t.id AS id FROM trips t
       WHERE t.status = 'done' AND t.end_date < ?
         AND (SELECT count(*) FROM revisions r WHERE r.trip_id = t.id) > 2
       ORDER BY t.id`,
    )
    .all(cutoff(now)) as Array<{ id: string }>;
  if (eligible.length === 0) return { trips: 0, deleted: 0 };

  const iso = now.toISOString();
  await backup(`pre-prune-${iso.slice(0, 10)}T${iso.slice(11, 19).replaceAll(":", "")}.db`);

  let trips = 0;
  let deleted = 0;
  const bounds = db.$client.prepare(
    "SELECT min(id) AS first, max(id) AS last FROM revisions WHERE trip_id = ?",
  );
  // Status and end date are checked again inside the transaction: the trip may have changed meanwhile.
  const del = db.$client.prepare(
    `DELETE FROM revisions WHERE trip_id = ? AND id > ? AND id < ?
       AND EXISTS (SELECT 1 FROM trips WHERE id = ? AND status = 'done' AND end_date < ?)`,
  );
  for (const { id } of eligible) {
    const n = inTx(db, () => {
      const b = bounds.get(id) as { first: number | null; last: number | null };
      if (b.first === null || b.last === null) return 0;
      return del.run(id, b.first, b.last, id, cutoff(now)).changes;
    });
    if (n > 0) {
      trips++;
      deleted += n;
    }
  }
  return { trips, deleted };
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

const KEEP_BACKUPS = 5;
const BACKUP_NAME = /^pre-prune-.*\.db$/;

/**
 * Backup callback for `pruneDoneTrips`. Every call takes a fresh online backup into `dir`
 * (created, mode 700): written to `<file>.tmp` (any leftover tmp is removed first), switched to
 * rollback-journal mode (one self-contained file), verified read-only with `PRAGMA integrity_check`, then renamed to `<file>` (mode 600). An existing file is
 * never trusted as a backup. On any failure the tmp is removed and the error is thrown, so the
 * caller deletes nothing. Afterwards only the newest 5 `pre-prune-*.db` files are kept.
 */
export function backupInto(
  db: Db,
  dir: string,
  opts: { verify?: (file: string) => void } = {},
): (file: string) => Promise<void> {
  const verify = opts.verify ?? verifyBackup;
  return async (file) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const out = join(dir, file);
    const tmp = `${out}.tmp`;
    const clean = () => {
      for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`, `${tmp}-journal`]) rmSync(f, { force: true });
    };
    clean();
    try {
      await backupDatabase(db, tmp);
      // A single self-contained file: the copy inherits WAL mode, which would leave -wal/-shm files.
      const w = new Database(tmp, { fileMustExist: true });
      try {
        w.pragma("journal_mode = DELETE");
      } finally {
        w.close();
      }
      verify(tmp);
      renameSync(tmp, out);
    } catch (err) {
      clean();
      throw err;
    }
    chmodSync(out, 0o600);
    const old = readdirSync(dir)
      .filter((n) => BACKUP_NAME.test(n))
      .sort()
      .slice(0, -KEEP_BACKUPS);
    for (const n of old) rmSync(join(dir, n), { force: true });
  };
}
