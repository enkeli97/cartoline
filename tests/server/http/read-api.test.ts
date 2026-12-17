import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { upsertUser } from "../../../src/server/users.js";
import { changePlan } from "../../../src/server/trips/revisions.js";
import { runImport } from "../../../scripts/import-dublino/main.js";

const H = { "Tailscale-User-Login": "antonio@example.com" };
let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-read-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("read api", () => {
  it("lists trips", async () => {
    const res = await createWebApp(db, { env: {} }).request("/api/trips", { headers: H });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.map((t: { id: string }) => t.id)).toContain("dublino-2026");
  });

  it("returns the trip doc", async () => {
    const res = await createWebApp(db, { env: {} }).request("/api/trips/dublino-2026", { headers: H });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.days).toHaveLength(3);
    expect(Array.isArray(body.checks)).toBe(true);
    expect(Array.isArray(body.notes)).toBe(true);
  });

  it("404 for unknown trip, in Italian", async () => {
    const app = createWebApp(db, { env: {} });
    for (const p of ["/api/trips/nope", "/api/trips/nope/revisions"]) {
      const res = await app.request(p, { headers: H });
      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("Viaggio non trovato");
    }
  });

  it("revisions newest first", async () => {
    changePlan(db, "dublino-2026", "antonio", "Seconda", (p) => ({ ...p, title: `${p.title}!` }));
    const res = await createWebApp(db, { env: {} }).request("/api/trips/dublino-2026/revisions", { headers: H });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(2);
    const ids = body.map((r: { id: number }) => r.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
  });
});
