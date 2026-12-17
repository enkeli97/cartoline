import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../src/server/errors.js";
import { loadPlan, savePlan } from "../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";
import { listChecks, setCheck } from "../../src/server/trips/diary.js";
import { setTailscaleLogin, upsertUser, listUsers } from "../../src/server/users.js";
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

function stop(id: string): Stop {
  return {
    id, startTime: "10:00", endTime: "11:00", timeLabel: null, title: `Stop ${id}`, summary: "",
    lat: 53.34, lng: -6.26, wiki: null, commons: null, badge: null, badgeType: "tag", bookingId: null,
    places: [],
  };
}
function plan(id: string, over: Partial<TripPlan> = {}): TripPlan {
  return {
    id, slug: `slug-${id}`, title: `Trip ${id}`, destination: "Dublino",
    startDate: "2026-05-01", endDate: "2026-05-04", status: "planned", intro: "", timezone: "Europe/Dublin",
    theme: { primary: "#112233", accent: "#445566", eyebrow: "Viaggio" }, homeBase: null,
    days: [{ id: `${id}-d1`, date: "2026-05-01", title: "Giorno 1", kicker: "", intro: "", gmapsUrl: null,
      stops: [stop(`${id}-s1`)] }],
    guide: [], bookings: [], ...over,
  };
}

describe("typed errors", () => {
  it("savePlan rejects ids owned by another trip with ConflictError listing them", () => {
    const db = fresh();
    savePlan(db, plan("a"));
    savePlan(db, plan("b"));
    const a = loadPlan(db, "a");
    const bad = plan("a", {
      days: [{ ...plan("a").days[0]!, stops: [stop("b-s1")] }],
    });
    let err: unknown;
    try { savePlan(db, bad); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).ids).toEqual(["b-s1"]);
    expect((err as ConflictError).message).toBe("Identificativi già usati da un altro viaggio: b-s1");
    expect(loadPlan(db, "a")).toEqual(a);
  });

  it("changePlan on missing trip throws NotFoundError", () => {
    expect(() => changePlan(fresh(), "nope", "u1", "x", (p) => p)).toThrow(NotFoundError);
    expect(() => changePlan(fresh(), "nope", "u1", "x", (p) => p)).toThrow("Viaggio non trovato");
  });

  it("revert guards throw BadRequestError / NotFoundError", () => {
    const db = fresh();
    createTrip(db, "u1", "Creato", plan("a"));
    createTrip(db, "u1", "Creato", plan("b"));
    changePlan(db, "b", "u1", "Cambio", (p) => ({ ...p, title: "B2" }));
    const rb = listRevisions(db, "b")[0]!;
    const creation = listRevisions(db, "a")[0]!;
    expect(() => revertToRevision(db, "a", rb.id, "u1")).toThrow(BadRequestError);
    expect(() => revertToRevision(db, "a", creation.id, "u1")).toThrow(BadRequestError);
    expect(() => revertToRevision(db, "a", 9999, "u1")).toThrow(NotFoundError);
    expect(() => revertToRevision(db, "a", 9999, "u1")).toThrow("Revisione non trovata");
    expect(() => changePlan(db, "a", "u1", "  ", (p) => p)).toThrow(BadRequestError);
    expect(() => changePlan(db, "a", "u1", "x".repeat(201), (p) => p)).toThrow(BadRequestError);
    expect(() => changePlan(db, "a", "u1", "Id", (p) => ({ ...p, id: "zzz" }))).toThrow(BadRequestError);
  });

  it("createTrip clash throws ConflictError", () => {
    const db = fresh();
    createTrip(db, "u1", "Creato", plan("a"));
    expect(() => createTrip(db, "u1", "Dup", plan("a", { slug: "other" }))).toThrow(ConflictError);
    expect(() => createTrip(db, "u1", "Dup", plan("c", { slug: "slug-a" }))).toThrow(ConflictError);
  });

  it("setCheck stores the given doneAt", () => {
    const db = fresh();
    createTrip(db, "u1", "Creato", plan("a"));
    upsertUser(db, { id: "u1", name: "U", tailscaleLogin: "u1@x" });
    setCheck(db, "a", "a-s1", true, "u1", "2026-05-01T09:00:00.000Z");
    expect(listChecks(db, "a")[0]!.doneAt).toBe("2026-05-01T09:00:00.000Z");
  });

  it("setTailscaleLogin rejects a login held by another user", () => {
    const db = fresh();
    upsertUser(db, { id: "u1", name: "U1", tailscaleLogin: "u1@x" });
    upsertUser(db, { id: "u2", name: "U2", tailscaleLogin: "u2@x" });
    expect(() => setTailscaleLogin(db, "u1", "u2@x")).toThrow(ConflictError);
    expect(() => setTailscaleLogin(db, "nope", "n@x")).toThrow(NotFoundError);
    setTailscaleLogin(db, "u1", "new@x");
    expect(listUsers(db).find((u) => u.id === "u1")!.tailscaleLogin).toBe("new@x");
  });
});
