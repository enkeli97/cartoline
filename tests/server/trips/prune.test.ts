import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import Database from "better-sqlite3";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { trips } from "../../../src/server/db/schema.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { verifyBackup } from "../../../src/server/db/backup.js";
import { backupInto, pruneDoneTrips } from "../../../src/server/trips/prune.js";
import { addNote, loadTripDoc } from "../../../src/server/trips/diary.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../../src/server/trips/revisions.js";
import { upsertUser } from "../../../src/server/users.js";
import { call, setup, type Ctx } from "../mcp/helpers.js";

// null: the real chmod. A code: what chmod throws, as on the exFAT HDD, where the files are root's.
const chmodError = vi.hoisted(() => ({ code: null as string | null }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return {
    ...fs,
    chmodSync: (...args: Parameters<typeof fs.chmodSync>) => {
      if (chmodError.code) throw Object.assign(new Error(`${chmodError.code}: chmod`), { code: chmodError.code });
      fs.chmodSync(...args);
    },
  };
});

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
  dir = mkdtempSync(join(tmpdir(), "cartoline-prune-"));
  db = openDb(join(dir, "t.db"));
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
});
afterEach(() => {
  chmodError.code = null;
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
    expect(files).toEqual(["pre-prune-2026-12-16T030000.db"]);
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
  const F = "pre-prune-2026-12-16T030000.db";
  const tripsIn = (file: string) => {
    const b = new Database(file, { readonly: true });
    try {
      return (b.prepare("SELECT count(*) AS n FROM trips").get() as { n: number }).n;
    } finally {
      b.close();
    }
  };

  it("writes a verified backup (mode 600) into a new directory", async () => {
    trip("x", "planned", "2027-01-01", 0);
    const out = join(dir, "backups");
    await backupInto(db, out)(F);
    const file = join(out, F);
    expect(tripsIn(file)).toBe(1);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(out)).toEqual([F]);
  });

  it("a planted garbage tmp or final file does not count as a backup: a fresh one replaces it", async () => {
    trip("x", "planned", "2027-01-01", 0);
    const out = join(dir, "backups");
    mkdirSync(out);
    writeFileSync(join(out, `${F}.tmp`), "garbage");
    writeFileSync(join(out, F), "truncated");
    await backupInto(db, out)(F);
    expect(tripsIn(join(out, F))).toBe(1);
    expect(readdirSync(out)).toEqual([F]);
  });

  it("verifyBackup refuses a garbage or truncated file", async () => {
    writeFileSync(join(dir, "g.db"), "not a database at all, really not");
    expect(() => verifyBackup(join(dir, "g.db"))).toThrow();
    trip("x", "planned", "2027-01-01", 0);
    const good = join(dir, "good.db");
    await db.$client.backup(good);
    expect(() => verifyBackup(good)).not.toThrow();
    const bytes = statSync(good).size;
    writeFileSync(join(dir, "cut.db"), Buffer.alloc(Math.floor(bytes / 2)));
    expect(() => verifyBackup(join(dir, "cut.db"))).toThrow();
  });

  it("a chmod refused by the mount (EPERM) stops neither pruning nor the rotation", async () => {
    trip("old", "done", "2025-01-01");
    const out = join(dir, "backups");
    mkdirSync(out);
    for (let i = 1; i <= 5; i++) writeFileSync(join(out, `pre-prune-2026-0${i}-01T000000.db`), "old");
    chmodError.code = "EPERM";
    expect(await pruneDoneTrips(db, NOW, backupInto(db, out))).toEqual({ trips: 1, deleted: 3 });
    expect(readdirSync(out)).toHaveLength(5);
    expect(readdirSync(out)).not.toContain("pre-prune-2026-01-01T000000.db");
    expect(tripsIn(join(out, F))).toBe(1);
  });

  it("any other chmod error still stops pruning", async () => {
    trip("old", "done", "2025-01-01");
    const before = revIds("old");
    chmodError.code = "EIO";
    await expect(pruneDoneTrips(db, NOW, backupInto(db, join(dir, "backups")))).rejects.toThrow("EIO");
    expect(revIds("old")).toEqual(before);
  });

  it("verifyBackup refuses a valid SQLite file that has no trips table", () => {
    writeFileSync(join(dir, "empty.db"), "");
    expect(() => verifyBackup(join(dir, "empty.db"))).toThrow(/trips/);
  });

  it("a failing verification leaves no backup and prune deletes nothing", async () => {
    trip("old", "done", "2025-01-01");
    const before = revIds("old");
    const out = join(dir, "backups");
    const backup = backupInto(db, out, {
      verify: () => {
        throw new Error("integrity_check fallito");
      },
    });
    await expect(pruneDoneTrips(db, NOW, backup)).rejects.toThrow("integrity_check fallito");
    expect(revIds("old")).toEqual(before);
    expect(readdirSync(out)).toEqual([]);
  });

  it("keeps only the last 5 pre-prune backups", async () => {
    trip("x", "planned", "2027-01-01", 0);
    const out = join(dir, "backups");
    mkdirSync(out);
    for (let i = 1; i <= 6; i++) writeFileSync(join(out, `pre-prune-2026-0${i}-01T000000.db`), "old");
    writeFileSync(join(out, "manual.db"), "keep");
    await backupInto(db, out)(F);
    expect(readdirSync(out).sort()).toEqual(
      ["manual.db", "pre-prune-2026-03-01T000000.db", "pre-prune-2026-04-01T000000.db", "pre-prune-2026-05-01T000000.db", "pre-prune-2026-06-01T000000.db", F].sort(),
    );
    expect(existsSync(join(out, F))).toBe(true);
  });
});
