import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { listTrips } from "../../src/server/trips/plan-store.js";
import { TripPlan } from "../../src/shared/trip.js";
import { upsertUser } from "../../src/server/users.js";
import { demoDbPath, lisbonPlan, runDemoLisbona } from "../../scripts/demo-lisbona.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "cartoline-lisbona-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("Lisbon demo trip", () => {
  it("is a valid plan with a theme that contrasts with Dublin", () => {
    const plan = TripPlan.parse(lisbonPlan());
    expect(plan.theme.motif).toBe("tram");
    expect(plan.theme.displayFont).toBe("playfair");
    expect(plan.theme.stripe!.length).toBeGreaterThanOrEqual(2);
    expect(plan.theme.primary).not.toBe("#1C4532");
    expect(plan.days.length).toBeGreaterThan(0);
    for (const id of plan.days.flatMap((d) => d.stops.map((s) => s.id))) expect(id.startsWith("lisbona-2027-")).toBe(true);
  });

  it("creates the trip once", () => {
    const dbPath = join(dir, "t.db");
    const seed = openDb(dbPath);
    upsertUser(seed, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@tailnet.invalid" });
    closeDb(seed);
    expect(runDemoLisbona({ dbPath })).toEqual({ tripId: "lisbona-2027", created: true });
    expect(runDemoLisbona({ dbPath })).toEqual({ tripId: "lisbona-2027", created: false });
    const db = openDb(dbPath);
    try {
      expect(listTrips(db).find((t) => t.id === "lisbona-2027")?.theme.motif).toBe("tram");
    } finally {
      closeDb(db);
    }
  });

  it("refuses a database without user antonio, in Italian, and writes nothing", () => {
    const dbPath = join(dir, "t.db");
    expect(() => runDemoLisbona({ dbPath })).toThrow(/utente "antonio"/);
    const db = openDb(dbPath);
    try {
      expect(listTrips(db)).toEqual([]);
    } finally {
      closeDb(db);
    }
  });

  it("needs an explicit --db and never runs in production", () => {
    expect(demoDbPath({ db: "/tmp/x.db" }, {})).toBe("/tmp/x.db");
    // CARTOLINE_DB is deliberately ignored: the fixture must never land in the real DB by accident.
    expect(() => demoDbPath({}, { CARTOLINE_DB: "/srv/cartoline.db" })).toThrow(/--db/);
    expect(() => demoDbPath({ db: "/tmp/x.db" }, { NODE_ENV: "production" })).toThrow(/produzione/);
  });
});
