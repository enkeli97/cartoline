import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { checks } from "../../src/server/db/schema.js";
import { addNote, listChecks, listNotes, setCheck } from "../../src/server/trips/diary.js";
import { createTrip } from "../../src/server/trips/revisions.js";
import type { TripPlan } from "../../src/shared/trip.js";

const files: string[] = [];
const open: Db[] = [];
afterEach(() => {
  for (const db of open.splice(0)) closeDb(db);
  for (const f of files.splice(0)) for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
});

function fresh(): Db {
  const p = join(tmpdir(), `cartoline-${randomUUID()}.db`);
  files.push(p);
  const db = openDb(p);
  open.push(db);
  createTrip(db, "u1", "Creato", {
    id: "a", slug: "a", title: "A", destination: "D", startDate: "2026-05-01", endDate: "2026-05-02",
    status: "planned", intro: "", timezone: "Europe/Dublin",
    theme: { primary: "#112233", accent: "#445566", eyebrow: "V" }, homeBase: null,
    days: [], guide: [], bookings: [],
  } satisfies TripPlan);
  return db;
}

describe("diary", () => {
  it("setCheck false removes the check", () => {
    const db = fresh();
    setCheck(db, "a", "s1", true, "u1");
    expect(listChecks(db, "a")).toHaveLength(1);
    setCheck(db, "a", "s1", false, "u1");
    expect(listChecks(db, "a")).toEqual([]);
  });

  it("setCheck twice keeps one row with the latest doneBy", () => {
    const db = fresh();
    setCheck(db, "a", "s1", true, "u1");
    setCheck(db, "a", "s1", true, "u2");
    expect(db.select().from(checks).all()).toHaveLength(1);
    expect(listChecks(db, "a")[0]!.doneBy).toBe("u2");
  });

  it("notes are listed oldest first, with null stop allowed", () => {
    const db = fresh();
    const n1 = addNote(db, "a", { stopId: null, author: "u1", body: "uno" });
    const n2 = addNote(db, "a", { stopId: "s1", author: "u2", body: "due" });
    expect(n1.id).not.toBe(n2.id);
    expect(listNotes(db, "a").map((n) => n.body)).toEqual(["uno", "due"]);
  });
});
