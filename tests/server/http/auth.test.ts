import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { API_ROUTES } from "../../../src/server/http/api.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { upsertUser } from "../../../src/server/users.js";

const files: string[] = [];
const open: Db[] = [];

function fresh(): Db {
  const p = join(tmpdir(), `cartoline-${randomUUID()}.db`);
  files.push(p);
  const db = openDb(p);
  open.push(db);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) closeDb(db);
  for (const f of files.splice(0)) for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
});

describe("http auth", () => {
  it("health is open", async () => {
    const app = createWebApp(fresh(), { env: {} });
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("me returns the mapped user", async () => {
    const app = createWebApp(fresh(), { env: {} });
    const res = await app.request("/api/me", { headers: { "Tailscale-User-Login": "antonio@example.com" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "antonio", name: "Antonio" });
  });

  it("rejects missing and unknown logins on every api route", async () => {
    const app = createWebApp(fresh(), { env: {} });
    expect(API_ROUTES.length).toBeGreaterThan(0);
    for (const r of API_ROUTES) {
      for (const headers of <Record<string, string>[]>[{}, { "Tailscale-User-Login": "stranger@example.com" }, { "Tailscale-User-Login": "ANTONIO@example.com" }]) {
        const res = await app.request(r.path, { method: r.method, headers });
        expect(res.status, `${r.method} ${r.path}`).toBe(401);
        expect(typeof (await res.json()).error).toBe("string");
      }
    }
  });

  it("dev user works outside production", async () => {
    const app = createWebApp(fresh(), { env: { CARTOLINE_DEV_USER: "antonio" } });
    const res = await app.request("/api/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "antonio", name: "Antonio" });
  });

  it("dev user refused with x-forwarded-for", async () => {
    const app = createWebApp(fresh(), { env: { CARTOLINE_DEV_USER: "antonio" } });
    expect((await app.request("/api/me", { headers: { "X-Forwarded-For": "1.2.3.4" } })).status).toBe(401);
  });

  it("config drives the dev user", async () => {
    const dev = createWebApp(fresh(), { config: { nodeEnv: "development", devUser: "antonio" } });
    expect((await dev.request("/api/me")).status).toBe(200);
    const prod = createWebApp(fresh(), { config: { nodeEnv: "production", devUser: "antonio" } });
    expect((await prod.request("/api/me")).status).toBe(401);
  });

  it("dev user ignored in production", async () => {
    const app = createWebApp(fresh(), { env: { NODE_ENV: "production", CARTOLINE_DEV_USER: "antonio" } });
    const res = await app.request("/api/me");
    expect(res.status).toBe(401);
  });

  it("ZodError maps to 400 with Italian message", async () => {
    const app = createWebApp(fresh(), { env: {} });
    app.get("/boom", () => {
      z.string().parse(1);
      return new Response("x");
    });
    const res = await app.request("/boom");
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Richiesta non valida");
    expect(Array.isArray(body.issues)).toBe(true);
  });
});
