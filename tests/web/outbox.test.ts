import { describe, expect, it } from "vitest";
import type { TripDoc } from "../../src/shared/trip.js";
import { ApiError } from "../../src/web/lib/api.js";
import { applyEntries, checkKey, discardText, noteKey, pendingText, refusalText, sendFailure, waitingText, whoseText, type OutboxEntry } from "../../src/web/lib/outbox.js";

const doc = { id: "t", checks: [{ stopId: "a", doneAt: "2026-05-01T10:00:00.000Z", doneBy: "francesca" }], notes: [] } as unknown as TripDoc;
const check = (stopId: string, done: boolean, at: string): OutboxEntry => ({
  kind: "check", key: checkKey("antonio", "t", stopId), rev: `${stopId}${at}`, userId: "antonio", userName: "Antonio", tripId: "t", stopId, title: "Torre", at, done,
});
const note: OutboxEntry = {
  kind: "note", key: noteKey("n1"), rev: "n1", userId: "antonio", userName: "Antonio", tripId: "t", stopId: "a", title: "Torre",
  at: "2026-05-01T12:00:00.000Z", noteId: "n1", body: "Bella",
};

describe("applyEntries", () => {
  it("shows pending checks and notes on the document, without touching it", () => {
    const out = applyEntries(doc, [check("b", true, "2026-05-01T11:00:00.000Z"), check("a", false, "2026-05-01T11:00:00.000Z"), note]);
    expect(out.checks).toEqual([{ stopId: "b", doneAt: "2026-05-01T11:00:00.000Z", doneBy: "antonio" }]);
    expect(out.notes).toEqual([{ id: "n1", stopId: "a", author: "antonio", body: "Bella", createdAt: note.at }]);
    expect(doc.checks).toHaveLength(1);
  });
  it("applies a note once, even if the document already has it", () => {
    expect(applyEntries(applyEntries(doc, [note]), [note]).notes).toHaveLength(1);
  });
  it("keeps a newer check, like the server does", () => {
    expect(applyEntries(doc, [check("a", false, "2026-05-01T09:00:00.000Z")]).checks).toEqual(doc.checks);
  });
  it("ignores other trips and refused entries, and then returns the same object", () => {
    expect(applyEntries(doc, [{ ...note, tripId: "other" }, { ...note, refused: "Tappa non trovata" }])).toBe(doc);
  });
});

describe("entries of another login", () => {
  it("names the author of a refused entry", () => {
    expect(refusalText({ ...note, refused: "Tappa non trovata" }, true)).toBe("Nota di Antonio non salvata per «Torre»: Tappa non trovata.");
  });
  it("asks whose an entry is", () => {
    expect(whoseText(note)).toBe("Nota per «Torre»: chi l'ha scritta?");
    expect(whoseText(check("a", true, "x"))).toBe("Spunta di «Torre»: chi l'ha cambiata?");
  });
  it("warns whose text is lost before removing it", () => {
    expect(discardText(note)).toBe("Eliminare la nota di Antonio per «Torre»? Il testo andrà perso per sempre.");
  });
  it("says what waits for whom", () => {
    expect(waitingText([note])).toBe("1 modifica di Antonio: parte quando usa l'app con il suo accesso");
    expect(waitingText([note, note])).toBe("2 modifiche di Antonio: partono quando usa l'app con il suo accesso");
  });
});

describe("sendFailure", () => {
  it.each([
    [0, "stop"], [502, "stop"], [503, "stop"], [504, "stop"], [401, "stop"], [403, "stop"], [429, "stop"],
    [400, "refused"], [404, "refused"], [409, "refused"], [500, "skip"],
  ])("status %i -> %s", (status, what) => expect(sendFailure(new ApiError(status, "x"))).toBe(what));
  it("an unknown error does not drop the entry", () => expect(sendFailure(new Error("x"))).toBe("skip"));
});

it("says in Italian what was refused and what is waiting", () => {
  expect(refusalText({ ...note, refused: "Tappa non trovata" })).toBe("Nota non salvata per «Torre»: Tappa non trovata.");
  expect(refusalText({ ...check("a", true, note.at), refused: "Tappa non trovata" })).toContain("Spunta non salvata");
  expect(pendingText(1)).toBe("1 modifica da inviare");
  expect(pendingText(3)).toBe("3 modifiche da inviare");
});
