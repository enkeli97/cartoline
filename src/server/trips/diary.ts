import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { checks, notes } from "../db/schema.js";
import { Check, Note, TripDoc } from "../../shared/trip.js";
import { loadPlan } from "./plan-store.js";

/** Checks and notes are not part of the plan: no revisions, untouched by revert. */
export function setCheck(db: Db, tripId: string, stopId: string, done: boolean, userId: string, doneAt?: string): void {
  if (!done) {
    db.delete(checks).where(and(eq(checks.tripId, tripId), eq(checks.stopId, stopId))).run();
    return;
  }
  const row = { doneAt: doneAt ?? new Date().toISOString(), doneBy: userId };
  db.insert(checks)
    .values({ tripId, stopId, ...row })
    .onConflictDoUpdate({ target: [checks.tripId, checks.stopId], set: row })
    .run();
}

export function listChecks(db: Db, tripId: string): Check[] {
  return db
    .select({ stopId: checks.stopId, doneAt: checks.doneAt, doneBy: checks.doneBy })
    .from(checks)
    .where(eq(checks.tripId, tripId))
    .orderBy(asc(checks.doneAt), asc(checks.stopId))
    .all();
}

export function addNote(
  db: Db,
  tripId: string,
  note: { stopId: string | null; author: string; body: string },
): Note {
  const row: Note = {
    id: randomUUID(),
    stopId: note.stopId,
    author: note.author,
    body: note.body,
    createdAt: new Date().toISOString(),
  };
  db.insert(notes).values({ ...row, tripId }).run();
  return row;
}

export function listNotes(db: Db, tripId: string): Note[] {
  return db
    .select({ id: notes.id, stopId: notes.stopId, author: notes.author, body: notes.body, createdAt: notes.createdAt })
    .from(notes)
    .where(eq(notes.tripId, tripId))
    .orderBy(asc(notes.createdAt), sql`rowid`)
    .all();
}

export function loadTripDoc(db: Db, tripId: string): TripDoc | null {
  const plan = loadPlan(db, tripId);
  if (!plan) return null;
  return TripDoc.parse({ ...plan, checks: listChecks(db, tripId), notes: listNotes(db, tripId) });
}
