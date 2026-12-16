import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../../../src/server/db/index.js";
import { createWebApp } from "../../../src/server/http/app.js";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "viaggi-static-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Viaggi</title>");
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  const db = openDb(":memory:");
  return createWebApp(db, { staticDir: dir, env: { NODE_ENV: "production" } });
}

describe("static serving", () => {
  it("serves index.html for / and unknown paths", async () => {
    const app = setup();
    for (const p of ["/", "/qualcosa", "/trip/x"]) {
      const res = await app.request(p);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>Viaggi</title>");
    }
  });
  it("serves real files", async () => {
    const res = await setup().request("/assets/app.js");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("console.log(1)");
  });
  it("keeps /api and /health out of the fallback", async () => {
    const app = setup();
    const api = await app.request("/api/nope");
    expect(api.status).toBe(401); // auth runs first, still JSON
    expect(api.headers.get("content-type")).toContain("application/json");
    expect((await app.request("/health")).status).toBe(200);
    const api404 = await app.request("/api/nope", { headers: { "Tailscale-User-Login": "x" } });
    expect(api404.headers.get("content-type")).toContain("application/json");
  });
  it("does not fall back for non-GET or path traversal", async () => {
    const app = setup();
    expect((await app.request("/qualcosa", { method: "POST" })).status).toBe(404);
    const t = await app.request("/..%2f..%2fetc/passwd");
    expect(await t.text()).not.toContain("root:");
  });
});
