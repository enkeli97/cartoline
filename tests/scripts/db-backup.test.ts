import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cli } from "../../scripts/db-backup.js";
import { closeDb, openDb } from "../../src/server/db/index.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-bk-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const exit = ((code: number) => {
  throw new Error(`exit ${code}`);
}) as (code: number) => never;

describe("db-backup CLI", () => {
  it("refuses a missing database without creating one", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbPath = join(dir, "missing.db");
    await expect(cli(["--db", dbPath, "--out", join(dir, "o.db")], exit)).rejects.toThrow("exit 1");
    expect(err).toHaveBeenCalledWith(expect.stringContaining("non esiste"));
    expect(existsSync(dbPath)).toBe(false);
    expect(existsSync(join(dir, "o.db"))).toBe(false);
  });

  it("exits 1 when the output exists and leaves it untouched", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbPath = join(dir, "t.db");
    closeDb(openDb(dbPath));
    const out = join(dir, "o.db");
    writeFileSync(out, "keep");
    await expect(cli(["--db", dbPath, "--out", out], exit)).rejects.toThrow("exit 1");
    expect(err).toHaveBeenCalledWith(expect.stringContaining("esiste già"));
  });

  it("writes the backup and prints the confirmation", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const dbPath = join(dir, "t.db");
    closeDb(openDb(dbPath));
    const out = join(dir, "o.db");
    await cli(["--db", dbPath, "--out", out], exit);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Backup salvato:"));
    expect(existsSync(out)).toBe(true);
  });
});
