import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../../../src/server/config.js";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { notes } from "../../../src/server/db/schema.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { createMcpApp } from "../../../src/server/mcp/http.js";
import { createGrant, registerClient, revokeUserGrants } from "../../../src/server/oauth/store.js";
import { runImport } from "../../../scripts/import-dublino/main.js";

const PUB = "https://home-server.tail1234.ts.net";
const RES = `${PUB}/mcp`;
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const CHALLENGE_HEADER = `Bearer resource_metadata="${PUB}/.well-known/oauth-protected-resource/mcp", scope="cartoline"`;
const INVALID_HEADER = `${CHALLENGE_HEADER}, error="invalid_token"`;
const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
const CFG: Config = {
  nodeEnv: "production",
  dbPath: "x",
  webListen: { path: "/run/cartoline/web.sock" },
  mcpPort: 3001,
  publicUrl: PUB,
  publicHost: "home-server.tail1234.ts.net",
  redirectUris: [REDIRECT],
};
const XFF = { "X-Forwarded-For": "203.0.113.7" };

let dir: string;
let db: Db;
let t: number;
let clientId: string;
let grantSeq = 0;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-mcp-auth-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
  t = Date.parse("2026-12-16T10:00:00Z");
  clientId = registerClient(db, { clientName: "Claude", redirectUris: [REDIRECT] }, [REDIRECT], new Date(t)).clientId;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const app = () => createMcpApp(db, { config: CFG, now: () => new Date(t) });
const token = (userId = "francesca", resource = RES) =>
  createGrant(db, { clientId, userId, resource, scope: "cartoline", id: `g${++grantSeq}` }, new Date(t)).accessToken;

let nextId = 1;
const rpcBody = (method: string, params: unknown = {}) => JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params });
const post = (a: ReturnType<typeof createMcpApp>, headers: Record<string, string> = {}, body = rpcBody("tools/list"), path = "/mcp") =>
  a.request(`${PUB}${path}`, { method: "POST", headers: { ...HEADERS, ...XFF, ...headers }, body });
const bearer = (tok: string) => ({ Authorization: `Bearer ${tok}` });

async function expect401(res: Response, header = CHALLENGE_HEADER) {
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toBe(header);
  expect(await res.json()).toEqual({ error: "Accesso non autorizzato" });
}

describe("bearer auth on /mcp", () => {
  it("no body read without bearer", async () => {
    let read = false;
    const body = new ReadableStream(
      {
        pull() {
          read = true;
          throw new Error("body must not be read");
        },
      },
      { highWaterMark: 0 },
    );
    const req = new Request(`${PUB}/mcp`, { method: "POST", headers: { ...HEADERS, ...XFF }, body, duplex: "half" } as RequestInit);
    await expect401(await app().request(req));
    expect(read).toBe(false);
  });

  it("expired token 401 with WWW-Authenticate", async () => {
    const tok = token();
    expect((await post(app(), bearer(tok))).status).toBe(200);
    t += 3601_000;
    await expect401(await post(app(), bearer(tok)), INVALID_HEADER);
  });

  it("token for other resource 401", async () => {
    await expect401(await post(app(), bearer(token("francesca", "https://other.example/mcp"))), INVALID_HEADER);
  });

  it("revoked grant 401", async () => {
    const tok = token();
    revokeUserGrants(db, "francesca", undefined, new Date(t));
    await expect401(await post(app(), bearer(tok)), INVALID_HEADER);
  });

  it("unknown, malformed and overlong tokens 401", async () => {
    for (const auth of ["Bearer nope", "Bearer ", "Basic abc", `Bearer ${"a".repeat(257)}`, "Bearer a b"]) {
      const res = await post(app(), { Authorization: auth });
      expect(res.status, auth).toBe(401);
      expect(res.headers.get("www-authenticate"), auth).toMatch(/^Bearer resource_metadata=/);
    }
  });

  it("scheme is case-insensitive", async () => {
    expect((await post(app(), { Authorization: `bearer ${token()}` })).status).toBe(200);
  });

  it("valid token → tools/call add_note writes author llm:francesca", async () => {
    const res = await post(
      app(),
      { ...bearer(token("francesca")), "Tailscale-User-Login": "antonio@example.com", "Tailscale-User-Name": "Antonio" },
      rpcBody("tools/call", { name: "add_note", arguments: { tripId: "dublino-2026", body: "Nota dal telefono" } }),
    );
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.result.isError).toBeFalsy();
    const { noteId } = JSON.parse(out.result.content[0].text);
    const row = db.select().from(notes).where(eq(notes.id, noteId)).get();
    expect(row?.author).toBe("llm:francesca");
  });

  it("tailscale headers ignored on public listener", async () => {
    const ts = { "Tailscale-User-Login": "antonio@example.com", "Tailscale-User-Name": "Antonio", "Tailscale-Funnel-Request": "?1" };
    await expect401(await post(app(), ts));
    // Even on loopback without x-forwarded-for (a tailnet caller hitting the funnel port).
    const res = await app().request("http://127.0.0.1:3001/mcp", { method: "POST", headers: { ...HEADERS, "Tailscale-User-Login": "antonio@example.com" }, body: rpcBody("tools/list") });
    await expect401(res);
  });

  it("query access_token ignored", async () => {
    const tok = token();
    const res = await app().request(`${PUB}/mcp?access_token=${tok}`, {
      method: "POST",
      headers: { ...HEADERS, ...XFF, Cookie: `access_token=${tok}` },
      body: rpcBody("tools/list"),
    });
    await expect401(res);
  });

  it("GET /api/trips and / on 3001 → 404", async () => {
    for (const path of ["/api/trips", "/", "/health", "/oauth/nope"]) {
      const res = await app().request(`${PUB}${path}`, { headers: { ...XFF, ...bearer(token()) } });
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: "Risorsa non trovata" });
    }
  });

  it("121st request in a minute → 429", async () => {
    const a = app();
    const tok = token();
    for (let i = 0; i < 120; i++) expect((await post(a, bearer(tok), "x")).status, `#${i + 1}`).toBe(400);
    const res = await post(a, bearer(tok), "x");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "Troppe richieste" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    // another grant is unaffected; the window resets after a minute
    expect((await post(a, bearer(token()), "x")).status).toBe(400);
    t += 60_001;
    expect((await post(a, bearer(tok), "x")).status).toBe(400);
  });

  it("writes are throttled per grant across requests: the 21st in a minute is refused, another grant is not", async () => {
    const a = app();
    const tokA = token("antonio");
    const tokB = token("antonio");
    const write = (tok: string, i: number) =>
      post(a, bearer(tok), rpcBody("tools/call", { name: "add_note", arguments: { tripId: "dublino-2026", body: `n${i}` } }));
    for (let i = 0; i < 20; i++) {
      const body = await (await write(tokA, i)).json();
      expect(body.result.isError, `#${i + 1}`).toBeFalsy();
    }
    const refused = await (await write(tokA, 20)).json();
    expect(refused.result.isError).toBe(true);
    expect(refused.result.content[0].text).toMatch(/^Troppe modifiche in poco tempo: riprova tra \d+ secondi\.$/);
    expect((await (await write(tokB, 0)).json()).result.isError).toBeFalsy();
    t += 61_000;
    expect((await (await write(tokA, 21)).json()).result.isError).toBeFalsy();
  });

  it("unauthenticated requests are throttled per client IP", async () => {
    const a = app();
    for (let i = 0; i < 60; i++) expect((await post(a, bearer("nope"))).status).toBe(401);
    const blocked = await post(a, bearer("nope"));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "Troppe richieste" });
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await post(a, {})).status).toBe(429);
    // another IP still gets the normal 401 challenge
    await expect401(await post(a, { ...bearer("nope"), "X-Forwarded-For": "198.51.100.1" }), INVALID_HEADER);
    t += 60_001;
    expect((await post(a, bearer("nope"))).status).toBe(401);
  });

  it("a valid token passes from an IP over the failure limit", async () => {
    const a = app();
    for (let i = 0; i < 61; i++) await post(a, bearer("nope"));
    expect((await post(a, bearer("nope"))).status).toBe(429);
    expect((await post(a, bearer(token()))).status).toBe(200);
    expect((await post(a, bearer("nope"))).status).toBe(429);
  });

  it("logs rate_limited once when an IP is throttled", async () => {
    const warn = vi.mocked(console.warn);
    const a = app();
    const limited = () => warn.mock.calls.map((c) => JSON.parse(c[0] as string)).filter((l) => l.event === "rate_limited");
    for (let i = 0; i < 60; i++) await post(a, bearer("nope"));
    expect(limited()).toEqual([]);
    await post(a, bearer("nope"));
    expect(limited()).toEqual([{ event: "rate_limited", ip: "203.0.113.7", reason: "mcp_auth" }]);
    for (let i = 0; i < 5; i++) await post(a, bearer("nope"));
    expect(limited()).toHaveLength(1);
  });

  it("errors answer a generic Italian message", async () => {
    const a = app();
    a.get("/boom", () => {
      throw new Error("SQLITE_CORRUPT /secret/path");
    });
    const res = await a.request(`${PUB}/boom`);
    expect(res.status).toBe(500);
    expect(await res.text()).toBe(JSON.stringify({ error: "Errore interno" }));
  });

  it("logs a request for the public host without x-forwarded-for, without secrets", async () => {
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const tok = token();
    await app().request(`${PUB}/mcp`, { method: "POST", headers: { ...HEADERS, ...bearer(tok) }, body: rpcBody("tools/list") });
    const lines = warn.mock.calls.map((c) => c[0] as string);
    expect(lines.map((l) => JSON.parse(l))).toContainEqual({ event: "proxy_header_missing", reason: "x-forwarded-for" });
    expect(lines.join("\n")).not.toContain(tok);
  });
});

describe("oauth routes on the public listener", () => {
  it("serves metadata and oauth endpoints on 3001", async () => {
    const a = app();
    for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]) {
      const res = await a.request(`${PUB}${path}`, { headers: XFF });
      expect(res.status, path).toBe(200);
    }
    const prm = await (await a.request(`${PUB}/.well-known/oauth-protected-resource/mcp`, { headers: XFF })).json();
    expect(prm.resource).toBe(RES);
    const reg = await a.request(`${PUB}/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...XFF },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
    });
    expect(reg.status).toBe(201);
  });

  it("host guard covers oauth routes", async () => {
    const res = await app().request("https://evil.test/.well-known/oauth-authorization-server");
    expect(res.status).toBe(403);
  });

  it("POST /oauth/authorize needs the public origin: Origin null is refused", async () => {
    const a = app();
    const send = (origin: string) =>
      a.request(`${PUB}/oauth/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin, ...XFF },
        body: "request_id=unknown",
      });
    expect((await send("null")).status).toBe(403);
    const ok = await send(PUB);
    expect(ok.status).toBe(400); // reached the handler: expired request page
    expect(await ok.text()).toContain("La richiesta è scaduta");
    expect((await post(a, { ...bearer(token()), Origin: "null" })).status).toBe(403);
  });

  it("no public URL: no oauth routes, plain 401", async () => {
    const a = createMcpApp(db, { config: { ...CFG, publicUrl: null, publicHost: null } });
    expect((await a.request("http://127.0.0.1:3001/.well-known/oauth-authorization-server")).status).toBe(404);
    const res = await a.request("http://127.0.0.1:3001/mcp", { method: "POST", headers: HEADERS, body: rpcBody("tools/list") });
    expect(res.status).toBe(401);
  });
});

describe("web listener", () => {
  it("/oauth/* and /.well-known/* are 404 on the web app", async () => {
    const staticDir = mkdtempSync(join(tmpdir(), "cartoline-web-"));
    try {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>Cartoline</title>");
      const web = createWebApp(db, { staticDir, env: { NODE_ENV: "production" } });
      for (const path of [
        "/oauth/authorize",
        "/oauth/token",
        "/oauth/register",
        "/.well-known/oauth-authorization-server",
        "/.well-known/oauth-protected-resource/mcp",
        "/mcp",
      ]) {
        for (const method of ["GET", "POST"]) {
          const res = await web.request(path, { method });
          expect(res.status, `${method} ${path}`).toBe(404);
        }
      }
    } finally {
      rmSync(staticDir, { recursive: true, force: true });
    }
  });
});
