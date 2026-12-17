import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { listRevisions } from "../../src/server/trips/revisions.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { listUsers } from "../../src/server/users.js";
import { runImport } from "../../scripts/import-dublino/main.js";

const htmlPath = "legacy/dublino_26_antonio_francesca.html";
let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-import-"));
  dbPath = join(dir, "t.db");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function inspect() {
  const db = openDb(dbPath);
  try {
    return {
      plan: loadPlan(db, "dublino-2026"),
      revisions: listRevisions(db, "dublino-2026"),
      users: listUsers(db).map((u) => u.id),
    };
  } finally {
    closeDb(db);
  }
}

describe("import CLI", () => {
  it("imports once", () => {
    expect(runImport({ dbPath, htmlPath })).toEqual({ tripId: "dublino-2026", created: true });
    const s = inspect();
    expect(s.plan).not.toBeNull();
    expect(s.revisions).toHaveLength(1);
    expect(s.users).toEqual(["antonio", "francesca"]);
  });

  it("second run is a no-op", () => {
    runImport({ dbPath, htmlPath });
    expect(runImport({ dbPath, htmlPath })).toEqual({ tripId: "dublino-2026", created: false });
    expect(inspect().revisions).toHaveLength(1);
  });
});
