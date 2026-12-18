import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  OAuthMetadataSchema,
  OAuthProtectedResourceMetadataSchema,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import * as schema from "../../../src/server/db/schema.js";
import { setPassword } from "../../../src/server/oauth/password.js";
import { registerOAuthRoutes } from "../../../src/server/oauth/routes.js";
import { upsertUser } from "../../../src/server/users.js";

const PUB = "https://cartoline.example.ts.net";
const RES = `${PUB}/mcp`;
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const REDIRECT2 = "https://claude.com/api/mcp/auth_callback";
const PASS = "correct horse battery";
const VERIFIER = "v".repeat(43);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const FORM = { "content-type": "application/x-www-form-urlencoded" };

let dir: string;
let db: Db;
let app: Hono;
let limiters: ReturnType<typeof registerOAuthRoutes>["limiters"];
let t: number;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-flow-"));
  db = openDb(join(dir, "t.db"));
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "a@x" });
  upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "f@x" });
  await setPassword(db, "antonio", PASS);
  await setPassword(db, "francesca", PASS);
  t = Date.parse("2026-12-16T10:00:00Z");
  app = new Hono();
  limiters = registerOAuthRoutes(app, {
    db,
    config: { publicUrl: PUB, redirectUris: [REDIRECT, REDIRECT2] },
    now: () => new Date(t),
  }).limiters;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: BodyInit, headers: Record<string, string>) =>
  app.request(`${PUB}${path}`, { method: "POST", body, headers });
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

async function register(headers: Record<string, string> = {}, over: Record<string, unknown> = {}) {
  return post(
    "/oauth/register",
    JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", ...over }),
    { "content-type": "application/json", ...headers },
  );
}
async function newClient(headers: Record<string, string> = {}) {
  const r = await register(headers);
  expect(r.status).toBe(201);
  return ((await r.json()) as { client_id: string }).client_id;
}
const authQuery = (clientId: string, over: Record<string, string | null> = {}) => {
  const q: Record<string, string | null> = {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "st ate&x=1",
    resource: RES,
    ...over,
  };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== null) p.set(k, v);
  return `${PUB}/oauth/authorize?${p}`;
};
async function openLogin(clientId: string, ip?: string) {
  const r = await app.request(authQuery(clientId), ip ? { headers: { "x-forwarded-for": ip } } : undefined);
  expect(r.status).toBe(200);
  const html = await r.text();
  return html.match(/name="request_id" value="([^"]+)"/)![1]!;
}
const login = (requestId: string, username: string, password: string, ip?: string) =>
  post("/oauth/authorize", form({ request_id: requestId, username, password }), {
    ...FORM,
    ...(ip ? { "x-forwarded-for": ip } : {}),
  });
async function fullCode(clientId: string) {
  const rid = await openLogin(clientId);
  const r = await login(rid, "antonio", PASS);
  expect(r.status).toBe(302);
  return new URL(r.headers.get("location")!);
}
const token = (o: Record<string, string>) => post("/oauth/token", form(o), FORM);

describe("metadata", () => {
  it("validates with the SDK schemas and is not advertising client id metadata documents", async () => {
    const prm = await (await app.request(`${PUB}/.well-known/oauth-protected-resource/mcp`)).json();
    const prm2 = await (await app.request(`${PUB}/.well-known/oauth-protected-resource`)).json();
    expect(OAuthProtectedResourceMetadataSchema.parse(prm).resource).toBe(RES);
    expect(prm2).toEqual(prm);
    const as = await app.request(`${PUB}/.well-known/oauth-authorization-server`);
    expect(as.headers.get("cache-control")).toBe("no-store");
    const body = (await as.json()) as Record<string, unknown>;
    const parsed = OAuthMetadataSchema.parse(body);
    expect(parsed.issuer).toBe(PUB);
    expect(parsed.code_challenge_methods_supported).toEqual(["S256"]);
    expect(body.client_id_metadata_document_supported).toBeUndefined();
  });
});

describe("full flow", () => {
  it("register, authorize, token, refresh with PKCE S256", async () => {
    const clientId = await newClient();
    const loc = await fullCode(clientId);
    expect(`${loc.origin}${loc.pathname}`).toBe(REDIRECT);
    expect(loc.searchParams.get("state")).toBe("st ate&x=1");
    const code = loc.searchParams.get("code")!;
    const tr = await token({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: VERIFIER });
    expect(tr.status).toBe(200);
    expect(tr.headers.get("cache-control")).toBe("no-store");
    const tok = (await tr.json()) as Record<string, unknown>;
    expect(tok).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "cartoline" });
    const rr = await token({ grant_type: "refresh_token", client_id: clientId, refresh_token: tok.refresh_token as string });
    expect(rr.status).toBe(200);
    const next = (await rr.json()) as Record<string, string>;
    expect(next.refresh_token).not.toBe(tok.refresh_token);
  });

  it("a code cannot be used twice or with another verifier", async () => {
    const clientId = await newClient();
    const code = (await fullCode(clientId)).searchParams.get("code")!;
    const bad = await token({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: "w".repeat(43) });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid_grant");
    const again = await token({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: VERIFIER });
    expect(again.status).toBe(400);
  });

  it("token endpoint rejects a JSON body and an oversized form", async () => {
    const clientId = await newClient();
    const j = await post("/oauth/token", JSON.stringify({ grant_type: "refresh_token", client_id: clientId }), { "content-type": "application/json" });
    expect(j.status).toBe(400);
    const big = await post("/oauth/token", form({ grant_type: "x", client_id: clientId, pad: "a".repeat(9000) }), FORM);
    expect(big.status).toBe(413);
  });

  it("resource mismatch is invalid_target at authorize and token; omitted resource is canonical", async () => {
    const clientId = await newClient();
    const r = await app.request(authQuery(clientId, { resource: "https://other.example/mcp" }));
    expect(r.status).toBe(302);
    expect(new URL(r.headers.get("location")!).searchParams.get("error")).toBe("invalid_target");
    const t1 = await token({ grant_type: "refresh_token", client_id: clientId, refresh_token: "x", resource: "https://other.example/mcp" });
    expect(((await t1.json()) as { error: string }).error).toBe("invalid_target");
    // omitted resource at authorize works and the grant is canonical
    const rid = await (async () => {
      const page = await app.request(authQuery(clientId, { resource: null }));
      expect(page.status).toBe(200);
      return (await page.text()).match(/name="request_id" value="([^"]+)"/)![1]!;
    })();
    expect((await login(rid, "antonio", PASS)).status).toBe(302);
    expect(db.select().from(schema.oauthCodes).all()[0]!.resource).toBe(RES);
  });
});

describe("authorize validation", () => {
  it("plain and missing challenge are rejected by redirect with state", async () => {
    const clientId = await newClient();
    for (const over of [{ code_challenge_method: "plain" }, { code_challenge: null }, { code_challenge: "short" }, { code_challenge_method: null }] as Record<string, string | null>[]) {
      const r = await app.request(authQuery(clientId, over));
      expect(r.status, JSON.stringify(over)).toBe(302);
      const u = new URL(r.headers.get("location")!);
      expect(u.searchParams.get("error")).toBe("invalid_request");
      expect(u.searchParams.get("state")).toBe("st ate&x=1");
    }
  });

  it("unknown client or unregistered redirect gives an Italian error page, no redirect", async () => {
    const clientId = await newClient();
    for (const url of [authQuery("nope"), authQuery(clientId, { redirect_uri: "https://evil.example/cb" })]) {
      const r = await app.request(url);
      expect(r.status).toBe(400);
      expect(r.headers.get("content-security-policy")).toMatch(/^default-src 'none'; .*frame-ancestors 'none'$/);
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("location")).toBeNull();
      expect(await r.text()).toContain("Richiesta non valida");
    }
  });

  it("response_type other than code redirects with an error", async () => {
    const clientId = await newClient();
    const r = await app.request(authQuery(clientId, { response_type: "token" }));
    expect(new URL(r.headers.get("location")!).searchParams.get("error")).toBe("unsupported_response_type");
  });

  it("redirect outside the allowlist is refused in DCR, and in token even if stored", async () => {
    const r = await register({}, { redirect_uris: ["https://evil.example/cb"] });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toBe("invalid_redirect_uri");
    // client stored with a URI that the (later narrowed) allowlist no longer has
    const clientId = await newClient();
    const narrow = new Hono();
    registerOAuthRoutes(narrow, { db, config: { publicUrl: PUB, redirectUris: ["https://claude.ai/other"] }, now: () => new Date(t) });
    const a = await narrow.request(authQuery(clientId));
    expect(a.status).toBe(400);
    const tk = await narrow.request(`${PUB}/oauth/token`, {
      method: "POST",
      headers: FORM,
      body: form({ grant_type: "authorization_code", client_id: clientId, code: "c", redirect_uri: REDIRECT, code_verifier: VERIFIER }),
    });
    expect(tk.status).toBe(400);
  });
});

describe("DCR", () => {
  it("rejects non-none auth method, bad json and oversize", async () => {
    expect((await register({ "x-forwarded-for": "1.0.0.1" }, { token_endpoint_auth_method: "client_secret_basic" })).status).toBe(400);
    expect((await post("/oauth/register", "{", { "content-type": "application/json", "x-forwarded-for": "1.0.0.2" })).status).toBe(400);
    expect((await register({ "x-forwarded-for": "1.0.0.3" }, { client_name: "x".repeat(101) })).status).toBe(400);
    const big = await post("/oauth/register", JSON.stringify({ redirect_uris: [REDIRECT], pad: "a".repeat(17000) }), { "content-type": "application/json", "x-forwarded-for": "1.0.0.4" });
    expect(big.status).toBe(413);
  });

  it("a DCR flood from one IP writes one rate_limited line a minute, with the suppressed count", async () => {
    const lines = () =>
      warn.mock.calls.map((c: unknown[]) => JSON.parse(String(c[0]))).filter((l: { event: string }) => l.event === "rate_limited");
    for (let i = 0; i < 13; i++) await register({ "x-forwarded-for": "1.1.1.1" });
    expect(lines()).toEqual([{ event: "rate_limited", ip: "1.1.1.1", reason: "dcr" }]);
    t += 60_000;
    await register({ "x-forwarded-for": "1.1.1.1" });
    expect(lines()).toEqual([
      { event: "rate_limited", ip: "1.1.1.1", reason: "dcr" },
      { event: "rate_limited", ip: "1.1.1.1", reason: "dcr", suppressed: 9 },
    ]);
  });

  it("limits to 3 per hour per client IP, other IP unaffected, window recovers", async () => {
    for (let i = 0; i < 3; i++) expect((await register({ "x-forwarded-for": "1.1.1.1" })).status).toBe(201);
    const r = await register({ "x-forwarded-for": "1.1.1.1" });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
    expect((await register({ "x-forwarded-for": "2.2.2.2" })).status).toBe(201);
    t += 3600_000 + 1000;
    expect((await register({ "x-forwarded-for": "1.1.1.1" })).status).toBe(201);
  });

  it("at the 20-client cap evicts the oldest idle client instead of refusing", async () => {
    const first = await newClient({ "x-forwarded-for": "9.0.0.0" });
    for (let i = 1; i < 20; i++) {
      t += 1000;
      db.insert(schema.oauthClients).values({ clientId: `c${i}`, clientName: "x", redirectUrisJson: "[]", createdAt: new Date(t).toISOString() }).run();
    }
    t += 11 * 60_000;
    expect((await register({ "x-forwarded-for": "9.0.0.1" })).status).toBe(201);
    expect(db.select().from(schema.oauthClients).all()).toHaveLength(20);
    expect(db.select().from(schema.oauthClients).all().some((c) => c.clientId === first)).toBe(false);
  });
});

describe("login", () => {
  it("wrong password shows the form again in Italian", async () => {
    const rid = await openLogin(await newClient());
    const r = await login(rid, "antonio", "nope");
    expect(r.status).toBe(401);
    expect(await r.text()).toContain("Nome utente o password non corretti.");
    // request is still usable
    expect((await login(rid, "antonio", PASS)).status).toBe(302);
  });

  it("login lockout: 5 wrong from one IP, 6th with the right password blocked, other IP ok", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 5; i++) expect((await login(rid, "antonio", "bad", "3.3.3.3")).status).toBe(401);
    const blocked = await login(rid, "antonio", PASS, "3.3.3.3");
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toContain("Troppi tentativi. Riprova tra qualche minuto.");
    expect((await login(rid, "francesca", PASS, "3.3.3.3")).status).toBe(429);
    expect((await login(rid, "antonio", PASS, "4.4.4.4")).status).toBe(302);
  });

  it("recovers after 15 minutes", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 5; i++) await login(rid, "antonio", "bad", "3.3.3.3");
    t += 15 * 60_000 + 1000;
    const fresh = await openLogin(await newClient({ "x-forwarded-for": "3.3.3.4" }));
    expect((await login(fresh, "antonio", PASS, "3.3.3.3")).status).toBe(302);
  });

  it("10 failures across IPs lock the user", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 10; i++) expect((await login(rid, "antonio", "bad", `5.5.5.${i}`)).status).toBe(401);
    expect((await login(rid, "antonio", PASS, "6.6.6.6")).status).toBe(429);
    expect((await login(rid, "francesca", PASS, "6.6.6.6")).status).toBe(302);
  });

  it("unknown usernames only count against the IP and create no per-user entries", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 4; i++) await login(rid, `ghost${i}`, "bad", "7.7.7.7");
    expect(limiters.loginUser.size).toBe(0);
    expect(limiters.loginIp.size).toBe(1);
  });

  it("overlong username or password is a failed login", async () => {
    const rid = await openLogin(await newClient());
    expect((await login(rid, "a".repeat(65), PASS)).status).toBe(401);
    expect((await login(rid, "antonio", "p".repeat(201))).status).toBe(401);
    expect(limiters.loginUser.size).toBe(1);
  });

  it("GET authorize does not touch the client: 20 GET-only clients stay evictable, one with a recent code does not", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      t += 1000;
      const id = `c${i}`;
      ids.push(id);
      db.insert(schema.oauthClients).values({ clientId: id, clientName: "x", redirectUrisJson: JSON.stringify([REDIRECT]), createdAt: new Date(t).toISOString() }).run();
    }
    t += 11 * 60_000;
    for (const id of ids) expect((await app.request(authQuery(id), { headers: { "x-forwarded-for": `20.0.0.${ids.indexOf(id)}` } })).status).toBe(200);
    expect(db.select().from(schema.oauthClients).all().every((c) => c.lastUsedAt === null)).toBe(true);
    // c0 completes a login (code issued now): protected; c1 is the oldest idle one and goes
    const rid = (await (await app.request(authQuery("c0"), { headers: { "x-forwarded-for": "20.1.0.1" } })).text()).match(/name="request_id" value="([^"]+)"/)![1]!;
    expect((await login(rid, "antonio", PASS, "20.1.0.1")).status).toBe(302);
    expect((await register({ "x-forwarded-for": "20.2.0.1" })).status).toBe(201);
    const left = db.select().from(schema.oauthClients).all().map((c) => c.clientId);
    expect(left).toContain("c0");
    expect(left).not.toContain("c1");
  });

  it("rejects non-form bodies and oversized forms", async () => {
    const rid = await openLogin(await newClient());
    const j = await post("/oauth/authorize", JSON.stringify({ request_id: rid }), { "content-type": "application/json" });
    expect(j.status).toBe(400);
    const big = await post("/oauth/authorize", form({ request_id: rid, username: "a", password: "b".repeat(9000) }), FORM);
    expect(big.status).toBe(413);
  });

  it("pending request expires after 10 minutes and unknown ids are refused", async () => {
    const rid = await openLogin(await newClient());
    t += 10 * 60_000 + 1000;
    const r = await login(rid, "antonio", PASS);
    expect(r.status).toBe(400);
    expect(await r.text()).toContain("scaduta");
    expect((await login("nope", "antonio", PASS)).status).toBe(400);
  });

  it("a successful login consumes the pending request", async () => {
    const rid = await openLogin(await newClient());
    expect((await login(rid, "antonio", PASS)).status).toBe(302);
    expect((await login(rid, "antonio", PASS)).status).toBe(400);
  });

  it("at 100 pending requests a new GET is refused with 429 and nobody else is evicted", async () => {
    const clientId = await newClient();
    const first = await openLogin(clientId, "10.0.0.1");
    for (let i = 1; i < 100; i++) await openLogin(clientId, `10.1.${i}.1`);
    const r = await app.request(authQuery(clientId), { headers: { "x-forwarded-for": "10.9.9.9" } });
    expect(r.status).toBe(429);
    expect(await r.text()).toContain("Troppe richieste di accesso in corso. Riprova tra qualche minuto.");
    expect((await login(first, "antonio", PASS, "10.8.8.8")).status).toBe(302);
  });

  it("the global breaker logs once when it trips and stays silent while tripped", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 49; i++) limiters.loginGlobal.hit("all");
    const globals = () => warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('"reason":"global"')).length;
    expect((await login(rid, "antonio", "bad", "21.0.0.1")).status).toBe(401); // 50th failure trips it
    expect(globals()).toBe(1);
    for (let i = 0; i < 3; i++) expect((await login(rid, "antonio", PASS, `21.0.0.${i + 2}`)).status).toBe(429);
    expect(globals()).toBe(1);
  });

  it("GET authorize is limited to 20 per 10 minutes per IP", async () => {
    const clientId = await newClient();
    const get = (ip: string) => app.request(authQuery(clientId), { headers: { "x-forwarded-for": ip } });
    for (let i = 0; i < 20; i++) expect((await get("11.0.0.1")).status).toBe(200);
    const r = await get("11.0.0.1");
    expect(r.status).toBe(429);
    expect(await r.text()).toContain("Troppi tentativi");
    expect((await get("11.0.0.2")).status).toBe(200);
    t += 10 * 60_000 + 1000;
    expect((await get("11.0.0.1")).status).toBe(200);
  });

  it("at most 5 pending requests per IP: the 6th evicts that IP's oldest, never another IP's", async () => {
    const clientId = await newClient();
    const other = await openLogin(clientId, "12.0.0.2");
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await openLogin(clientId, "12.0.0.1"));
    expect((await login(ids[0]!, "antonio", "bad", "12.0.0.9")).status).toBe(400);
    expect((await login(ids[1]!, "antonio", "bad", "12.0.0.9")).status).toBe(401);
    expect((await login(other, "antonio", PASS, "12.0.0.9")).status).toBe(302);
  });

  it("IPv6 addresses of one /64 and IPv4-mapped forms share a bucket", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 1; i <= 5; i++) expect((await login(rid, "antonio", "bad", `2001:db8:1:2::${i}`)).status).toBe(401);
    expect((await login(rid, "antonio", PASS, "2001:db8:1:2:ffff::99")).status).toBe(429);
    expect((await login(rid, "antonio", PASS, "2001:db8:1:3::1")).status).toBe(302);
    const rid2 = await openLogin(await newClient({ "x-forwarded-for": "13.0.0.1" }), "13.0.0.2");
    for (let i = 0; i < 3; i++) await login(rid2, "francesca", "bad", "13.0.0.3");
    for (let i = 0; i < 2; i++) await login(rid2, "francesca", "bad", "::ffff:13.0.0.3");
    expect((await login(rid2, "francesca", PASS, "13.0.0.3")).status).toBe(429);
  });

  it("a global breaker (50 failures / 15 min) blocks every IP and user", async () => {
    const rid = await openLogin(await newClient());
    for (let i = 0; i < 50; i++) limiters.loginGlobal.hit("all");
    const r = await login(rid, "antonio", PASS, "14.0.0.1");
    expect(r.status).toBe(429);
    expect(await r.text()).toContain("Troppi tentativi");
    t += 15 * 60_000 + 1000;
    expect((await login(rid, "antonio", PASS, "14.0.0.1")).status).toBe(400); // pending expired, but not 429
  });

  it("failures feed the global breaker, a success does not count anywhere", async () => {
    const rid = await openLogin(await newClient());
    await login(rid, "antonio", "bad", "15.0.0.1");
    expect(limiters.loginGlobal.size).toBe(1);
    expect((await login(rid, "antonio", PASS, "15.0.0.2")).status).toBe(302);
    expect(limiters.loginIp.size).toBe(1); // only the failing IP; the success was undone
    expect(limiters.loginUser.size).toBe(1);
  });

  it("a successful login is not counted against the IP limit", async () => {
    const clientId = await newClient();
    const rid = await openLogin(clientId);
    for (let i = 0; i < 4; i++) await login(rid, "antonio", "bad", "16.0.0.1");
    const ok = await openLogin(clientId);
    expect((await login(ok, "antonio", PASS, "16.0.0.1")).status).toBe(302);
    expect((await login(rid, "antonio", "bad", "16.0.0.1")).status).toBe(401); // 5th failure, still allowed
    expect((await login(rid, "antonio", "bad", "16.0.0.1")).status).toBe(429);
  });

  it("a locked attempt neither counts nor extends the window", async () => {
    const clientId = await newClient();
    const rid = await openLogin(clientId);
    for (let i = 0; i < 5; i++) await login(rid, "antonio", "bad", "17.0.0.1");
    t += 14 * 60_000;
    const late = await openLogin(clientId);
    expect((await login(late, "antonio", PASS, "17.0.0.1")).status).toBe(429);
    t += 60_000 + 1000;
    const fresh = await openLogin(clientId);
    expect((await login(fresh, "antonio", PASS, "17.0.0.1")).status).toBe(302);
  });
});

describe("token error paths", () => {
  it("answers with status, RFC error and an Italian description", async () => {
    const clientId = await newClient();
    const ok = { client_id: clientId };
    const cases: Array<[string, string, Record<string, string>, Record<string, string>, number, string]> = [
      ["no code", "x", { ...ok, grant_type: "authorization_code", redirect_uri: REDIRECT, code_verifier: VERIFIER }, FORM, 400, "invalid_request"],
      ["no verifier", "x", { ...ok, grant_type: "authorization_code", code: "c", redirect_uri: REDIRECT }, FORM, 400, "invalid_request"],
      ["no redirect_uri", "x", { ...ok, grant_type: "authorization_code", code: "c", code_verifier: VERIFIER }, FORM, 400, "invalid_request"],
      ["no refresh_token", "x", { ...ok, grant_type: "refresh_token" }, FORM, 400, "invalid_request"],
      ["unknown grant_type", "x", { ...ok, grant_type: "password" }, FORM, 400, "unsupported_grant_type"],
      ["missing client_id", "x", { grant_type: "refresh_token", refresh_token: "r" }, FORM, 400, "invalid_request"],
      ["unknown client_id", "x", { grant_type: "refresh_token", refresh_token: "r", client_id: "nope" }, FORM, 401, "invalid_client"],
      ["bad refresh token", "x", { ...ok, grant_type: "refresh_token", refresh_token: "r" }, FORM, 400, "invalid_grant"],
      ["wrong content type", "x", { ...ok, grant_type: "refresh_token" }, { "content-type": "text/plain" }, 400, "invalid_request"],
      ["oversize", "x", { ...ok, grant_type: "x", pad: "a".repeat(9000) }, FORM, 413, "invalid_request"],
    ];
    for (const [name, , body, headers, status, error] of cases) {
      const r = await post("/oauth/token", form(body), headers);
      const j = (await r.json()) as { error: string; error_description: string };
      expect(r.status, name).toBe(status);
      expect(j.error, name).toBe(error);
      expect(j.error_description.length, name).toBeGreaterThan(3);
      expect(j.error_description, name).not.toBe(j.error); // a sentence, not just the RFC code
      expect(r.headers.get("cache-control"), name).toBe("no-store");
    }
  });

  it("an unexpected error is a generic Italian server_error 500", async () => {
    const clientId = await newClient();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.$client.exec("DROP TABLE oauth_tokens");
    const r = await token({ grant_type: "refresh_token", client_id: clientId, refresh_token: "r" });
    expect(r.status).toBe(500);
    const j = (await r.json()) as { error: string; error_description: string };
    expect(j.error).toBe("server_error");
    expect(j.error_description).toContain("Errore interno");
    expect(JSON.stringify(j)).not.toMatch(/oauth_tokens|SQLITE/i);
    expect(err).toHaveBeenCalled();
  });

  it("redirect URIs: a client registered with one allowlisted URI cannot use the other", async () => {
    const clientId = await newClient(); // registered with REDIRECT only
    const a = await app.request(authQuery(clientId, { redirect_uri: REDIRECT2 }));
    expect(a.status).toBe(400);
    expect(a.headers.get("location")).toBeNull();
    const code = (await fullCode(clientId)).searchParams.get("code")!;
    const tk = await token({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT2, code_verifier: VERIFIER });
    expect(tk.status).toBe(400);
    expect(((await tk.json()) as { error: string }).error).toBe("invalid_grant");
  });
});

describe("login page", () => {
  it("is Italian with the security headers and escapes values", async () => {
    const clientId = await newClient();
    const r = await app.request(authQuery(clientId));
    const html = await r.text();
    expect(html).toContain("Accedi a Cartoline");
    expect(html).toContain("Claude (claude.ai) chiede di leggere e modificare i tuoi viaggi.");
    expect(html).toContain("Nome utente");
    expect(html).toContain("Password");
    expect(html).toContain(">Accedi<");
    expect(r.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai https://claude.com; frame-ancestors 'none'",
    );
    expect(html).toContain("Continua solo se hai appena aggiunto Cartoline in Claude da questo dispositivo.");
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(html).not.toContain("<script");
    // the only hidden field is request_id
    expect([...html.matchAll(/type="hidden" name="([^"]+)"/g)].map((m) => m[1])).toEqual(["request_id"]);
  });

  it("escapes a hostile client name via the redirect host path", async () => {
    const { renderLoginPage } = await import("../../../src/server/oauth/login-page.js");
    const html = renderLoginPage({ requestId: 'a"b', redirectHost: "<img src=x onerror=1>" });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain('value="a&quot;b"');
  });
});

describe("no secrets in logs or headers", () => {
  it("logs only allow-listed fields and never credentials, ids or codes", async () => {
    const clientId = await newClient();
    const rid = await openLogin(clientId);
    await login(rid, "antonio", "wrongpassword!", "8.8.8.8");
    await login(rid, "ghostuser", "wrongpassword!", "8.8.8.8");
    const code = (await fullCode(clientId)).searchParams.get("code")!;
    const logged = [...warn.mock.calls, ...vi.mocked(console.log).mock.calls].flat().join("\n");
    for (const secret of ["wrongpassword!", "ghostuser", rid, code, PASS]) expect(logged).not.toContain(secret);
    expect(logged).toContain("login_failed");
    expect(logged).toContain('"userId":"antonio"');
    const headers = JSON.stringify([...(await app.request(authQuery(clientId))).headers]);
    expect(headers).not.toContain(rid);
  });
});
