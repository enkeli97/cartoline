import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { trips } from "../../../src/server/db/schema.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { backupInto, pruneDoneTrips } from "../../../src/server/trips/prune.js";
import { addNote, loadTripDoc } from "../../../src/server/trips/diary.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../../src/server/trips/revisions.js";
import { upsertUser } from "../../../src/server/users.js";
import { call, setup, type Ctx } from "../mcp/helpers.js";

const NOW = new Date("2026-12-16T03:00:00Z");
const THEME = { primary: "#123456", accent: "#abcdef", eyebrow: "Test" };

let dir: string;
let db: Db;

function trip(id: string, status: "idea" | "planned" | "ongoing" | "done", endDate: string, changes = 4) {
  createTrip(db, "antonio", "Creato", {
    id, slug: id, title: id, destination: "X", startDate: "2020-01-01", endDate, status,
    intro: "", timezone: "Europe/Rome", theme: THEME, homeBase: null, days: [], guide: [], bookings: [],
  });
  for (let i = 0; i < changes; i++) changePlan(db, id, "antonio", `Modifica ${i}`, (p) => ({ ...p, intro: `v${i}` }));
}
const revIds = (id: string) => listRevisions(db, id).map((r) => r.id).sort((a, b) => a - b);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "viaggi-prune-"));
  db = openDb(join(dir, "t.db"));
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("pruneDoneTrips", () => {
  it("prune keeps first and last revision of a done trip ended 13 months ago", async () => {
    trip("old", "done", "2025-11-10");
    const before = revIds("old");
    expect(before).toHaveLength(5);
    const files: string[] = [];
    const res = await pruneDoneTrips(db, NOW, async (f: string) => void files.push(f));
    expect(res).toEqual({ trips: 1, deleted: 3 });
    expect(files).toEqual(["pre-prune-2026-12-16.db"]);
    expect(revIds("old")).toEqual([before[0], before[4]]);
    expect(loadPlan(db, "old")!.intro).toBe("v3");
  });

  it("prune skips done trip ended 11 months ago and ongoing trips", async () => {
    trip("recent", "done", "2026-01-20");
    trip("edge", "done", "2025-12-16"); // exactly 12 months: not yet
    trip("going", "ongoing", "2024-01-01");
    trip("idea", "idea", "2024-01-01");
    trip("planned", "planned", "2024-01-01");
    const before = ["recent", "edge", "going", "idea", "planned"].map(revIds);
    let backups = 0;
    expect(await pruneDoneTrips(db, NOW, async () => void backups++)).toEqual({ trips: 0, deleted: 0 });
    expect(["recent", "edge", "going", "idea", "planned"].map(revIds)).toEqual(before);
    expect(backups).toBe(0);
  });

  it("no backup when nothing is eligible", async () => {
    trip("two", "done", "2020-01-01", 1); // only two revisions: nothing to delete
    let backups = 0;
    expect(await pruneDoneTrips(db, NOW, async () => void backups++)).toEqual({ trips: 0, deleted: 0 });
    expect(backups).toBe(0);
    expect(revIds("two")).toHaveLength(2);
  });

  it("prune makes no change when backup throws", async () => {
    trip("old", "done", "2025-01-01");
    const before = revIds("old");
    await expect(
      pruneDoneTrips(db, NOW, async () => {
        throw new Error("disco pieno");
      }),
    ).rejects.toThrow("disco pieno");
    expect(revIds("old")).toEqual(before);
  });

  it("checks and notes are untouched, other trips keep their history", async () => {
    trip("old", "done", "2025-01-01");
    trip("live", "planned", "2027-01-01");
    addNote(db, "old", { stopId: null, author: "antonio", body: "nota" });
    const live = revIds("live");
    await pruneDoneTrips(db, NOW, async () => {});
    expect(loadTripDoc(db, "old")!.notes).toHaveLength(1);
    expect(revIds("live")).toEqual(live);
  });

  it("uses the trip status and end date from the database", async () => {
    trip("old", "done", "2025-01-01");
    db.update(trips).set({ status: "planned" }).where(eq(trips.id, "old")).run();
    expect((await pruneDoneTrips(db, NOW, async () => {})).deleted).toBe(0);
  });
});

describe("pruned trip history", () => {
  let ctx: Ctx;
  afterEach(async () => ctx.close());

  it("pruned trip: list_revisions and the web history list work and the last revision restores", async () => {
    ctx = await setup();
    const T = "dublino-2026";
    for (let i = 0; i < 4; i++) changePlan(ctx.db, T, "antonio", `Modifica ${i}`, (p) => ({ ...p, intro: `v${i}` }));
    changePlan(ctx.db, T, "antonio", "Concluso", (p) => ({ ...p, status: "done", endDate: "2025-06-30", startDate: "2025-06-25" }));
    const res = await pruneDoneTrips(ctx.db, NOW, async () => {});
    expect(res.trips).toBe(1);
    const revs = listRevisions(ctx.db, T);
    expect(revs).toHaveLength(2);

    const mcp = await call(ctx.client, "list_revisions", { tripId: T });
    expect(mcp.isError).toBe(false);
    expect(mcp.json.map((r: { id: number }) => r.id)).toEqual(revs.map((r) => r.id));

    upsertUser(ctx.db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
    const web = createWebApp(ctx.db, { env: {} });
    const h = { "Tailscale-User-Login": "antonio@example.com", "Content-Type": "application/json" };
    const list = await web.request(`/api/trips/${T}/revisions`, { headers: h });
    expect(list.status).toBe(200);
    expect(((await list.json()) as unknown[]).length).toBe(2);

    // The last revision holds the plan before "Concluso": intro v3, dates as imported.
    const restored = revertToRevision(ctx.db, T, revs[0]!.id, "antonio");
    expect(restored.intro).toBe("v3");
    expect(restored.endDate).not.toBe("2025-06-30");
  });
});

describe("backupInto", () => {
  it("writes the backup into the directory, creating it, and reuses an existing file of the day", async () => {
    trip("x", "planned", "2027-01-01", 0);
    const out = join(dir, "backups");
    const backup = backupInto(db, out);
    await backup("pre-prune-2026-12-16.db");
    const file = join(out, "pre-prune-2026-12-16.db");
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeGreaterThan(0);
    writeFileSync(file, "keep");
    await backup("pre-prune-2026-12-16.db");
    expect(readdirSync(out)).toEqual(["pre-prune-2026-12-16.db"]);
    expect(statSync(file).size).toBe(4);
  });
});
