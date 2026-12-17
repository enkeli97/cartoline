import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { upsertUser } from "../../../src/server/users.js";
import { changePlan, listRevisions } from "../../../src/server/trips/revisions.js";
import { loadTripDoc } from "../../../src/server/trips/diary.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { runImport } from "../../../scripts/import-dublino/main.js";

const LOGIN = { "Tailscale-User-Login": "antonio@example.com" };
const JSON_CT = { "Content-Type": "application/json" };
const T = "dublino-2026";
const NOTES = `/api/trips/${T}/notes`;
const note = JSON.stringify({ stopId: null, body: "ciao" });
let dir: string;
let db: Db;
let app: ReturnType<typeof createWebApp>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-csrf-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
  app = createWebApp(db, { env: {} });
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, headers: Record<string, string>, body?: string) =>
  app.request(path, { method: "POST", headers: { ...LOGIN, ...headers }, body });

/** A revision that can be restored (the creation one cannot). */
function restorePath(): string {
  changePlan(db, T, "antonio", "Titolo", (p) => ({ ...p, title: "Cambiato" }));
  return `/api/trips/${T}/revisions/${listRevisions(db, T)[0]!.id}/restore`;
}

describe("cross-site request protection", () => {
  it("rejects a text/plain note (a no-cors simple POST), even without Origin", async () => {
    const cases: Record<string, string>[] = [{ "Content-Type": "text/plain" }, { "Content-Type": "text/plain", Origin: "https://evil.example" }, {}];
    for (const headers of cases) {
      const res = await post(NOTES, headers, note);
      expect([403, 415]).toContain(res.status);
      expect(typeof (await res.json()).error).toBe("string");
    }
    expect(loadTripDoc(db, T)!.notes).toHaveLength(0);
  });

  it("rejects cross-origin writes by Origin or Sec-Fetch-Site, even with JSON", async () => {
    for (const headers of [
      { ...JSON_CT, Origin: "https://evil.example" },
      { ...JSON_CT, Origin: "null" },
      { ...JSON_CT, "Sec-Fetch-Site": "cross-site" },
      { ...JSON_CT, "Sec-Fetch-Site": "same-site" },
    ]) {
      const res = await post(NOTES, headers, note);
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe("Richiesta non consentita");
    }
    expect(loadTripDoc(db, T)!.notes).toHaveLength(0);
  });

  it("rejects a cross-origin restore (no body) and changes nothing", async () => {
    const path = restorePath();
    const before = listRevisions(db, T).length;
    const cases: Record<string, string>[] = [{ Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }];
    for (const headers of cases) {
      const res = await post(path, headers);
      expect(res.status).toBe(403);
    }
    expect(listRevisions(db, T)).toHaveLength(before);
    expect(loadPlan(db, T)!.title).toBe("Cambiato");
  });

  it("guards the other write methods too", async () => {
    const stopId = loadPlan(db, T)!.days[0]!.stops[0]!.id;
    const evil = { ...LOGIN, ...JSON_CT, Origin: "https://evil.example" };
    for (const [method, path, body] of [
      ["PUT", `/api/trips/${T}/checks/${stopId}`, JSON.stringify({ done: true })],
      ["PATCH", `/api/trips/${T}/stops/${stopId}`, JSON.stringify({ title: "x" })],
      ["DELETE", `/api/trips/${T}/stops/${stopId}`, undefined],
    ] as const) {
      expect((await app.request(path, { method, headers: evil, body })).status).toBe(403);
    }
    expect(loadPlan(db, T)!.days[0]!.stops[0]!.id).toBe(stopId);
  });

  it("still accepts same-origin JSON and clients without Origin (curl)", async () => {
    for (const headers of [
      { ...JSON_CT, Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" },
      { ...JSON_CT, "Sec-Fetch-Site": "none" },
      { "Content-Type": "application/json; charset=utf-8" },
    ]) {
      expect((await post(NOTES, headers, note)).status).toBe(201);
    }
    expect((await post(restorePath(), { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" })).status).toBe(200);
    expect((await post(restorePath(), {})).status).toBe(200);
  });

  it("leaves reads alone", async () => {
    const res = await app.request(`/api/trips/${T}`, { headers: { ...LOGIN, Origin: "https://evil.example" } });
    expect(res.status).toBe(200);
  });
});
