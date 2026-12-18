import type { TripDoc } from "../../shared/trip.js";
import { ApiError, isUnreachable } from "./api.js";
import { applyCheck } from "./checks.js";

type EntryBase = {
  /** Storage key. A check has one key per author and stop, so a newer toggle replaces the pending one. */
  key: string;
  /** Changes at every write under the same key: tells whether an entry was replaced while it was being sent. */
  rev: string;
  /** Who wrote it: it is only ever sent as this person. */
  userId: string;
  userName: string;
  /** `userId` is the last login seen before the tap, the server did not say who it was at that moment. */
  unconfirmed?: true;
  tripId: string;
  /** When the user did it (ISO), not when it is sent. */
  at: string;
  /** Title of the stop, for the message when the server refuses the entry. */
  title: string;
  /** Italian reason of a final refusal: no longer sent, shown until dismissed. */
  refused?: string;
};
export type CheckEntry = EntryBase & { kind: "check"; stopId: string; done: boolean };
export type NoteEntry = EntryBase & { kind: "note"; stopId: string | null; noteId: string; body: string };
export type OutboxEntry = CheckEntry | NoteEntry;

export const checkKey = (userId: string, tripId: string, stopId: string) => JSON.stringify(["check", userId, tripId, stopId]);
export const noteKey = (noteId: string) => JSON.stringify(["note", noteId]);

export const bySendOrder = (a: OutboxEntry, b: OutboxEntry) => a.at.localeCompare(b.at);

/** The document as it will be once the entries reach the server; refused ones are left out. */
export function applyEntries(doc: TripDoc, entries: OutboxEntry[]): TripDoc {
  let { checks, notes } = doc;
  for (const e of entries) {
    if (e.refused !== undefined || e.tripId !== doc.id) continue;
    if (e.kind === "check") {
      // Same rule as the server: a newer check from the other person stays.
      const stored = checks.find((c) => c.stopId === e.stopId);
      if (stored && Date.parse(stored.doneAt) > Date.parse(e.at)) continue;
      checks = applyCheck(checks, e.stopId, e.done, { stopId: e.stopId, doneAt: e.at, doneBy: e.userId });
    } else if (!notes.some((n) => n.id === e.noteId)) {
      notes = [...notes, { id: e.noteId, stopId: e.stopId, author: e.userId, body: e.body, createdAt: e.at }];
    }
  }
  return checks === doc.checks && notes === doc.notes ? doc : { ...doc, checks, notes };
}

/** 4xx answers about the login or the moment, not about the entry: it can still go through later. */
const TRANSIENT_4XX = [401, 403, 408, 425, 429];

/**
 * What a failed send means for the queue: "refused" drops the entry from it (and tells the user),
 * "skip" leaves it for a later round and goes on with the others, "stop" ends the round.
 */
export function sendFailure(e: unknown): "refused" | "skip" | "stop" {
  if (!(e instanceof ApiError)) return "skip";
  if (isUnreachable(e) || TRANSIENT_4XX.includes(e.status)) return "stop";
  return e.status >= 400 && e.status < 500 ? "refused" : "skip";
}

/** With the author's name if somebody else is using the app. */
export function refusalText(e: OutboxEntry, named = false): string {
  const what = `${e.kind === "note" ? "Nota" : "Spunta"}${named ? ` di ${e.userName}` : ""}`;
  return `${what} non salvata per «${e.title}»: ${e.refused}.`;
}

/** Asked before removing the refused note of somebody else, who has not seen the refusal. */
export const discardText = (e: OutboxEntry) => `Eliminare la nota di ${e.userName} per «${e.title}»? Il testo andrà perso per sempre.`;

/** Asked when an unconfirmed entry meets another login. */
export function whoseText(e: OutboxEntry): string {
  return e.kind === "note" ? `Nota per «${e.title}»: chi l'ha scritta?` : `Spunta di «${e.title}»: chi l'ha cambiata?`;
}

/** Entries of one other person, kept until they sign in. */
export function waitingText(entries: OutboxEntry[]): string {
  const [what, go] = entries.length === 1 ? ["1 modifica", "parte"] : [`${entries.length} modifiche`, "partono"];
  return `${what} di ${entries[0]!.userName}: ${go} quando usa l'app con il suo accesso`;
}

export const pendingText = (n: number) => (n === 1 ? "1 modifica da inviare" : `${n} modifiche da inviare`);
