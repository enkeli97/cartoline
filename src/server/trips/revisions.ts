import { desc, eq, or } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { revisions, trips } from "../db/schema.js";
import { TripPlan } from "../../shared/trip.js";
import { BadRequestError, ConflictError, NotFoundError } from "../errors.js";
import { inTx, loadPlan, savePlan } from "./plan-store.js";
import { snapshotJson, upgradeSnapshot } from "./snapshot.js";

/** A user id, or `llm:<userId>` for MCP writes. */
export type Actor = string;

const CREATION_SNAPSHOT = "null";

function checkSummary(summary: string): void {
  if (summary.trim().length === 0) throw new BadRequestError("Il riepilogo non può essere vuoto");
  if (summary.length > 200) throw new BadRequestError("Il riepilogo può avere al massimo 200 caratteri");
}

function insertRevision(db: Db, tripId: string, actor: Actor, summary: string, snapshotJson: string): void {
  db.insert(revisions)
    .values({ tripId, createdAt: new Date().toISOString(), actor, summary, snapshotJson })
    .run();
}

/**
 * Atomically: store the current plan as a revision (snapshot = plan before),
 * apply `change`, save the result. Any failure rolls back everything.
 */
export function changePlan(
  db: Db,
  tripId: string,
  actor: Actor,
  summary: string,
  change: (plan: TripPlan) => TripPlan,
): TripPlan {
  checkSummary(summary);
  return inTx(db, () => {
    const current = loadPlan(db, tripId);
    if (!current) throw new NotFoundError("Viaggio non trovato");
    insertRevision(db, tripId, actor, summary, snapshotJson(current));
    const next = TripPlan.parse(change(current));
    if (next.id !== tripId) throw new BadRequestError("La modifica non può cambiare l'id del viaggio");
    savePlan(db, next);
    return loadPlan(db, tripId)!;
  });
}

/** Insert a new trip and record a first revision whose snapshot is `null`. */
export function createTrip(db: Db, actor: Actor, summary: string, input: TripPlan): TripPlan {
  checkSummary(summary);
  const plan = TripPlan.parse(input);
  return inTx(db, () => {
    const clash = db
      .select({ id: trips.id })
      .from(trips)
      .where(or(eq(trips.id, plan.id), eq(trips.slug, plan.slug)))
      .get();
    if (clash) throw new ConflictError("Esiste già un viaggio con questo id o slug", [plan.id, plan.slug]);
    savePlan(db, plan);
    insertRevision(db, plan.id, actor, summary, CREATION_SNAPSHOT);
    return loadPlan(db, plan.id)!;
  });
}

export function listRevisions(
  db: Db,
  tripId: string,
): Array<{ id: number; createdAt: string; actor: Actor; summary: string }> {
  return db
    .select({ id: revisions.id, createdAt: revisions.createdAt, actor: revisions.actor, summary: revisions.summary })
    .from(revisions)
    .where(eq(revisions.tripId, tripId))
    .orderBy(desc(revisions.id))
    .all();
}

export function revertToRevision(db: Db, tripId: string, revisionId: number, actor: Actor): TripPlan {
  return inTx(db, () => {
    const rev = db.select().from(revisions).where(eq(revisions.id, revisionId)).get();
    if (!rev) throw new NotFoundError("Revisione non trovata");
    if (rev.tripId !== tripId) throw new BadRequestError("La revisione appartiene a un altro viaggio");
    if (rev.snapshotJson === CREATION_SNAPSHOT) throw new BadRequestError("Non si può ripristinare la revisione di creazione");
    const snapshot = TripPlan.parse(upgradeSnapshot(JSON.parse(rev.snapshotJson)));
    return changePlan(db, tripId, actor, `Annullata la modifica #${rev.id}: ${rev.summary}`.slice(0, 200), () => snapshot);
  });
}
