import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";

const TABLES = [
  "bookings", "checks", "days", "guide_entries", "notes",
  "oauth_clients", "oauth_codes", "oauth_grants", "oauth_tokens",
  "places", "revisions", "stops", "trips", "user_credentials", "users",
];

const files: string[] = [];
const open: Db[] = [];

function tempPath(): string {
  const p = join(tmpdir(), `cartoline-${randomUUID()}.db`);
  files.push(p);
  return p;
}

function tableNames(db: Db): string[] {
  const rows = db.$client
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_\\_%' ESCAPE '\\' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

afterEach(() => {
  for (const db of open.splice(0)) closeDb(db);
  for (const f of files.splice(0)) for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
});

describe("openDb", () => {
  it("creates all fourteen tables on a temp file", () => {
    const db = openDb(tempPath());
    open.push(db);
    expect(tableNames(db)).toEqual(TABLES);
  });

  it("turns WAL and foreign keys on", () => {
    const db = openDb(tempPath());
    open.push(db);
    expect(db.$client.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(db.$client.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("applies migrations once when opened twice", () => {
    const path = tempPath();
    const first = openDb(path);
    closeDb(first);
    const second = openDb(path);
    open.push(second);
    expect(tableNames(second)).toEqual(TABLES);
  });
});
