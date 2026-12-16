import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import * as schema from "../../../src/server/db/schema.js";
import { OAuthError } from "../../../src/server/errors.js";
import {
  authenticateAccessToken,
  createGrant,
  exchangeCode,
  getClient,
  touchClient,
  grantIdForCode,
  issueCode,
  purgeExpired,
  redeemCode,
  refresh,
  registerClient,
  revokeUserGrants,
  type TokenPair,
} from "../../../src/server/oauth/store.js";
import { upsertUser } from "../../../src/server/users.js";
import { cli, runRevoke } from "../../../scripts/oauth-revoke.js";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const RES = "https://viaggi.example/mcp";
const T0 = new Date("2026-12-16T10:00:00.000Z");
const at = (base: Date, s: number) => new Date(base.getTime() + s * 1000);
const DAY = 86400;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const VERIFIER = "v".repeat(43);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");

let dir: string;
let dbPath: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "viaggi-oauth-"));
  dbPath = join(dir, "t.db");
  db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "a@x" });
  upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "f@x" });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const client = (name = "Claude", now = T0) =>
  registerClient(db, { clientName: name, redirectUris: [REDIRECT] }, [REDIRECT], now).clientId;

function flow(clientId: string, userId = "antonio", now = T0) {
  const code = issueCode(
    db,
    { clientId, userId, redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" },
    now,
  );
  const redeemed = redeemCode(db, { code, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER, resource: RES }, now);
  const { grantId, ...rest } = redeemed;
  const pair = createGrant(db, { clientId, ...rest, id: grantId }, now);
  return { code, redeemed, pair };
}
const grantRow = (id: string) => db.select().from(schema.oauthGrants).all().find((g) => g.id === id)!;
const errCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(OAuthError);
    return (e as OAuthError).error;
  }
  throw new Error("did not throw");
};
const auth = (t: string, now: Date) => authenticateAccessToken(db, t, RES, now);

describe("code to grant", () => {
  it("full flow gives a valid access token", () => {
    const { pair, redeemed, code } = flow(client());
    expect(pair.expiresIn).toBe(3600);
    expect(pair.scope).toBe("viaggi");
    expect(redeemed.grantId).toBe(grantIdForCode(sha(code)));
    expect(auth(pair.accessToken, at(T0, 10))).toEqual({ userId: "antonio", grantId: redeemed.grantId });
  });

  it("access expires after 3600 s", () => {
    const { pair } = flow(client());
    expect(auth(pair.accessToken, at(T0, 3599))).not.toBeNull();
    expect(auth(pair.accessToken, at(T0, 3600))).toBeNull();
  });

  it("code is single use and reuse revokes the grant", () => {
    const c = client();
    const { code, pair, redeemed } = flow(c);
    expect(errCode(() => redeemCode(db, { code, clientId: c, redirectUri: REDIRECT, codeVerifier: VERIFIER }, at(T0, 5)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("code_reuse");
    expect(auth(pair.accessToken, at(T0, 6))).toBeNull();
  });

  it("wrong verifier, client, redirect or expiry fail with invalid_grant", () => {
    const c = client();
    const issue = () =>
      issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    const base = { clientId: c, redirectUri: REDIRECT, codeVerifier: VERIFIER };
    expect(errCode(() => redeemCode(db, { ...base, code: issue(), codeVerifier: "w".repeat(43) }, T0))).toBe("invalid_grant");
    expect(errCode(() => redeemCode(db, { ...base, code: issue(), clientId: "other" }, T0))).toBe("invalid_grant");
    expect(errCode(() => redeemCode(db, { ...base, code: issue(), redirectUri: "https://evil/cb" }, T0))).toBe("invalid_grant");
    expect(errCode(() => redeemCode(db, { ...base, code: issue(), resource: "https://x/mcp" }, T0))).toBe("invalid_grant");
    expect(errCode(() => redeemCode(db, { ...base, code: issue() }, at(T0, 300)))).toBe("invalid_grant");
    expect(errCode(() => redeemCode(db, { ...base, code: "nope" }, T0))).toBe("invalid_grant");
    const ok = issue();
    expect(redeemCode(db, { ...base, code: ok }, at(T0, 299)).userId).toBe("antonio");
  });

  it("issuing a code sets last_used_at", () => {
    const c = client();
    expect(getClient(db, c)?.lastUsedAt).toBeNull();
    flow(c, "antonio", at(T0, 5));
    expect(getClient(db, c)?.lastUsedAt).toBe(at(T0, 5).toISOString());
  });
});

describe("refresh rotation", () => {
  const rf = (p: TokenPair | string, clientId: string, now: Date) =>
    refresh(db, { refreshToken: typeof p === "string" ? p : p.refreshToken, clientId }, now);

  it("rotates and the new pair works", () => {
    const c = client();
    const { pair } = flow(c);
    const b = rf(pair, c, at(T0, 100));
    expect(b.refreshToken).not.toBe(pair.refreshToken);
    expect(auth(b.accessToken, at(T0, 101))).not.toBeNull();
  });

  it("reuse after 31 s revokes the chain", () => {
    const c = client();
    const { pair, redeemed } = flow(c);
    const b = rf(pair, c, at(T0, 100));
    expect(errCode(() => rf(pair, c, at(T0, 131)))).toBe("invalid_grant");
    expect(auth(b.accessToken, at(T0, 132))).toBeNull();
    expect(errCode(() => rf(b, c, at(T0, 132)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("refresh_reuse");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("refresh_reuse"));
  });

  it("retry within grace issues a new pair and kills the first", () => {
    const c = client();
    const { pair, redeemed } = flow(c);
    const b = rf(pair, c, at(T0, 100));
    const cPair = rf(pair, c, at(T0, 110));
    expect(auth(b.accessToken, at(T0, 111))).toBeNull();
    // an honest client never presents B again (that case revokes the grant, see "fix round 1")
    expect(grantRow(redeemed.grantId).revokedAt).toBeNull();
    expect(auth(cPair.accessToken, at(T0, 112))).not.toBeNull();
    expect(rf(cPair, c, at(T0, 120)).accessToken).toBeTypeOf("string");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("refresh_retry"));
  });

  it("A to B, B to B2, A retried at +10 s, then B2 presented revokes the grant", () => {
    const c = client();
    const { pair: a, redeemed } = flow(c);
    const b = rf(a, c, at(T0, 100));
    const b2 = rf(b, c, at(T0, 105));
    const c2 = rf(a, c, at(T0, 110)); // within grace of A's first use: whole descendant chain dies
    expect(auth(b2.accessToken, at(T0, 111))).toBeNull();
    expect(auth(c2.accessToken, at(T0, 111))).not.toBeNull();
    expect(errCode(() => rf(b2, c, at(T0, 112)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("refresh_reuse");
    expect(auth(c2.accessToken, at(T0, 113))).toBeNull();
  });

  it("retry within grace from another client revokes", () => {
    const c = client();
    const other = client("Altro");
    const { pair, redeemed } = flow(c);
    const b = rf(pair, c, at(T0, 100));
    expect(errCode(() => rf(pair, other, at(T0, 105)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("refresh_reuse");
    expect(auth(b.accessToken, at(T0, 106))).toBeNull();
  });

  it("an unused refresh by another client is refused without revoking", () => {
    const c = client();
    const other = client("Altro");
    const { pair, redeemed } = flow(c);
    expect(errCode(() => rf(pair, other, at(T0, 5)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedAt).toBeNull();
  });

  it("refresh at 89 days idle works, at 91 fails", () => {
    const c = client();
    const { pair } = flow(c);
    expect(rf(pair, c, at(T0, 89 * DAY)).refreshToken).toBeTypeOf("string");
    const c2 = client("B");
    const { pair: p2 } = flow(c2);
    expect(errCode(() => rf(p2, c2, at(T0, 91 * DAY)))).toBe("invalid_grant");
  });

  it("is sliding but capped at the 365 day grant", () => {
    const c = client();
    let { pair } = flow(c);
    let now = T0;
    for (let i = 0; i < 4; i++) {
      now = at(now, 80 * DAY);
      pair = rf(pair, c, now);
    }
    // 320 days in: still works and the new refresh is capped at day 365
    const row = db.select().from(schema.oauthTokens).all().find((t) => t.tokenHash === sha(pair.refreshToken))!;
    expect(row.expiresAt).toBe(at(T0, 365 * DAY).toISOString());
    expect(errCode(() => rf(pair, c, at(T0, 365 * DAY)))).toBe("invalid_grant");
  });

  it("a revoked token or grant never refreshes or authenticates", () => {
    const c = client();
    const { pair } = flow(c);
    expect(revokeUserGrants(db, "antonio", undefined, at(T0, 10))).toBe(1);
    expect(auth(pair.accessToken, at(T0, 11))).toBeNull();
    expect(errCode(() => rf(pair, c, at(T0, 11)))).toBe("invalid_grant");
  });

  it("an access token is not a refresh token", () => {
    const c = client();
    const { pair } = flow(c);
    expect(errCode(() => rf(pair.accessToken, c, at(T0, 1)))).toBe("invalid_grant");
  });
});

describe("fix round 1", () => {
  const rf = (t: string, clientId: string, now: Date) => refresh(db, { refreshToken: t, clientId }, now);

  it("stolen refresh during grace is detected when the victim presents B", () => {
    const c = client();
    const { pair, redeemed } = flow(c);
    const b = rf(pair.refreshToken, c, at(T0, 100));
    const stolen = rf(pair.refreshToken, c, at(T0, 110));
    expect(errCode(() => rf(b.refreshToken, c, at(T0, 111)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("refresh_reuse");
    expect(auth(stolen.accessToken, at(T0, 112))).toBeNull();
    expect(errCode(() => rf(stolen.refreshToken, c, at(T0, 112)))).toBe("invalid_grant");
  });

  it("exchangeCode redeems and creates the derived grant atomically", () => {
    const c = client();
    const code = issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    const p = { code, clientId: c, redirectUri: REDIRECT, codeVerifier: VERIFIER, resource: RES };
    const pair = exchangeCode(db, p, T0);
    const id = grantIdForCode(sha(code));
    expect(auth(pair.accessToken, at(T0, 1))).toEqual({ userId: "antonio", grantId: id });
    expect(errCode(() => exchangeCode(db, p, at(T0, 2)))).toBe("invalid_grant");
    expect(grantRow(id).revokedReason).toBe("code_reuse");
    expect(auth(pair.accessToken, at(T0, 3))).toBeNull();
  });

  it("exchangeCode failure creates no grant", () => {
    const c = client();
    const code = issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    expect(errCode(() => exchangeCode(db, { code, clientId: c, redirectUri: REDIRECT, codeVerifier: "w".repeat(43), resource: RES }, T0))).toBe("invalid_grant");
    expect(db.select().from(schema.oauthGrants).all()).toHaveLength(0);
  });

  it("second redeem with a wrong client still revokes the derived grant", () => {
    const c = client();
    const { code, redeemed } = flow(c);
    expect(errCode(() => redeemCode(db, { code, clientId: "other", redirectUri: REDIRECT, codeVerifier: VERIFIER }, at(T0, 3)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedReason).toBe("code_reuse");
  });

  it("validates PKCE verifier shape and challenge shape", () => {
    const c = client();
    const code = issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    for (const v of ["short", "v".repeat(129), "v".repeat(42) + "!"]) {
      expect(errCode(() => redeemCode(db, { code, clientId: c, redirectUri: REDIRECT, codeVerifier: v }, T0))).toBe("invalid_grant");
    }
    for (const ch of ["short", "!".repeat(43), CHALLENGE + "A"]) {
      expect(
        errCode(() => issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: ch, resource: RES, scope: "viaggi" }, T0)),
      ).toBe("invalid_request");
    }
  });

  it("refresh with a mismatched resource is invalid_grant and does not rotate", () => {
    const c = client();
    const { pair, redeemed } = flow(c);
    expect(errCode(() => refresh(db, { refreshToken: pair.refreshToken, clientId: c, resource: "https://x/mcp" }, at(T0, 1)))).toBe("invalid_grant");
    expect(grantRow(redeemed.grantId).revokedAt).toBeNull();
    expect(rf(pair.refreshToken, c, at(T0, 2)).accessToken).toBeTypeOf("string");
  });

  it("grace path applies the resource check too", () => {
    const c = client();
    const { pair } = flow(c);
    rf(pair.refreshToken, c, at(T0, 1));
    expect(errCode(() => refresh(db, { refreshToken: pair.refreshToken, clientId: c, resource: "https://x/mcp" }, at(T0, 2)))).toBe("invalid_grant");
  });

  it("revokeUserGrants also deletes unused codes of that user", () => {
    const c = client();
    const c2 = client("B");
    const mk = (cl: string, u: string) =>
      issueCode(db, { clientId: cl, userId: u, redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    mk(c, "antonio");
    mk(c2, "antonio");
    mk(c, "francesca");
    revokeUserGrants(db, "antonio", c, at(T0, 1));
    expect(db.select().from(schema.oauthCodes).all()).toHaveLength(2);
    revokeUserGrants(db, "antonio", undefined, at(T0, 1));
    expect(db.select().from(schema.oauthCodes).all()).toHaveLength(1);
  });
});

describe("authenticateAccessToken", () => {
  it("returns null for other resource, refresh token and garbage", () => {
    const { pair } = flow(client());
    expect(authenticateAccessToken(db, pair.accessToken, "https://other/mcp", T0)).toBeNull();
    expect(auth(pair.refreshToken, T0)).toBeNull();
    expect(auth("garbage", T0)).toBeNull();
    expect(auth("", T0)).toBeNull();
  });
});

describe("clients", () => {
  it("validates redirect URIs and name length", () => {
    const reg = (meta: { clientName?: string; redirectUris: string[] }) =>
      errCode(() => registerClient(db, meta, [REDIRECT], T0));
    expect(reg({ redirectUris: ["https://evil/cb"] })).toBe("invalid_redirect_uri");
    expect(reg({ redirectUris: [REDIRECT, "http://127.0.0.1/cb"] })).toBe("invalid_redirect_uri");
    expect(reg({ redirectUris: [] })).toBe("invalid_redirect_uri");
    expect(reg({ clientName: "x".repeat(101), redirectUris: [REDIRECT] })).toBe("invalid_client_metadata");
    expect(registerClient(db, { clientName: "x".repeat(100), redirectUris: [REDIRECT] }, [REDIRECT], T0).clientId).toBeTypeOf("string");
  });

  it("caps at 20 clients, pruning grantless clients older than 24 h", () => {
    for (let i = 0; i < 20; i++) client(`c${i}`);
    // all 20 are older than 24 h and without grants: pruned, registration succeeds
    client("late", at(T0, DAY + 1));
    expect(db.select().from(schema.oauthClients).all()).toHaveLength(1);
  });

  it("at the cap evicts the oldest idle grantless client, never a fresh or granted one", () => {
    const granted = client("granted", at(T0, -5000));
    flow(granted, "antonio", at(T0, -5000));
    const ids: string[] = [];
    for (let i = 0; i < 19; i++) ids.push(client(`c${i}`, at(T0, i)));
    // c0 is oldest and idle (> 10 min) but "granted" is older still and has a grant: c0 goes
    const fresh = client("fresh", at(T0, 700));
    expect(getClient(db, ids[0]!)).toBeNull();
    expect(getClient(db, granted)).not.toBeNull();
    expect(getClient(db, fresh)).not.toBeNull();
    expect(db.select().from(schema.oauthClients).all()).toHaveLength(20);
  });

  it("at the cap refuses when every grantless client is recent", () => {
    const g = client("granted");
    flow(g);
    for (let i = 0; i < 19; i++) client(`c${i}`, at(T0, 100));
    expect(errCode(() => client("x", at(T0, 200)))).toBe("invalid_client_metadata");
  });

  it("a client with a recent code is not evicted", () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(client(`c${i}`, at(T0, i)));
    issueCode(db, { clientId: ids[0]!, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, at(T0, 650));
    client("new", at(T0, 700));
    expect(getClient(db, ids[0]!)).not.toBeNull();
    expect(getClient(db, ids[1]!)).toBeNull();
  });

  it("evicting a client deletes its codes in the same transaction", () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(client(`c${i}`, at(T0, i)));
    // an expired-idle client with an old code row (issued > 10 min ago)
    issueCode(db, { clientId: ids[0]!, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, at(T0, 1));
    expect(db.select().from(schema.oauthCodes).all()).toHaveLength(1);
    client("new", at(T0, 2000));
    expect(getClient(db, ids[0]!)).toBeNull();
    expect(db.select().from(schema.oauthCodes).all()).toHaveLength(0);
  });

  it("touchClient sets last_used_at so an active client is not evicted", () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(client(`c${i}`, at(T0, i)));
    touchClient(db, ids[0]!, at(T0, 650));
    expect(getClient(db, ids[0]!)!.lastUsedAt).toBe(at(T0, 650).toISOString());
    client("new", at(T0, 700));
    expect(getClient(db, ids[0]!)).not.toBeNull();
    expect(getClient(db, ids[1]!)).toBeNull();
  });

  it("prune keeps clients that have a grant", () => {
    const keep = client("keep");
    flow(keep);
    client("late", at(T0, 2 * DAY));
    expect(getClient(db, keep)).not.toBeNull();
  });
});

describe("revokeUserGrants", () => {
  it("kills live tokens, optionally for one client", () => {
    const a = client("A");
    const b = client("B");
    const p1 = flow(a).pair;
    const p2 = flow(b).pair;
    expect(revokeUserGrants(db, "antonio", a, at(T0, 1))).toBe(1);
    expect(auth(p1.accessToken, at(T0, 2))).toBeNull();
    expect(auth(p2.accessToken, at(T0, 2))).not.toBeNull();
    expect(revokeUserGrants(db, "antonio", undefined, at(T0, 3))).toBe(1);
    expect(auth(p2.accessToken, at(T0, 4))).toBeNull();
    expect(revokeUserGrants(db, "antonio", undefined, at(T0, 5))).toBe(0);
  });
});

describe("purgeExpired", () => {
  it("removes what is dead and nothing live", () => {
    const c = client();
    const live = flow(c).pair;
    const old = flow(client("old"), "francesca").pair;
    // an expired, unused code
    const dead = issueCode(db, { clientId: c, userId: "antonio", redirectUri: REDIRECT, codeChallenge: CHALLENGE, resource: RES, scope: "viaggi" }, T0);
    revokeUserGrants(db, "francesca", undefined, at(T0, 10));
    purgeExpired(db, at(T0, 400)); // revoked < 1 day ago: kept, but dead code goes
    expect(db.select().from(schema.oauthCodes).all().some((r) => r.codeHash === sha(dead))).toBe(false);
    expect(db.select().from(schema.oauthGrants).all()).toHaveLength(2);
    purgeExpired(db, at(T0, DAY + 11)); // revoked > 1 day ago: gone with its tokens
    expect(db.select().from(schema.oauthGrants).all()).toHaveLength(1);
    expect(db.select().from(schema.oauthTokens).all().some((t) => t.tokenHash === sha(old.accessToken))).toBe(false);
    // live grant: access expired (purged) but refresh alive
    const toks = db.select().from(schema.oauthTokens).all();
    expect(toks.map((t) => t.kind)).toEqual(["refresh"]);
    expect(refresh(db, { refreshToken: live.refreshToken, clientId: c }, at(T0, DAY + 12)).accessToken).toBeTypeOf("string");
    purgeExpired(db, at(T0, 366 * DAY));
    expect(db.select().from(schema.oauthGrants).all()).toHaveLength(0);
    expect(db.select().from(schema.oauthTokens).all()).toHaveLength(0);
  });
});

describe("no secrets at rest", () => {
  it("no raw token, code or verifier in any row", () => {
    const c = client();
    const { code, pair } = flow(c);
    const b = refresh(db, { refreshToken: pair.refreshToken, clientId: c }, at(T0, 5));
    const dump = JSON.stringify(
      db.$client.prepare("select * from oauth_tokens").all().concat(
        db.$client.prepare("select * from oauth_codes").all(),
        db.$client.prepare("select * from oauth_grants").all(),
        db.$client.prepare("select * from oauth_clients").all(),
      ),
    );
    for (const secret of [code, VERIFIER, pair.accessToken, pair.refreshToken, b.accessToken, b.refreshToken]) {
      expect(dump).not.toContain(secret);
    }
    expect(dump).toContain(sha(b.refreshToken));
  });
});

describe("oauth-revoke CLI", () => {
  it("revokes and reports in Italian", () => {
    const c = client();
    const { pair } = flow(c);
    closeDb(db);
    expect(runRevoke({ dbPath, user: "antonio" })).toBe("Revocate 1 autorizzazioni di Antonio.");
    db = openDb(dbPath);
    expect(auth(pair.accessToken, new Date())).toBeNull();
    closeDb(db);
    expect(() => runRevoke({ dbPath, user: "nessuno" })).toThrow("Utente");
    db = openDb(dbPath);
  });

  it("cli exits 1 on unknown user and missing db", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.fn((c: number): never => {
      throw new Error(`exit ${c}`);
    });
    closeDb(db);
    expect(() => cli(["--user", "nessuno", "--db", dbPath], exit)).toThrow("exit 1");
    expect(() => cli(["--user", "antonio", "--db", join(dir, "no.db")], exit)).toThrow("exit 1");
    expect(err).toHaveBeenCalledWith(expect.stringContaining("non esiste"));
    db = openDb(dbPath);
  });
});
