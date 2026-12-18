import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { checks, notes } from "../db/schema.js";
import { ConflictError } from "../errors.js";
import { Check, Note, TripDoc } from "../../shared/trip.js";
import { inTx, loadPlan } from "./plan-store.js";

/** A client time, never later than the server's clock (a phone set ahead must not win for hours). */
const notInFuture = (iso: string): string => (Date.parse(iso) > Date.now() ? new Date().toISOString() : iso);

/**
 * Checks and notes are not part of the plan: no revisions, untouched by revert.
 * `doneAt` is when the user tapped, maybe hours ago and offline: if the stored check is newer, the
 * last write is already there, nothing changes and the result is false. Without `doneAt` the call always applies.
 */
export function setCheck(db: Db, tripId: string, stopId: string, done: boolean, userId: string, doneAt?: string): boolean {
  const at = doneAt === undefined ? new Date().toISOString() : notInFuture(doneAt);
  const where = and(eq(checks.tripId, tripId), eq(checks.stopId, stopId));
  return inTx(db, () => {
    const stored = db.select({ doneAt: checks.doneAt }).from(checks).where(where).get();
    if (doneAt !== undefined && stored && Date.parse(stored.doneAt) > Date.parse(at)) return false;
    if (!done) {
      db.delete(checks).where(where).run();
      return true;
    }
    const row = { doneAt: at, doneBy: userId };
    db.insert(checks)
      .values({ tripId, stopId, ...row })
      .onConflictDoUpdate({ target: [checks.tripId, checks.stopId], set: row })
      .run();
    return true;
  });
}

export function listChecks(db: Db, tripId: string): Check[] {
  return db
    .select({ stopId: checks.stopId, doneAt: checks.doneAt, doneBy: checks.doneBy })
    .from(checks)
    .where(eq(checks.tripId, tripId))
    .orderBy(asc(checks.doneAt), asc(checks.stopId))
    .all();
}

const noteFields = { id: notes.id, stopId: notes.stopId, author: notes.author, body: notes.body, createdAt: notes.createdAt };

/**
 * The stored note when `id` was already used by the same author in the same trip: a retry whose
 * first answer was lost. Any other reuse is a conflict. Null when the id is free.
 */
export function findRepeatedNote(db: Db, tripId: string, author: string, id: string): Note | null {
  const stored = db.select({ ...noteFields, tripId: notes.tripId }).from(notes).where(eq(notes.id, id)).get();
  if (!stored) return null;
  const { tripId: storedTrip, ...note } = stored;
  if (storedTrip !== tripId || note.author !== author) throw new ConflictError("Nota già presente");
  return note;
}

/** `id` and `createdAt` come from the web app's offline queue; without them the server sets both. */
export function addNote(
  db: Db,
  tripId: string,
  note: { stopId: string | null; author: string; body: string; id?: string; createdAt?: string },
): Note {
  const row: Note = {
    id: note.id ?? randomUUID(),
    stopId: note.stopId,
    author: note.author,
    body: note.body,
    createdAt: note.createdAt === undefined ? new Date().toISOString() : notInFuture(note.createdAt),
  };
  db.insert(notes).values({ ...row, tripId }).run();
  return row;
}

export function listNotes(db: Db, tripId: string): Note[] {
  return db
    .select(noteFields)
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
