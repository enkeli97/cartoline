import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { checks, days, places, stops } from "../../src/server/db/schema.js";
import { deletePlan, listTrips, loadPlan, savePlan } from "../../src/server/trips/plan-store.js";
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
    id,
    startTime: "10:00",
    endTime: "11:00",
    timeLabel: null,
    title: `Stop ${id}`,
    summary: "",
    lat: 53.34,
    lng: -6.26,
    wiki: null,
    commons: null,
    badge: null,
    badgeType: "tag",
    bookingId: null,
    places: [],
    ...over,
  };
}

function plan(id: string, over: Partial<TripPlan> = {}): TripPlan {
  return {
    id,
    slug: `slug-${id}`,
    title: `Trip ${id}`,
    destination: "Dublino",
    startDate: "2026-05-01",
    endDate: "2026-05-04",
    status: "planned",
    intro: "",
    timezone: "Europe/Dublin",
    theme: { primary: "#112233", accent: "#445566", eyebrow: "Viaggio" },
    homeBase: { name: "Hotel", lat: 53.3, lng: -6.2 },
    days: [
      {
        id: `${id}-d1`, date: "2026-05-01", title: "Giorno 1", kicker: "", intro: "", gmapsUrl: null,
        stops: [
          stop(`${id}-s1`, {
            summary: "Sommario", wiki: "Trinity_College", bookingId: `${id}-b1`, badge: "Prenotato", badgeType: "booked",
            places: [{ id: `${id}-p1`, name: "Library", wiki: null, commons: "File:x.jpg", history: "", observe: "o", curiosity: "", tips: "t" }],
          }),
          stop(`${id}-s2`, { startTime: null, endTime: null, timeLabel: "Dalle 20:15" }),
          stop(`${id}-s3`),
        ],
      },
      {
        id: `${id}-d2`, date: "2026-05-02", title: "Giorno 2", kicker: "Kick", intro: "Intro", gmapsUrl: "https://maps.example/x",
        stops: [stop(`${id}-s4`)],
      },
    ],
    guide: [
      { id: `${id}-g1`, kind: "food", title: "Guinness", category: null, body: "", wiki: null, commons: null, extra: { price: 5, tags: ["a", "b"] } },
      { id: `${id}-g2`, kind: "tip", title: "Tip", category: "Cat", body: "Body", wiki: "W", commons: "C", extra: {} },
    ],
    bookings: [
      { id: `${id}-b1`, kind: "ticket", title: "Biglietto", startsAt: "2026-05-01T10:00", endsAt: null, status: "booked", details: "", planB: null },
    ],
    ...over,
  };
}

describe("plan store", () => {
  it("save then load returns the same plan", () => {
    const db = fresh();
    const p = plan("a");
    savePlan(db, p);
    expect(loadPlan(db, "a")).toEqual(p);
    const q = plan("b", { homeBase: null });
    savePlan(db, q);
    expect(loadPlan(db, "b")).toEqual(q);
    expect(loadPlan(db, "missing")).toBeNull();
  });

  it("reorder and move between days", () => {
    const db = fresh();
    const p = plan("a");
    savePlan(db, p);
    const [s1, s2, s3] = p.days[0]!.stops;
    const s4 = p.days[1]!.stops[0]!;
    const next: TripPlan = {
      ...p,
      days: [
        { ...p.days[0]!, stops: [s2!, s1!] },
        { ...p.days[1]!, stops: [s4, s3!] },
      ],
    };
    savePlan(db, next);
    const got = loadPlan(db, "a")!;
    expect(got.days[0]!.stops.map((s) => s.id)).toEqual(["a-s2", "a-s1"]);
    expect(got.days[1]!.stops.map((s) => s.id)).toEqual(["a-s4", "a-s3"]);
    expect(got).toEqual(next);
  });

  it("trips are isolated", () => {
    const db = fresh();
    savePlan(db, plan("a"));
    savePlan(db, plan("b"));
    const bBefore = loadPlan(db, "b");
    const a = plan("a");
    savePlan(db, { ...a, days: [{ ...a.days[0]!, stops: [] }], bookings: [] });
    expect(loadPlan(db, "a")!.days).toHaveLength(1);
    expect(loadPlan(db, "b")).toEqual(bBefore);
  });

  it("savePlan rejects an invalid plan and writes nothing", () => {
    const db = fresh();
    const bad = plan("a", { endDate: "2026-04-01" });
    expect(() => savePlan(db, bad)).toThrow();
    expect(loadPlan(db, "a")).toBeNull();
    expect(db.select().from(days).all()).toHaveLength(0);
  });

  it("save does not touch checks and notes", () => {
    const db = fresh();
    const p = plan("a");
    savePlan(db, p);
    db.insert(checks).values({ tripId: "a", stopId: "a-s3", doneAt: "2026-05-01T12:00:00Z", doneBy: "u1" }).run();
    savePlan(db, { ...p, days: [{ ...p.days[0]!, stops: [p.days[0]!.stops[0]!] }, p.days[1]!] });
    expect(db.select().from(checks).all()).toHaveLength(1);
    expect(db.select().from(stops).all().some((s) => s.id === "a-s3")).toBe(false);
  });

  it("removes places of dropped stops and keeps createdAt on re-save", () => {
    const db = fresh();
    const p = plan("a");
    savePlan(db, p);
    const first = db.$client.prepare("SELECT created_at FROM trips WHERE id='a'").get();
    savePlan(db, { ...p, days: [{ ...p.days[0]!, stops: [] }] });
    expect(db.select().from(places).all()).toHaveLength(0);
    expect(db.$client.prepare("SELECT created_at FROM trips WHERE id='a'").get()).toEqual(first);
  });

  it("listTrips orders by startDate descending", () => {
    const db = fresh();
    savePlan(db, plan("a", { startDate: "2026-05-01", endDate: "2026-05-02" }));
    savePlan(db, plan("b", { startDate: "2026-09-01", endDate: "2026-09-02" }));
    expect(listTrips(db).map((t) => t.id)).toEqual(["b", "a"]);
    expect(Object.keys(listTrips(db)[0]!).sort()).toEqual(
      ["destination", "endDate", "id", "slug", "startDate", "status", "theme", "title"],
    );
  });

  it("listTrips carries each trip's theme", () => {
    const db = fresh();
    const theme = { primary: "#1D4E89", accent: "#F2B705", eyebrow: "Olá", motif: "tram" as const, stripe: ["#F2B705", "#1D4E89"] };
    savePlan(db, plan("a", { theme }));
    savePlan(db, plan("b"));
    const byId = Object.fromEntries(listTrips(db).map((t) => [t.id, t.theme]));
    expect(byId.a).toEqual(theme);
    expect(byId.b).toEqual({ primary: "#112233", accent: "#445566", eyebrow: "Viaggio" });
  });

  it("listTrips survives a bad stored theme", () => {
    const db = fresh();
    savePlan(db, plan("a"));
    savePlan(db, plan("b"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.$client.prepare("UPDATE trips SET theme_json = ? WHERE id = 'a'").run(
      JSON.stringify({ primary: "#123456", accent: "#654321", eyebrow: "Ciao", motif: "unicorn" }),
    );
    db.$client.prepare("UPDATE trips SET theme_json = ? WHERE id = 'b'").run("not json");
    const byId = Object.fromEntries(listTrips(db).map((t) => [t.id, t.theme]));
    // Valid core colours are kept; anything unusable falls back to a neutral theme.
    expect(byId.a).toEqual({ primary: "#123456", accent: "#654321", eyebrow: "Ciao" });
    expect(byId.b).toEqual({ primary: "#2f4f5f", accent: "#a8741a", eyebrow: "" });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("deletePlan removes the trip rows", () => {
    const db = fresh();
    savePlan(db, plan("a"));
    deletePlan(db, "a");
    expect(loadPlan(db, "a")).toBeNull();
    expect(db.select().from(stops).all()).toHaveLength(0);
  });
});
