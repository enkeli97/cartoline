import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { listTrips, loadPlan } from "../../src/server/trips/plan-store.js";
import { changePlan, createTrip, listRevisions, revertToRevision } from "../../src/server/trips/revisions.js";
import { SNAPSHOT_VERSION, upgradeSnapshot } from "../../src/server/trips/snapshot.js";
import { dublinToPlan, extractAppData } from "../../scripts/import-dublino/convert.js";
import { TripPlan } from "../../src/shared/trip.js";

let dir: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-snapshot-"));
  db = openDb(join(dir, "t.db"));
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const dublin = () => dublinToPlan(extractAppData(readFileSync("legacy/dublino_26_antonio_francesca.html", "utf8")));
const snapshots = () => db.$client.prepare("SELECT id, snapshot_json AS json FROM revisions ORDER BY id").all() as { id: number; json: string }[];

describe("upgradeSnapshot", () => {
  it("leaves a valid plan as it is", () => {
    const plan = dublin();
    expect(TripPlan.parse(upgradeSnapshot(plan))).toEqual(plan);
  });

  it("drops only the bad URLs and cuts only a too long eyebrow", () => {
    const plan = dublin();
    const good = plan.days[1]!.gmapsUrl;
    plan.days[0]!.gmapsUrl = "javascript:alert(1)";
    plan.days[2]!.gmapsUrl = `https://example.com/${"a".repeat(2000)}`;
    plan.theme.eyebrow = "è".repeat(201);
    const up = TripPlan.parse(upgradeSnapshot(plan));
    expect(good).toMatch(/^https:/);
    expect(up.days.map((d) => d.gmapsUrl)).toEqual([null, good, null]);
    expect(up.theme).toEqual({ ...plan.theme, eyebrow: "è".repeat(200) });
  });

  it("never cuts an emoji of the eyebrow in half", () => {
    const plan = dublin();
    plan.theme.eyebrow = `${"a".repeat(199)}🍀`;
    expect(TripPlan.parse(upgradeSnapshot(plan)).theme.eyebrow).toBe("a".repeat(199));
  });

  it("cleans a bad value whatever version the snapshot claims", () => {
    const plan = dublin();
    plan.days[0]!.gmapsUrl = "javascript:alert(1)";
    expect(TripPlan.parse(upgradeSnapshot({ schemaVersion: SNAPSHOT_VERSION, ...plan })).days[0]!.gmapsUrl).toBeNull();
  });

  it("passes values of the wrong shape on, for TripPlan to refuse", () => {
    for (const raw of [null, 1, "x", [], {}, { days: 1, theme: 1 }, { days: [null, 1], theme: null }]) {
      expect(TripPlan.safeParse(upgradeSnapshot(raw)).success).toBe(false);
    }
  });
});

describe("old values already in the database", () => {
  it("an old snapshot with a javascript: URL restores without it", () => {
    const plan = dublin();
    createTrip(db, "antonio", "Import", plan);
    changePlan(db, plan.id, "antonio", "Vecchia", (p) => ({ ...p, title: "Dopo" }));
    const rev = listRevisions(db, plan.id).find((r) => r.summary === "Vecchia")!;
    // As written before snapshots had a version.
    const old = { ...plan, days: plan.days.map((d, i) => (i === 0 ? { ...d, gmapsUrl: "javascript:alert(1)" } : d)) };
    db.$client.prepare("UPDATE revisions SET snapshot_json = ? WHERE id = ?").run(JSON.stringify(old), rev.id);

    const restored = revertToRevision(db, plan.id, rev.id, "antonio");
    expect(restored.title).toBe(plan.title);
    expect(restored.days.map((d) => d.gmapsUrl)).toEqual([null, plan.days[1]!.gmapsUrl, plan.days[2]!.gmapsUrl]);
    expect(db.$client.prepare("SELECT count(*) AS n FROM days WHERE gmaps_url LIKE 'javascript:%'").get()).toEqual({ n: 0 });
  });

  it("a trip with old values in its rows still opens, lists and changes", () => {
    const plan = dublin();
    createTrip(db, "antonio", "Import", plan);
    const eyebrow = "a".repeat(300);
    db.$client.prepare("UPDATE days SET gmaps_url = 'javascript:alert(1)' WHERE position = 0").run();
    db.$client.prepare("UPDATE trips SET theme_json = ?").run(JSON.stringify({ ...plan.theme, eyebrow }));

    const loaded = loadPlan(db, plan.id)!;
    expect(loaded.days[0]!.gmapsUrl).toBeNull();
    expect(listTrips(db)[0]!.theme).toEqual({ ...plan.theme, eyebrow: "a".repeat(200) });
    expect(listTrips(db)[0]!.theme).toEqual(loaded.theme);

    changePlan(db, plan.id, "antonio", "Titolo", (p) => ({ ...p, title: "Nuovo" }));
    expect(snapshots().at(-1)!.json).not.toContain("javascript:");
  });

  it("new snapshots carry the version, and the plan does not", () => {
    const plan = dublin();
    createTrip(db, "antonio", "Import", plan);
    changePlan(db, plan.id, "antonio", "Titolo", (p) => ({ ...p, title: "Nuovo" }));
    const last = snapshots().at(-1)!;
    expect(JSON.parse(last.json)).toEqual({ schemaVersion: SNAPSHOT_VERSION, ...plan });
    expect(revertToRevision(db, plan.id, last.id, "antonio")).toEqual(plan);
  });

  it("a write with a bad URL is refused and stores nothing", () => {
    const plan = dublin();
    createTrip(db, "antonio", "Import", plan);
    expect(() =>
      changePlan(db, plan.id, "antonio", "Male", (p) => ({ ...p, days: p.days.map((d) => ({ ...d, gmapsUrl: "javascript:alert(1)" })) })),
    ).toThrow(/http\(s\)/);
    expect(loadPlan(db, plan.id)).toEqual(plan);
    expect(snapshots()).toHaveLength(1);
  });
});
