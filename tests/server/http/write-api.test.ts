import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { API_ROUTES } from "../../../src/server/http/api.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { upsertUser } from "../../../src/server/users.js";
import { changePlan, createTrip, listRevisions } from "../../../src/server/trips/revisions.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { loadTripDoc } from "../../../src/server/trips/diary.js";
import { runImport } from "../../../scripts/import-dublino/main.js";

const H = { "Tailscale-User-Login": "antonio@example.com", "Content-Type": "application/json" };
const T = "dublino-2026";
let dir: string;
let db: Db;
let app: ReturnType<typeof createWebApp>;

const send = (method: string, path: string, body?: unknown) =>
  app.request(path, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
const plan = () => loadPlan(db, T)!;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-write-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
  app = createWebApp(db, { env: {} });
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("write api", () => {
  it("registers every write route", () => {
    const keys = API_ROUTES.map((r) => `${r.method}`);
    for (const m of ["PUT", "POST", "PATCH", "DELETE"]) expect(keys).toContain(m);
  });

  it("checks then unchecks", async () => {
    const stopId = plan().days[0]!.stops[0]!.id;
    let res = await send("PUT", `/api/trips/${T}/checks/${stopId}`, { done: true, doneAt: "2026-05-01T10:00:00Z" });
    expect(res.status).toBe(204);
    expect(loadTripDoc(db, T)!.checks).toEqual([{ stopId, doneAt: "2026-05-01T10:00:00Z", doneBy: "antonio" }]);
    res = await send("PUT", `/api/trips/${T}/checks/${stopId}`, { done: false });
    expect(res.status).toBe(204);
    expect(loadTripDoc(db, T)!.checks).toEqual([]);
    expect(listRevisions(db, T)).toHaveLength(1);
  });

  it("a check older than the stored one changes nothing, whichever arrives last", async () => {
    const stopId = plan().days[0]!.stops[0]!.id;
    const put = (done: boolean, doneAt: string) => send("PUT", `/api/trips/${T}/checks/${stopId}`, { done, doneAt });
    const stored = { stopId, doneAt: "2026-05-01T11:00:00.000Z", doneBy: "antonio" };
    await put(true, stored.doneAt);
    for (const [done, at] of [[false, "2026-05-01T10:00:00Z"], [true, "2026-05-01T10:30:00Z"]] as const) {
      const res = await put(done, at);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ applied: false });
    }
    expect(loadTripDoc(db, T)!.checks).toEqual([stored]);
    await put(false, "2026-05-01T11:00:01Z");
    expect(loadTripDoc(db, T)!.checks).toEqual([]);
  });

  it("a check from a clock set ahead is stored with the server time", async () => {
    const stopId = plan().days[0]!.stops[0]!.id;
    await send("PUT", `/api/trips/${T}/checks/${stopId}`, { done: true, doneAt: "2999-01-01T00:00:00Z" });
    expect(Date.parse(loadTripDoc(db, T)!.checks[0]!.doneAt)).toBeLessThanOrEqual(Date.now());
  });

  it("check errors", async () => {
    let res = await send("PUT", `/api/trips/nope/checks/x`, { done: true });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Viaggio non trovato");
    res = await send("PUT", `/api/trips/${T}/checks/nope`, { done: true });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Tappa non trovata");
    res = await send("PUT", `/api/trips/${T}/checks/${plan().days[0]!.stops[0]!.id}`, { done: true, doneAt: "ieri" });
    expect(res.status).toBe(400);
    res = await send("PUT", `/api/trips/${T}/checks/${plan().days[0]!.stops[0]!.id}`, {});
    expect(res.status).toBe(400);
  });

  it("creates a note with the author", async () => {
    const res = await send("POST", `/api/trips/${T}/notes`, { stopId: null, body: "Ciao" });
    expect(res.status).toBe(201);
    const note = await res.json();
    expect(note).toMatchObject({ stopId: null, author: "antonio", body: "Ciao" });
    expect(loadTripDoc(db, T)!.notes).toHaveLength(1);
    expect((await send("POST", `/api/trips/${T}/notes`, { stopId: null, body: "" })).status).toBe(400);
    expect((await send("POST", `/api/trips/${T}/notes`, { stopId: null, body: "x".repeat(2001) })).status).toBe(400);
    expect((await send("POST", `/api/trips/nope/notes`, { stopId: null, body: "a" })).status).toBe(404);
  });

  it("refuses a note for a stop that is not in the trip", async () => {
    const res = await send("POST", `/api/trips/${T}/notes`, { stopId: "not-a-stop", body: "persa" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Tappa non trovata");
    expect(loadTripDoc(db, T)!.notes).toHaveLength(0);
    const stopId = plan().days[1]!.stops[0]!.id;
    expect((await send("POST", `/api/trips/${T}/notes`, { stopId, body: "ok" })).status).toBe(201);
  });

  it("a note sent twice with the same id is stored once, with the time it was written", async () => {
    const stopId = plan().days[0]!.stops[0]!.id;
    const note = { id: "3f0c7a52-9c1e-4b1f-8a52-0d1c2b3a4f5e", stopId, body: "Offline", createdAt: "2026-05-01T10:00:00.000Z" };
    const first = await send("POST", `/api/trips/${T}/notes`, note);
    expect(first.status).toBe(201);
    const expected = { ...note, author: "antonio" };
    expect(await first.json()).toEqual(expected);
    // The answer was lost and meanwhile the stop was deleted: still the same note, no error.
    await send("DELETE", `/api/trips/${T}/stops/${stopId}`);
    const again = await send("POST", `/api/trips/${T}/notes`, note);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(expected);
    expect(loadTripDoc(db, T)!.notes).toEqual([expected]);
  });

  it("refuses a note id used by someone else, and a malformed one", async () => {
    upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "francesca@example.com" });
    const note = { id: "3f0c7a52-9c1e-4b1f-8a52-0d1c2b3a4f5e", stopId: null, body: "Mia" };
    await send("POST", `/api/trips/${T}/notes`, note);
    const res = await app.request(`/api/trips/${T}/notes`, {
      method: "POST",
      headers: { ...H, "Tailscale-User-Login": "francesca@example.com" },
      body: JSON.stringify(note),
    });
    expect(res.status).toBe(409);
    expect((await send("POST", `/api/trips/${T}/notes`, { ...note, id: "abc" })).status).toBe(400);
    expect(loadTripDoc(db, T)!.notes).toHaveLength(1);
  });

  it("patch writes one revision with the exact summary", async () => {
    const s = plan().days[0]!.stops[0]!;
    const res = await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { title: "Nuovo titolo" });
    expect(res.status).toBe(200);
    expect((await res.json()).days[0].stops[0].title).toBe("Nuovo titolo");
    const revs = listRevisions(db, T);
    expect(revs).toHaveLength(2);
    expect(revs[0]).toMatchObject({ summary: "Modificata tappa «Nuovo titolo»", actor: "antonio" });
  });

  it("patch validation", async () => {
    const s = plan().days[0]!.stops[0]!;
    expect((await send("PATCH", `/api/trips/${T}/stops/${s.id}`, {})).status).toBe(400);
    expect((await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { startTime: "9:00" })).status).toBe(400);
    expect((await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { startTime: "23:00", endTime: "01:00" })).status).toBe(400);
    expect((await send("PATCH", `/api/trips/${T}/stops/nope`, { title: "x" })).status).toBe(404);
    expect(listRevisions(db, T)).toHaveLength(1);
  });

  it("delete keeps checks and notes of the stop", async () => {
    const s = plan().days[0]!.stops[0]!;
    await send("PUT", `/api/trips/${T}/checks/${s.id}`, { done: true });
    await send("POST", `/api/trips/${T}/notes`, { stopId: s.id, body: "nota" });
    const res = await send("DELETE", `/api/trips/${T}/stops/${s.id}`);
    expect(res.status).toBe(200);
    expect(plan().days[0]!.stops.map((x) => x.id)).not.toContain(s.id);
    expect(listRevisions(db, T)[0]!.summary).toBe(`Eliminata tappa «${s.title}»`);
    const doc = loadTripDoc(db, T)!;
    expect(doc.checks).toHaveLength(1);
    expect(doc.notes).toHaveLength(1);
  });

  it("reorders and moves stops", async () => {
    const d1 = plan().days[0]!;
    const rev = [...d1.stops.map((s) => s.id)].reverse();
    let res = await send("PUT", `/api/trips/${T}/days/${d1.id}/stops`, { stopIds: rev });
    expect(res.status).toBe(200);
    expect(plan().days[0]!.stops.map((s) => s.id)).toEqual(rev);
    expect(listRevisions(db, T)[0]!.summary).toBe(`Riordinate le tappe di ${d1.title}`);
    const d2 = plan().days[1]!;
    const moved = d1.stops[0]!.id;
    res = await send("PUT", `/api/trips/${T}/days/${d2.id}/stops`, { stopIds: [...d2.stops.map((s) => s.id), moved] });
    expect(res.status).toBe(200);
    expect(plan().days[1]!.stops.at(-1)!.id).toBe(moved);
    expect(plan().days[0]!.stops.map((s) => s.id)).not.toContain(moved);
  });

  it("rejects incomplete or foreign stop lists", async () => {
    const [d1, d2] = plan().days;
    const before = JSON.stringify(plan());
    const n = listRevisions(db, T).length;
    const bad = [
      d1!.stops.slice(1).map((s) => s.id),
      [...d1!.stops.map((s) => s.id), "nope"],
      [...d1!.stops.map((s) => s.id), d1!.stops[0]!.id],
    ];
    for (const stopIds of bad) {
      const res = await send("PUT", `/api/trips/${T}/days/${d1!.id}/stops`, { stopIds });
      expect(res.status).toBe(400);
      expect(typeof (await res.json()).error).toBe("string");
    }
    expect((await send("PUT", `/api/trips/${T}/days/${d2!.id}/stops`, { stopIds: "x" })).status).toBe(400);
    expect((await send("PUT", `/api/trips/${T}/days/nope/stops`, { stopIds: [] })).status).toBe(404);
    expect(JSON.stringify(plan())).toBe(before);
    expect(listRevisions(db, T)).toHaveLength(n);
  });

  it("restore guards", async () => {
    const s = plan().days[0]!.stops[0]!;
    await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { title: "Cambiato" });
    const revs = listRevisions(db, T);
    const creation = revs[revs.length - 1]!;
    const before = JSON.stringify(plan());
    const n = revs.length;
    expect((await send("POST", `/api/trips/${T}/revisions/${creation.id}/restore`)).status).toBe(400);
    expect((await send("POST", `/api/trips/${T}/revisions/99999/restore`)).status).toBe(404);
    for (const bad of ["abc", "0", "-1", "1.5"]) {
      expect((await send("POST", `/api/trips/${T}/revisions/${bad}/restore`)).status).toBe(400);
    }
    expect((await send("POST", `/api/trips/nope/revisions/${revs[0]!.id}/restore`)).status).toBe(404);
    expect(JSON.stringify(plan())).toBe(before);
    expect(listRevisions(db, T)).toHaveLength(n);
  });

  it("restores a revision", async () => {
    const s = plan().days[0]!.stops[0]!;
    await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { title: "Cambiato" });
    const rev = listRevisions(db, T)[0]!;
    const res = await send("POST", `/api/trips/${T}/revisions/${rev.id}/restore`);
    expect(res.status).toBe(200);
    expect((await res.json()).days[0].stops[0].title).toBe(s.title);
    expect(listRevisions(db, T)).toHaveLength(3);
  });

  it("restore rejects a revision of another trip", async () => {
    const src = plan();
    const pre = (id: string) => `x-${id}`;
    const other = {
      ...src, id: "altro", slug: "altro",
      days: src.days.map((d) => ({ ...d, id: pre(d.id), stops: d.stops.map((s) => ({ ...s, id: pre(s.id), bookingId: s.bookingId && pre(s.bookingId), places: s.places.map((pl) => ({ ...pl, id: pre(pl.id) })) })) })),
      guide: src.guide.map((g) => ({ ...g, id: pre(g.id) })),
      bookings: src.bookings.map((b) => ({ ...b, id: pre(b.id) })),
    };
    createTrip(db, "antonio", "Creato", other);
    changePlan(db, "altro", "antonio", "Cambio", (p) => ({ ...p, title: "Altro!" }));
    const rev = listRevisions(db, "altro")[0]!;
    const before = JSON.stringify(plan());
    const n = listRevisions(db, T).length;
    const res = await send("POST", `/api/trips/${T}/revisions/${rev.id}/restore`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("La revisione appartiene a un altro viaggio");
    expect(JSON.stringify(plan())).toBe(before);
    expect(listRevisions(db, T)).toHaveLength(n);
  });

  it("handles 200-char titles in summaries", async () => {
    const long = "T".repeat(200);
    const s = plan().days[0]!.stops[0]!;
    let res = await send("PATCH", `/api/trips/${T}/stops/${s.id}`, { title: long });
    expect(res.status).toBe(200);
    expect(listRevisions(db, T)[0]!.summary).toBe(`Modificata tappa «${"T".repeat(149)}…»`);
    res = await send("DELETE", `/api/trips/${T}/stops/${s.id}`);
    expect(res.status).toBe(200);
    expect(listRevisions(db, T)[0]!.summary.length).toBeLessThanOrEqual(200);
    expect((await send("PATCH", `/api/trips/${T}/stops/${plan().days[0]!.stops[0]!.id}`, { title: "   " })).status).toBe(400);
  });

  it("allows removing a check left on a deleted stop", async () => {
    const s = plan().days[0]!.stops[0]!;
    await send("PUT", `/api/trips/${T}/checks/${s.id}`, { done: true });
    await send("DELETE", `/api/trips/${T}/stops/${s.id}`);
    expect((await send("PUT", `/api/trips/${T}/checks/${s.id}`, { done: true })).status).toBe(404);
    expect((await send("PUT", `/api/trips/${T}/checks/${s.id}`, { done: false })).status).toBe(204);
    expect(loadTripDoc(db, T)!.checks).toEqual([]);
    expect((await send("PUT", `/api/trips/nope/checks/${s.id}`, { done: false })).status).toBe(404);
  });
});

describe("users api", () => {
  it("lists id and name only", async () => {
    upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "f@example.com" });
    const res = await send("GET", "/api/users");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { id: "antonio", name: "Antonio" },
      { id: "francesca", name: "Francesca" },
    ]);
  });
});
