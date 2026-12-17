import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { TooBusyError } from "../../../src/server/errors.js";
import { registerOAuthRoutes } from "../../../src/server/oauth/routes.js";
import { upsertUser } from "../../../src/server/users.js";
import { userCredentials } from "../../../src/server/db/schema.js";

const verify = vi.hoisted(() => vi.fn());
vi.mock("../../../src/server/oauth/password.js", async (orig) => ({
  ...(await orig<typeof import("../../../src/server/oauth/password.js")>()),
  verifyPassword: verify,
}));

const PUB = "https://cartoline.example.ts.net";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const CHALLENGE = "a".repeat(43);
const FORM = { "content-type": "application/x-www-form-urlencoded" };

let dir: string;
let db: Db;
let app: Hono;
let limiters: ReturnType<typeof registerOAuthRoutes>["limiters"];
let rid: string;

beforeEach(async () => {
  verify.mockReset();
  verify.mockResolvedValue(false);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  dir = mkdtempSync(join(tmpdir(), "cartoline-busy-"));
  db = openDb(join(dir, "t.db"));
  upsertUser(db, { id: "antonio", name: "A", tailscaleLogin: "a@x" });
  db.insert(userCredentials).values({ userId: "antonio", passwordHash: "stored", updatedAt: "x" }).run();
  app = new Hono();
  limiters = registerOAuthRoutes(app, { db, config: { publicUrl: PUB, redirectUris: [REDIRECT] } }).limiters;
  const reg = await app.request(`${PUB}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [REDIRECT] }),
  });
  const { client_id } = (await reg.json()) as { client_id: string };
  const q = new URLSearchParams({
    response_type: "code", client_id, redirect_uri: REDIRECT, code_challenge: CHALLENGE, code_challenge_method: "S256",
  });
  const page = await (await app.request(`${PUB}/oauth/authorize?${q}`)).text();
  rid = page.match(/name="request_id" value="([^"]+)"/)![1]!;
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const login = (username: string, password: string, ip = "1.1.1.1") =>
  app.request(`${PUB}/oauth/authorize`, {
    method: "POST",
    headers: { ...FORM, "x-forwarded-for": ip },
    body: new URLSearchParams({ request_id: rid, username, password }).toString(),
  });

describe("login with a mocked hasher", () => {
  it("TooBusyError is a 429 with the lockout message", async () => {
    verify.mockRejectedValue(new TooBusyError("busy"));
    const r = await login("antonio", "x");
    expect(r.status).toBe(429);
    expect(await r.text()).toContain("Troppi tentativi. Riprova tra qualche minuto.");
  });

  it("a password over 200 characters is verified against null and is a failed login", async () => {
    verify.mockResolvedValue(true); // even a hasher that would accept it must not matter
    const r = await login("antonio", "p".repeat(201));
    expect(r.status).toBe(401);
    expect(verify).toHaveBeenCalledWith(expect.any(String), null);
  });

  it("an overlong username is verified against null", async () => {
    await login("a".repeat(65), "x");
    expect(verify).toHaveBeenCalledWith("x", null);
  });

  it("the global breaker and the IP lock answer before any hash runs", async () => {
    for (let i = 0; i < 50; i++) limiters.loginGlobal.hit("all");
    expect((await login("antonio", "x")).status).toBe(429);
    expect(verify).not.toHaveBeenCalled();
  });

  it("a per-user lock still runs one hash against null before answering 429", async () => {
    for (let i = 0; i < 10; i++) limiters.loginUser.hit("antonio");
    const r = await login("antonio", "x", "2.2.2.2");
    expect(r.status).toBe(429);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith("x", null);
    expect(limiters.loginIp.size).toBe(0); // the locked attempt did not count against the IP
  });
});
