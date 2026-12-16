import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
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
 * awaits `backup("pre-prune-<YYYY-MM-DD>.db")`; if that throws, nothing is deleted. Each trip is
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

  await backup(`pre-prune-${now.toISOString().slice(0, 10)}.db`);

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

/**
 * Backup callback for `pruneDoneTrips`: an online backup into `dir` (created if missing). A file
 * of the same name (an earlier run the same day) is kept and reused, never overwritten.
 */
export function backupInto(db: Db, dir: string): (file: string) => Promise<void> {
  return async (file) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const out = join(dir, file);
    if (existsSync(out)) return;
    await backupDatabase(db, out);
  };
}
