import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cli } from "../../scripts/db-nightly.js";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { nightlyBackup } from "../../src/server/db/nightly.js";
import { upsertUser } from "../../src/server/users.js";

const NOW = new Date("2026-12-18T04:20:07.123Z");
const NEW = "nightly-20261218T042007Z.db";

let dir: string;
let dbPath: string;
let backups: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-nightly-"));
  dbPath = join(dir, "cartoline.db");
  backups = join(dir, "backups");
  mkdirSync(backups);
  db = openDb(dbPath); // stays open, like the running service
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

/** `n` well-formed names, one a day, the last one the day before NOW; oldest first. */
const past = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(NOW.getTime() - (n - i) * 86_400_000);
    return `nightly-${d.toISOString().slice(0, 19).replaceAll(/[-:]/g, "")}Z.db`;
  });
const plant = (names: string[]) => names.forEach((n) => writeFileSync(join(backups, n), "x"));
const left = () => readdirSync(backups).sort();

describe("nightlyBackup", () => {
  it("writes one self-contained, checked copy that includes what is still in the WAL", async () => {
    const r = await nightlyBackup({ dbPath, now: NOW });
    expect(r.file).toBe(join(backups, NEW));
    expect(r.removed).toEqual([]);
    expect(left()).toEqual([NEW]);
    const copy = new Database(r.file, { readonly: true });
    try {
      expect(copy.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(copy.pragma("journal_mode", { simple: true })).toBe("delete");
      expect(copy.prepare("SELECT id FROM users").all()).toEqual([{ id: "antonio" }]);
    } finally {
      copy.close();
    }
    expect(left()).toEqual([NEW]); // opening it leaves no -wal/-shm
  });

  it("keeps the newest 30, the new one included", async () => {
    const old = past(32);
    plant(old);
    const r = await nightlyBackup({ dbPath, now: NOW });
    expect(r.removed).toEqual([old[2], old[1], old[0]]);
    expect(left()).toEqual([...old.slice(3), NEW].sort());
    expect(left()).toHaveLength(30);
  });

  it("never counts or deletes other backups, odd names, links or directories", async () => {
    const real = past(3);
    plant(real);
    const odd = [
      "pre-deploy-20200101T000000Z-abcdef1.db",
      "pre-prune-2020-01-01T000000.db",
      "manuale-20200101T000000Z.db",
      "nightly-20200101T000000Z.db\n",
      "nightly-20200101T000000Z.db\nevil.db",
      "x\nnightly-20200101T000000Z.db",
      "nightly-20200101T000000Z.db.tmp",
      "nightly-20200230T000000Z.db", // not a real date
      "nightly-20200101T250000Z.db",
      "nightly-2020.db",
      "nightly-99991231T235959Z.db", // the future: must not push real backups out
      "nightly-20261218T042008Z.db",
    ];
    plant(odd);
    mkdirSync(join(backups, "nightly-20200102T000000Z.db"));
    const outside = join(dir, "outside.db");
    writeFileSync(outside, "keep");
    symlinkSync(outside, join(backups, "nightly-20200103T000000Z.db"));
    const r = await nightlyBackup({ dbPath, now: NOW, keep: 2 });
    expect(r.removed).toEqual([real[1], real[0]]);
    expect(left()).toEqual([...odd, "nightly-20200102T000000Z.db", "nightly-20200103T000000Z.db", real[2]!, NEW].sort());
    expect(readFileSync(outside, "utf8")).toBe("keep");
  });

  it("a failed check leaves no new file and deletes nothing", async () => {
    const old = past(31);
    plant(old);
    const verify = () => {
      throw new Error("integrity_check fallito");
    };
    await expect(nightlyBackup({ dbPath, now: NOW, verify })).rejects.toThrow("integrity_check fallito");
    expect(left()).toEqual(old);
  });

  it("refuses a database without trips, so empty copies never replace good ones", async () => {
    const empty = join(dir, "empty.db");
    writeFileSync(empty, "");
    const old = past(31);
    plant(old);
    await expect(nightlyBackup({ dbPath: empty, now: NOW })).rejects.toThrow(/trips/);
    expect(left()).toEqual(old);
  });

  it("refuses a missing database without creating it", async () => {
    const missing = join(dir, "missing.db");
    await expect(nightlyBackup({ dbPath: missing, now: NOW })).rejects.toThrow("non esiste");
    expect(existsSync(missing)).toBe(false);
    expect(left()).toEqual([]);
  });

  it("never writes through a link planted at the final name, nor over a file", async () => {
    const target = join(dir, "target");
    symlinkSync(target, join(backups, NEW)); // dangling: existsSync would miss it
    await expect(nightlyBackup({ dbPath, now: NOW })).rejects.toThrow("esiste già");
    expect(existsSync(target)).toBe(false);
    expect(left()).toEqual([NEW]);
  });

  it("refuses a backups directory that is a link", async () => {
    rmSync(backups, { recursive: true });
    const elsewhere = join(dir, "elsewhere");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, backups);
    await expect(nightlyBackup({ dbPath, now: NOW })).rejects.toThrow("non è una cartella");
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("removes what a killed run left, only when old and only its own files", async () => {
    const stale = join(backups, ".nightly-AbC123");
    const fresh = join(backups, ".nightly-XyZ789");
    const foreign = join(backups, ".nightly-Qwe456");
    for (const d of [stale, fresh, foreign]) mkdirSync(d);
    writeFileSync(join(stale, "copy.db"), "half");
    writeFileSync(join(stale, "copy.db-journal"), "half");
    writeFileSync(join(foreign, "other.txt"), "not ours");
    const old = new Date(NOW.getTime() - 2 * 3_600_000);
    utimesSync(stale, old, old);
    utimesSync(foreign, old, old);
    utimesSync(fresh, NOW, NOW);
    const r = await nightlyBackup({ dbPath, now: NOW });
    expect(left()).toEqual([".nightly-Qwe456", ".nightly-XyZ789", NEW].sort());
    expect(readdirSync(foreign)).toEqual(["other.txt"]);
    expect(r.warnings).toHaveLength(1);
  });

  it("never migrates or writes the live database", async () => {
    const old = join(dir, "old.db");
    const o = new Database(old);
    o.exec("PRAGMA journal_mode = WAL; CREATE TABLE trips (id TEXT); INSERT INTO trips VALUES ('a');");
    o.close();
    const before = readFileSync(old);
    await nightlyBackup({ dbPath: old, now: NOW });
    expect(readFileSync(old).equals(before)).toBe(true);
  });
});

describe("db-nightly CLI", () => {
  const exit = ((code: number) => {
    throw new Error(`exit ${code}`);
  }) as (code: number) => never;

  it("exits 1 without a database, and on a failed backup", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(cli({}, exit)).rejects.toThrow("exit 1");
    await expect(cli({ CARTOLINE_DB: "relative.db" }, exit)).rejects.toThrow("exit 1");
    await expect(cli({ CARTOLINE_DB: join(dir, "missing.db") }, exit)).rejects.toThrow("exit 1");
    expect(err).toHaveBeenLastCalledWith(expect.stringContaining("non esiste"));
  });

  it("reports the new file", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await cli({ CARTOLINE_DB: dbPath }, exit);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/Backup notturno verificato: .*nightly-\d{8}T\d{6}Z\.db/));
  });
});
