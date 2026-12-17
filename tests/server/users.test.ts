import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { listUsers, upsertUser } from "../../src/server/users.js";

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

describe("users", () => {
  it("upsertUser twice updates name", () => {
    const db = fresh();
    upsertUser(db, { id: "u1", name: "Antonio", tailscaleLogin: "a@example.com" });
    upsertUser(db, { id: "u1", name: "Antonio R.", tailscaleLogin: "a@example.com" });
    expect(listUsers(db)).toEqual([{ id: "u1", name: "Antonio R.", tailscaleLogin: "a@example.com" }]);
  });

  it("tailscale login is unique", () => {
    const db = fresh();
    upsertUser(db, { id: "u1", name: "A", tailscaleLogin: "a@example.com" });
    expect(() => upsertUser(db, { id: "u2", name: "B", tailscaleLogin: "a@example.com" })).toThrow();
  });
});
