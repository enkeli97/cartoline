import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { revisions } from "../../src/server/db/schema.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";
import { addNote, listChecks, listNotes, loadTripDoc, setCheck } from "../../src/server/trips/diary.js";
import type { Stop, TripPlan } from "../../src/shared/trip.js";

const files: string[] = [];
const open: Db[] = [];

function fresh(): Db {
  const p = join(tmpdir(), `cartoline-${randomUUID()}.db`);
  files.push(p);
  const db = openDb(p);
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) closeDb(db);
  for (const f of files.splice(0)) for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
});

function stop(id: string, over: Partial<Stop> = {}): Stop {
  return {
    id, startTime: "10:00", endTime: "11:00", timeLabel: null, title: `Stop ${id}`, summary: "",
    lat: 53.34, lng: -6.26, wiki: null, commons: null, badge: null, badgeType: "tag", bookingId: null,
    places: [], ...over,
  };
}

function plan(id: string, over: Partial<TripPlan> = {}): TripPlan {
  return {
    id, slug: `slug-${id}`, title: `Trip ${id}`, destination: "Dublino",
    startDate: "2026-05-01", endDate: "2026-05-04", status: "planned", intro: "", timezone: "Europe/Dublin",
    theme: { primary: "#112233", accent: "#445566", eyebrow: "Viaggio" }, homeBase: null,
    days: [{ id: `${id}-d1`, date: "2026-05-01", title: "Giorno 1", kicker: "", intro: "", gmapsUrl: null,
      stops: [stop(`${id}-s1`), stop(`${id}-s2`)] }],
    guide: [], bookings: [], ...over,
  };
}

const retitle = (title: string) => (p: TripPlan): TripPlan => ({ ...p, title });

describe("revisions", () => {
  it("changePlan stores the previous plan", () => {
    const db = fresh();
    const a = plan("a");
    createTrip(db, "u1", "Creato", a);
    const b = changePlan(db, "a", "u1", "Nuovo titolo", retitle("Nuovo"));
    expect(b.title).toBe("Nuovo");
    expect(loadPlan(db, "a")).toEqual(b);
    const revs = listRevisions(db, "a");
    expect(revs).toHaveLength(2);
    expect(revs.map((r) => r.summary)).toEqual(["Nuovo titolo", "Creato"]);
    expect(revs[0]!.actor).toBe("u1");
    expect(revertToRevision(db, "a", revs[0]!.id, "u1")).toEqual(a);
    expect(loadPlan(db, "a")).toEqual(a);
  });

  it("revert is itself revertible", () => {
    const db = fresh();
    const a = plan("a");
    createTrip(db, "u1", "Creato", a);
    const b = changePlan(db, "a", "u1", "Cambio", retitle("B"));
    const r1 = listRevisions(db, "a")[0]!;
    revertToRevision(db, "a", r1.id, "u2");
    const r2 = listRevisions(db, "a")[0]!;
    expect(r2.summary).toBe(`Annullata la modifica #${r1.id}: Cambio`);
    expect(r2.actor).toBe("u2");
    expect(revertToRevision(db, "a", r2.id, "u2")).toEqual(b);
    expect(loadPlan(db, "a")).toEqual(b);
  });

  it("failed change leaves no revision and no partial data", () => {
    const db = fresh();
    const a = plan("a");
    createTrip(db, "u1", "Creato", a);
    const count = () => db.select().from(revisions).all().length;
    const before = count();

    expect(() => changePlan(db, "a", "u1", "Boom", () => { throw new Error("boom"); })).toThrow("boom");
    expect(count()).toBe(before);
    expect(loadPlan(db, "a")).toEqual(a);

    // Fails at the stop insert (stops.id is a global PK), after the plan rows
    // were deleted and the day was re-inserted. Passes Zod validation.
    createTrip(db, "u1", "Altro", plan("b"));
    const bPlan = loadPlan(db, "b");
    const before1 = count();
    const clash = (p: TripPlan): TripPlan =>
      ({ ...p, title: "Mezzo", days: [{ ...p.days[0]!, stops: [stop("b-s1")] }] });
    expect(() => changePlan(db, "a", "u1", "Conflitto", clash)).toThrow();
    expect(count()).toBe(before1);
    expect(loadPlan(db, "a")).toEqual(a);
    expect(loadPlan(db, "b")).toEqual(bPlan);

    // Slug collision with another trip fails in the middle of the write.
    const before2 = count();
    expect(() => changePlan(db, "a", "u1", "Slug", (p) => ({ ...p, slug: "slug-b" }))).toThrow();
    expect(count()).toBe(before2);
    expect(loadPlan(db, "a")).toEqual(a);
  });

  it("change cannot switch the trip id", () => {
    const db = fresh();
    createTrip(db, "u1", "Creato", plan("a"));
    expect(() => changePlan(db, "a", "u1", "Id", (p) => ({ ...p, id: "zzz" }))).toThrow();
    expect(loadPlan(db, "zzz")).toBeNull();
  });

  it("changePlan on a missing trip throws", () => {
    expect(() => changePlan(fresh(), "nope", "u1", "x", (p) => p)).toThrow();
  });

  it("createTrip throws if id or slug exists and leaves nothing", () => {
    const db = fresh();
    createTrip(db, "u1", "Creato", plan("a"));
    expect(() => createTrip(db, "u1", "Dup id", plan("a", { slug: "other" }))).toThrow();
    expect(() => createTrip(db, "u1", "Dup slug", plan("c", { slug: "slug-a" }))).toThrow();
    expect(loadPlan(db, "c")).toBeNull();
    expect(db.select().from(revisions).all()).toHaveLength(1);
  });

  it("checks and notes survive a revert that removes their stop", () => {
    const db = fresh();
    const a = plan("a");
    createTrip(db, "u1", "Creato", a);
    setCheck(db, "a", "a-s1", true, "u1");
    const note = addNote(db, "a", { stopId: "a-s1", author: "u1", body: "Bello" });
    changePlan(db, "a", "u1", "Rimuovi s1", (p) => ({ ...p, days: [{ ...p.days[0]!, stops: [p.days[0]!.stops[1]!] }] }));
    expect(listChecks(db, "a")).toHaveLength(1);
    expect(listNotes(db, "a")).toEqual([note]);
    revertToRevision(db, "a", listRevisions(db, "a")[0]!.id, "u1");
    const doc = loadTripDoc(db, "a")!;
    expect(doc.days[0]!.stops.map((s) => s.id)).toContain("a-s1");
    expect(doc.checks.map((c) => c.stopId)).toEqual(["a-s1"]);
    expect(doc.notes).toEqual([note]);
    expect(loadTripDoc(db, "missing")).toBeNull();
  });

  it("revert of another trip's revision throws", () => {
    const db = fresh();
    createTrip(db, "u1", "A", plan("a"));
    createTrip(db, "u1", "B", plan("b"));
    changePlan(db, "b", "u1", "Cambio", retitle("B2"));
    const rb = listRevisions(db, "b")[0]!;
    expect(() => revertToRevision(db, "a", rb.id, "u1")).toThrow();
    expect(loadPlan(db, "b")!.title).toBe("B2");
  });

  it("revert of the creation revision throws", () => {
    const db = fresh();
    createTrip(db, "u1", "A", plan("a"));
    const creation = listRevisions(db, "a")[0]!;
    expect(() => revertToRevision(db, "a", creation.id, "u1")).toThrow();
    expect(() => revertToRevision(db, "a", 9999, "u1")).toThrow();
    expect(listRevisions(db, "a")).toHaveLength(1);
  });

  it("empty or too long summary is rejected", () => {
    const db = fresh();
    createTrip(db, "u1", "A", plan("a"));
    expect(() => changePlan(db, "a", "u1", "   ", retitle("X"))).toThrow();
    expect(() => changePlan(db, "a", "u1", "x".repeat(201), retitle("X"))).toThrow();
    expect(() => createTrip(db, "u1", "", plan("c"))).toThrow();
    expect(loadPlan(db, "a")!.title).toBe("Trip a");
    expect(listRevisions(db, "a")).toHaveLength(1);
    changePlan(db, "a", "u1", "x".repeat(200), retitle("X"));
  });
});
