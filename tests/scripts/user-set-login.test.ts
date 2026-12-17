import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { listUsers, upsertUser } from "../../src/server/users.js";
import { runSetLogin } from "../../scripts/user-set-login.js";

let dir: string;
let dbPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-login-"));
  dbPath = join(dir, "t.db");
  const db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "old@x" });
  closeDb(db);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("user-set-login CLI", () => {
  it("sets the login and returns the message", () => {
    expect(runSetLogin({ dbPath, user: "antonio", login: "a@example.com" })).toBe(
      "Login di Antonio impostato: a@example.com",
    );
    const db = openDb(dbPath);
    expect(listUsers(db)[0]!.tailscaleLogin).toBe("a@example.com");
    closeDb(db);
  });
});
