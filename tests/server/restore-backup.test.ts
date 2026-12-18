import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkBackup, cli } from "../../scripts/db-check-backup.js";
import { runImport } from "../../scripts/import-dublino/main.js";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { nightlyBackup } from "../../src/server/db/nightly.js";
import { addNote, loadTripDoc, setCheck } from "../../src/server/trips/diary.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { changePlan, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";

const T = "dublino-2026";
let dir: string;
let live: Db;
let dbPath: string;
let file: string;
let original: ReturnType<typeof loadPlan>;

// Dublin with two edits, two checks and two notes, saved while the source is still open in WAL mode.
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-restore-"));
  dbPath = join(dir, "cartoline.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  live = openDb(dbPath);
  original = loadPlan(live, T);
  const stops = original!.days.flatMap((d) => d.stops);
  changePlan(live, T, "antonio", "Nuova introduzione", (p) => ({ ...p, intro: "Prima modifica" }));
  changePlan(live, T, "llm:francesca", "Tolto il primo giorno", (p) => ({ ...p, days: p.days.slice(1) }));
  setCheck(live, T, stops[0]!.id, true, "antonio");
  setCheck(live, T, stops.at(-1)!.id, true, "francesca");
  addNote(live, T, { stopId: stops[0]!.id, author: "francesca", body: "Bellissimo" });
  addNote(live, T, { stopId: null, author: "antonio", body: "Da rifare" });
  file = (await nightlyBackup({ dbPath })).file!;
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(live);
  rmSync(dir, { recursive: true, force: true });
});

describe("restoring a nightly backup", () => {
  it("brings back Dublin with revisions, checks and notes, and a revision can still be reverted", () => {
    const expected = { doc: loadTripDoc(live, T), revisions: listRevisions(live, T) };
    expect(expected.doc!.checks).toHaveLength(2);
    expect(expected.doc!.notes).toHaveLength(2);
    expect(expected.revisions).toHaveLength(3);
    // Later damage to the live database must not matter.
    live.$client.exec("DELETE FROM trips");

    const restoredDir = join(dir, "restored");
    mkdirSync(restoredDir);
    copyFileSync(file, join(restoredDir, "cartoline.db"));
    const db = openDb(join(restoredDir, "cartoline.db"));
    try {
      expect(loadTripDoc(db, T)).toEqual(expected.doc);
      expect(listRevisions(db, T)).toEqual(expected.revisions);
      const firstEdit = expected.revisions.find((r) => r.summary === "Nuova introduzione")!;
      expect(revertToRevision(db, T, firstEdit.id, "antonio")).toEqual(original);
      expect(listRevisions(db, T)).toHaveLength(4);
      expect(loadTripDoc(db, T)!.checks).toEqual(expected.doc!.checks);
      expect(loadTripDoc(db, T)!.notes).toEqual(expected.doc!.notes);
    } finally {
      closeDb(db);
    }
  });
});

describe("db-check-backup", () => {
  it("proves the backup on a temporary copy and changes neither the backup nor the live database", () => {
    const tmp = join(dir, "tmp");
    mkdirSync(tmp);
    const before = readFileSync(file);
    expect(checkBackup(file, tmp)).toEqual([
      { id: T, title: original!.title, days: original!.days.length - 1, revisions: 3, checks: 2, notes: 2, reverted: "Tolto il primo giorno" },
    ]);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(readdirSync(join(dir, "backups"))).toHaveLength(1);
    expect(readdirSync(tmp)).toEqual([]);
    expect(listRevisions(live, T)).toHaveLength(3);
  });

  it("refuses a damaged file, a link and a database without trips, and leaves no copy", () => {
    const tmp = join(dir, "tmp");
    mkdirSync(tmp);
    const bad = join(dir, "bad.db");
    writeFileSync(bad, readFileSync(file).subarray(0, 20_000));
    expect(() => checkBackup(bad, tmp)).toThrow();
    const link = join(dir, "link.db");
    symlinkSync(file, link);
    expect(() => checkBackup(link, tmp)).toThrow("non è un file normale");
    const empty = join(dir, "empty.db");
    closeDb(openDb(empty));
    expect(() => checkBackup(empty, tmp)).toThrow("nessun viaggio");
    expect(readdirSync(tmp)).toEqual([]);
  });

  it("CLI prints the result, and exits 1 on error or without --file", () => {
    const exit = ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as (code: number) => never;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    cli(["--file", file], exit);
    expect(log.mock.calls.flat().join("\n")).toMatch(/3 revisioni, 2 spunte, 2 note[\s\S]*Backup ripristinabile/);
    expect(() => cli([], exit)).toThrow("exit 1");
    expect(() => cli(["--file", join(dir, "missing.db")], exit)).toThrow("exit 1");
  });
});
