import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backupDatabase } from "../../src/server/db/backup.js";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import * as schema from "../../src/server/db/schema.js";
import { addNote, listChecks, listNotes, setCheck } from "../../src/server/trips/diary.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";
import { dublinToPlan, extractAppData } from "../../scripts/import-dublino/convert.js";
import { projectPath } from "../../src/server/paths.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-idx-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const EXPECTED = [
  "days_trip_id_idx",
  "stops_day_id_idx",
  "places_stop_id_idx",
  "guide_entries_trip_id_idx",
  "bookings_trip_id_idx",
  "notes_trip_id_idx",
  "revisions_trip_id_id_idx",
];

function indexNames(db: Db): string[] {
  const rows = db.$client.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[];
  return rows.map((r) => r.name);
}

describe("foreign-key indexes", () => {
  it("a fresh database has every index", () => {
    const db = openDb(join(dir, "t.db"));
    try {
      expect(indexNames(db)).toEqual(expect.arrayContaining(EXPECTED));
    } finally {
      closeDb(db);
    }
  });

  it("upgrading a database created with migration 0000 keeps old revisions restorable", () => {
    // Build a database that only knows migration 0000.
    const oldFolder = join(dir, "old-migrations");
    cpSync(projectPath("drizzle"), oldFolder, { recursive: true });
    const journalPath = join(oldFolder, "meta/_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8"));
    journal.entries = journal.entries.slice(0, 1);
    writeFileSync(journalPath, JSON.stringify(journal));

    const dbPath = join(dir, "old.db");
    const sqlite = new Database(dbPath);
    sqlite.pragma("foreign_keys = ON");
    const oldDb = drizzle(sqlite, { schema }) as Db;
    migrate(oldDb, { migrationsFolder: oldFolder });
    expect(indexNames(oldDb)).not.toContain("days_trip_id_idx");

    const plan = dublinToPlan(extractAppData(readFileSync(projectPath("legacy/dublino_26_antonio_francesca.html"), "utf8")));
    createTrip(oldDb, "antonio", "Creazione", plan);
    changePlan(oldDb, plan.id, "antonio", "Cambio titolo", (p) => ({ ...p, title: "Titolo nuovo" }));
    const stopId = plan.days[0]!.stops[0]!.id;
    setCheck(oldDb, plan.id, stopId, true, "antonio");
    addNote(oldDb, plan.id, { stopId: null, author: "francesca", body: "Nota di prova" });
    const snapshots = () =>
      sqlite.prepare("SELECT id, snapshot_json FROM revisions ORDER BY id").all() as { id: number; snapshot_json: string }[];
    const before = snapshots();
    sqlite.close();

    const db = openDb(dbPath); // applies 0001
    try {
      expect(db.$client.prepare("SELECT id, snapshot_json FROM revisions ORDER BY id").all()).toEqual(before);
      expect(indexNames(db)).toEqual(expect.arrayContaining(EXPECTED));
      const revs = listRevisions(db, plan.id);
      expect(revs).toHaveLength(2);
      const target = revs.find((r) => r.summary === "Cambio titolo")!;
      const restored = revertToRevision(db, plan.id, target.id, "antonio");
      expect(restored.title).toBe(plan.title);
      expect(loadPlan(db, plan.id)!.title).toBe(plan.title);
      expect(listChecks(db, plan.id).map((c) => c.stopId)).toEqual([stopId]);
      expect(listNotes(db, plan.id).map((n) => n.body)).toEqual(["Nota di prova"]);
    } finally {
      closeDb(db);
    }
  });
});

describe("backupDatabase", () => {
  it("writes a readable copy and returns its size", async () => {
    const db = openDb(join(dir, "src.db"));
    try {
      const plan = dublinToPlan(extractAppData(readFileSync(projectPath("legacy/dublino_26_antonio_francesca.html"), "utf8")));
      createTrip(db, "antonio", "Creazione", plan);
      const out = join(dir, "copy.db");
      const bytes = await backupDatabase(db, out);
      expect(bytes).toBeGreaterThan(0);
      const copy = openDb(out);
      try {
        expect(loadPlan(copy, plan.id)!.title).toBe(plan.title);
      } finally {
        closeDb(copy);
      }
    } finally {
      closeDb(db);
    }
  });

  it("refuses to overwrite an existing file", async () => {
    const db = openDb(join(dir, "src.db"));
    try {
      const out = join(dir, "exists.db");
      copyFileSync(join(dir, "src.db"), out);
      await expect(backupDatabase(db, out)).rejects.toThrow("esiste già");
    } finally {
      closeDb(db);
    }
  });
});

describe("backupDatabase failure", () => {
  it("removes the partial output and rethrows", async () => {
    const db = openDb(join(dir, "src.db"));
    try {
      const out = join(dir, "partial.db");
      vi.spyOn(db.$client, "backup").mockImplementation(async (f: string) => {
        writeFileSync(f, "partial");
        throw new Error("boom");
      });
      await expect(backupDatabase(db, out)).rejects.toThrow("boom");
      expect(existsSync(out)).toBe(false);
    } finally {
      vi.restoreAllMocks();
      closeDb(db);
    }
  });
});
