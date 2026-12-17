import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { revisions } from "../../src/server/db/schema.js";
import { loadPlan } from "../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";
import { dublinToPlan, extractAppData } from "../../scripts/import-dublino/convert.js";
import { TripPlan } from "../../src/shared/trip.js";

let dir: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-theme-"));
  db = openDb(join(dir, "t.db"));
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const dublin = () => dublinToPlan(extractAppData(readFileSync("legacy/dublino_26_antonio_francesca.html", "utf8")));

describe("theme snapshot compatibility", () => {
  it("an old Dublin snapshot without the new theme fields parses and restores", () => {
    const current = dublin();
    createTrip(db, "antonio", "Import", current);

    // A snapshot written before Task 9: theme has only primary/accent/eyebrow.
    const old = {
      ...current,
      title: "Dublino vecchio",
      theme: { primary: "#1C4532", accent: "#B8860B", eyebrow: "Céad Míle Fáilte! · Editorial Irish Heritage" },
    };
    expect(TripPlan.safeParse(JSON.parse(JSON.stringify(old))).success).toBe(true);
    db.insert(revisions)
      .values({ tripId: current.id, createdAt: "2026-12-01T10:00:00.000Z", actor: "antonio", summary: "Vecchia", snapshotJson: JSON.stringify(old) })
      .run();
    changePlan(db, current.id, "antonio", "Dopo", (p) => ({ ...p, intro: "nuova intro" }));

    const oldRev = listRevisions(db, current.id).find((r) => r.summary === "Vecchia")!;
    const restored = revertToRevision(db, current.id, oldRev.id, "antonio");
    expect(restored.title).toBe("Dublino vecchio");
    expect(restored.theme).toEqual(old.theme);
    expect(loadPlan(db, current.id)!.theme).toEqual(old.theme);

    // ...and the restore itself is undoable back to the themed plan.
    const undo = listRevisions(db, current.id)[0]!;
    expect(revertToRevision(db, current.id, undo.id, "antonio").theme).toEqual(current.theme);
  });
});
