import { desc, eq, or } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { revisions, trips } from "../db/schema.js";
import { TripPlan } from "../../shared/trip.js";
import { inTx, loadPlan, savePlan } from "./plan-store.js";

/** A user id, or `llm:<userId>` for MCP writes. */
export type Actor = string;

const CREATION_SNAPSHOT = "null";

function checkSummary(summary: string): void {
  if (summary.trim().length === 0) throw new Error("summary must not be empty");
  if (summary.length > 200) throw new Error("summary must be at most 200 characters");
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
    if (!current) throw new Error(`trip not found: ${tripId}`);
    insertRevision(db, tripId, actor, summary, JSON.stringify(current));
    const next = TripPlan.parse(change(current));
    if (next.id !== tripId) throw new Error("change must not alter the trip id");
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
    if (clash) throw new Error(`trip id or slug already exists: ${plan.id} / ${plan.slug}`);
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
    if (!rev || rev.tripId !== tripId) throw new Error(`revision #${revisionId} not found for trip ${tripId}`);
    if (rev.snapshotJson === CREATION_SNAPSHOT) throw new Error("cannot revert to the creation revision");
    const snapshot = TripPlan.parse(JSON.parse(rev.snapshotJson));
    return changePlan(db, tripId, actor, `Ripristinata revisione #${rev.id}: ${rev.summary}`.slice(0, 200), () => snapshot);
  });
}
