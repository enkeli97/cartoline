import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lt, lte, notExists, or, sql } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { oauthClients, oauthCodes, oauthGrants, oauthTokens } from "../db/schema.js";
import { OAuthError } from "../errors.js";
import { securityLog } from "../log.js";

export { OAuthError };

export type TokenPair = { accessToken: string; refreshToken: string; expiresIn: 3600; scope: string };
export type Client = { clientId: string; clientName: string; redirectUris: string[]; createdAt: string; lastUsedAt: string | null };

const ACCESS_TTL_S = 3600;
const REFRESH_TTL_MS = 90 * 86400_000;
const GRANT_TTL_MS = 365 * 86400_000;
const CODE_TTL_MS = 300_000;
const RETRY_GRACE_MS = 30_000;
const CLIENT_PRUNE_MS = 86400_000;
const REVOKED_KEEP_MS = 86400_000;
const MAX_CLIENTS = 20;
const MAX_NAME = 100;
const EVICT_IDLE_MS = 600_000;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");
const newId = () => randomBytes(16).toString("base64url");
const newSecret = () => randomBytes(32).toString("base64url");
const iso = (d: Date) => d.toISOString();
const plus = (d: Date, ms: number) => iso(new Date(d.getTime() + ms));

/** Grant id derived from the code it was created from, so a second use of the code can find it. */
export function grantIdForCode(codeHash: string): string {
  return createHash("sha256").update(`grant:${codeHash}`).digest("base64url").slice(0, 22);
}

// ---- clients ----

export function registerClient(
  db: Db,
  meta: { clientName?: string; redirectUris: string[] },
  allow: string[],
  now: Date,
): { clientId: string } {
  const name = meta.clientName ?? "Client";
  if (name.length > MAX_NAME) throw new OAuthError("invalid_client_metadata", "Nome del client troppo lungo");
  if (meta.redirectUris.length === 0 || !meta.redirectUris.every((u) => allow.includes(u))) {
    throw new OAuthError("invalid_redirect_uri", "Indirizzo di ritorno non consentito");
  }
  return db.transaction((tx) => {
    tx.delete(oauthClients)
      .where(
        and(
          lt(oauthClients.createdAt, iso(new Date(now.getTime() - CLIENT_PRUNE_MS))),
          notExists(tx.select({ x: oauthGrants.id }).from(oauthGrants).where(eq(oauthGrants.clientId, oauthClients.clientId))),
        ),
      )
      .run();
    if (tx.select({ id: oauthClients.clientId }).from(oauthClients).all().length >= MAX_CLIENTS) {
      // Evict the oldest client with no grant and no recent code, so strangers cannot lock Claude out.
      const idleBefore = iso(new Date(now.getTime() - EVICT_IDLE_MS));
      const victim = tx
        .select({ id: oauthClients.clientId })
        .from(oauthClients)
        .where(
          and(
            lt(sql`coalesce(${oauthClients.lastUsedAt}, ${oauthClients.createdAt})`, idleBefore),
            notExists(tx.select({ x: oauthGrants.id }).from(oauthGrants).where(eq(oauthGrants.clientId, oauthClients.clientId))),
          ),
        )
        .orderBy(oauthClients.createdAt)
        .limit(1)
        .get();
      if (!victim) throw new OAuthError("invalid_client_metadata", "Troppi client registrati");
      tx.delete(oauthCodes).where(eq(oauthCodes.clientId, victim.id)).run();
      tx.delete(oauthClients).where(eq(oauthClients.clientId, victim.id)).run();
    }
    const clientId = newId();
    tx.insert(oauthClients)
      .values({ clientId, clientName: name, redirectUrisJson: JSON.stringify(meta.redirectUris), createdAt: iso(now) })
      .run();
    return { clientId };
  }, { behavior: "immediate" });
}

export function getClient(db: Db, clientId: string): Client | null {
  const r = db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId)).get();
  if (!r) return null;
  return {
    clientId: r.clientId,
    clientName: r.clientName,
    redirectUris: JSON.parse(r.redirectUrisJson) as string[],
    createdAt: r.createdAt,
    lastUsedAt: r.lastUsedAt,
  };
}

/** Marks a client as in use (an authorize flow is under way), so it is not evicted as idle. */
export function touchClient(db: Db, clientId: string, now: Date): void {
  db.update(oauthClients).set({ lastUsedAt: iso(now) }).where(eq(oauthClients.clientId, clientId)).run();
}

// ---- codes ----

export function issueCode(
  db: Db,
  p: { clientId: string; userId: string; redirectUri: string; codeChallenge: string; resource: string; scope: string },
  now: Date,
): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(p.codeChallenge)) throw new OAuthError("invalid_request", "code_challenge non valido");
  const code = newSecret();
  db.transaction((tx) => {
    tx.insert(oauthCodes)
      .values({
        codeHash: sha256hex(code),
        clientId: p.clientId,
        userId: p.userId,
        redirectUri: p.redirectUri,
        codeChallenge: p.codeChallenge,
        resource: p.resource,
        scope: p.scope,
        expiresAt: plus(now, CODE_TTL_MS),
      })
      .run();
    tx.update(oauthClients).set({ lastUsedAt: iso(now) }).where(eq(oauthClients.clientId, p.clientId)).run();
  }, { behavior: "immediate" });
  return code;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

type Redeem = { ok: true; userId: string; resource: string; scope: string; grantId: string } | { ok: false };
type Redeemed = { userId: string; resource: string; scope: string; grantId: string };
type RedeemParams = { code: string; clientId: string; redirectUri: string; codeVerifier: string; resource?: string };

const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;

function redeemInTx(tx: Conn, p: RedeemParams, now: Date): Redeem {
  const codeHash = sha256hex(p.code);
  const row = tx.select().from(oauthCodes).where(eq(oauthCodes.codeHash, codeHash)).get();
  if (!row) return { ok: false };
  if (row.usedAt) {
    revokeGrant(tx, grantIdForCode(codeHash), "code_reuse", now);
    return { ok: false };
  }
  // The code is consumed even when the checks below fail: a presented code is never retried.
  // This lets someone who knows the code burn it (denial of service only), which RFC 6749 accepts.
  tx.update(oauthCodes).set({ usedAt: iso(now) }).where(eq(oauthCodes.codeHash, codeHash)).run();
  if (!VERIFIER_RE.test(p.codeVerifier)) return { ok: false };
  const challenge = createHash("sha256").update(p.codeVerifier).digest("base64url");
  if (
    row.expiresAt <= iso(now) ||
    row.clientId !== p.clientId ||
    row.redirectUri !== p.redirectUri ||
    (p.resource !== undefined && p.resource !== row.resource) ||
    !safeEqual(challenge, row.codeChallenge)
  ) {
    return { ok: false };
  }
  return { ok: true, userId: row.userId, resource: row.resource, scope: row.scope, grantId: grantIdForCode(codeHash) };
}

const badCode = () => new OAuthError("invalid_grant", "Codice di autorizzazione non valido o scaduto");

/** Redeems a code without creating a grant. Task 5 must use `exchangeCode`; this is for tests. */
export function redeemCode(db: Db, p: RedeemParams, now: Date): Redeemed {
  const result = db.transaction((tx) => redeemInTx(tx, p, now), { behavior: "immediate" });
  if (!result.ok) throw badCode();
  const { ok: _ok, ...out } = result;
  return out;
}

/** Redeems a code and creates its grant (id derived from the code) in one transaction. */
export function exchangeCode(db: Db, p: RedeemParams & { resource: string }, now: Date): TokenPair {
  const pair = db.transaction((tx) => {
    const r = redeemInTx(tx, p, now);
    if (!r.ok) return null;
    return createGrantInTx(tx, { clientId: p.clientId, userId: r.userId, resource: r.resource, scope: r.scope, id: r.grantId }, now);
  }, { behavior: "immediate" });
  if (!pair) throw badCode();
  return pair;
}

// ---- grants and tokens ----

function revokeGrant(tx: Conn, grantId: string, reason: string, now: Date): boolean {
  const g = tx.select().from(oauthGrants).where(eq(oauthGrants.id, grantId)).get();
  if (!g) return false;
  if (!g.revokedAt) tx.update(oauthGrants).set({ revokedAt: iso(now), revokedReason: reason }).where(eq(oauthGrants.id, grantId)).run();
  tx.update(oauthTokens).set({ revokedAt: iso(now) }).where(and(eq(oauthTokens.grantId, grantId), isNull(oauthTokens.revokedAt))).run();
  return !g.revokedAt;
}

function issuePair(
  tx: Conn,
  grant: { id: string; scope: string; expiresAt: string },
  parentHash: string | null,
  now: Date,
): TokenPair {
  const accessToken = newSecret();
  const refreshToken = newSecret();
  const accessExp = iso(new Date(Math.min(now.getTime() + ACCESS_TTL_S * 1000, Date.parse(grant.expiresAt))));
  const refreshExp = iso(new Date(Math.min(now.getTime() + REFRESH_TTL_MS, Date.parse(grant.expiresAt))));
  tx.insert(oauthTokens)
    .values([
      { tokenHash: sha256hex(accessToken), grantId: grant.id, kind: "access", parentHash, expiresAt: accessExp, createdAt: iso(now) },
      { tokenHash: sha256hex(refreshToken), grantId: grant.id, kind: "refresh", parentHash, expiresAt: refreshExp, createdAt: iso(now) },
    ])
    .run();
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_S, scope: grant.scope };
}

type GrantParams = { clientId: string; userId: string; resource: string; scope: string; id: string };

function createGrantInTx(tx: Conn, p: GrantParams, now: Date): TokenPair {
  const grant = { id: p.id, scope: p.scope, expiresAt: plus(now, GRANT_TTL_MS) };
  tx.insert(oauthGrants)
    .values({ id: p.id, clientId: p.clientId, userId: p.userId, resource: p.resource, scope: p.scope, createdAt: iso(now), expiresAt: grant.expiresAt })
    .run();
  return issuePair(tx, grant, null, now);
}

/** Creates a grant with an explicit id. Code exchanges must go through `exchangeCode`. */
export function createGrant(db: Db, p: GrantParams, now: Date): TokenPair {
  return db.transaction((tx) => createGrantInTx(tx, p, now), { behavior: "immediate" });
}

type RefreshOutcome = { pair: TokenPair } | { error: true };

export function refresh(
  db: Db,
  p: { refreshToken: string; clientId: string; resource?: string },
  now: Date,
): TokenPair {
  const hash = sha256hex(p.refreshToken);
  const outcome = db.transaction((tx): RefreshOutcome => {
    const fail: RefreshOutcome = { error: true };
    const tok = tx.select().from(oauthTokens).where(and(eq(oauthTokens.tokenHash, hash), eq(oauthTokens.kind, "refresh"))).get();
    if (!tok) return fail;
    const grant = tx.select().from(oauthGrants).where(eq(oauthGrants.id, tok.grantId)).get();
    if (!grant) return fail;
    const nowIso = iso(now);
    if (grant.revokedAt) return fail;
    if (tok.expiresAt <= nowIso || grant.expiresAt <= nowIso) return fail;
    if (p.resource !== undefined && p.resource !== grant.resource) return fail;

    if (tok.usedAt) {
      const recent = now.getTime() - Date.parse(tok.usedAt) <= RETRY_GRACE_MS;
      if (recent && !tok.revokedAt && p.clientId === grant.clientId) {
        // Lost-response retry: kill everything descended from the first use, issue a fresh pair.
        let frontier = [hash];
        while (frontier.length) {
          const kids = tx.select().from(oauthTokens).where(inArray(oauthTokens.parentHash, frontier)).all();
          tx.update(oauthTokens).set({ revokedAt: nowIso }).where(and(inArray(oauthTokens.parentHash, frontier), isNull(oauthTokens.revokedAt))).run();
          frontier = kids.map((k) => k.tokenHash);
        }
        securityLog("refresh_retry", { userId: grant.userId, clientId: p.clientId });
        return { pair: issuePair(tx, grant, hash, now) };
      }
      revokeGrant(tx, grant.id, "refresh_reuse", now);
      securityLog("refresh_reuse", { userId: grant.userId, clientId: p.clientId });
      return fail;
    }

    if (tok.revokedAt) {
      // Revoked by a retry-grace but never used: the holder is not the party that got the new pair, so
      // the first use was probably a replay. Kill the whole grant.
      revokeGrant(tx, grant.id, "refresh_reuse", now);
      securityLog("refresh_reuse", { userId: grant.userId, clientId: p.clientId });
      return fail;
    }
    if (p.clientId !== grant.clientId) return fail;
    tx.update(oauthTokens).set({ usedAt: nowIso }).where(eq(oauthTokens.tokenHash, hash)).run();
    return { pair: issuePair(tx, grant, hash, now) };
  }, { behavior: "immediate" });
  if ("error" in outcome) throw new OAuthError("invalid_grant", "Token di aggiornamento non valido o scaduto");
  return outcome.pair;
}

export function authenticateAccessToken(
  db: Db,
  token: string,
  resource: string,
  now: Date,
): { userId: string; grantId: string } | null {
  if (!token) return null;
  const tok = db.select().from(oauthTokens).where(eq(oauthTokens.tokenHash, sha256hex(token))).get();
  if (!tok || tok.kind !== "access" || tok.revokedAt) return null;
  const nowIso = iso(now);
  if (tok.expiresAt <= nowIso) return null;
  const grant = db.select().from(oauthGrants).where(eq(oauthGrants.id, tok.grantId)).get();
  if (!grant || grant.revokedAt || grant.expiresAt <= nowIso || grant.resource !== resource) return null;
  return { userId: grant.userId, grantId: grant.id };
}

/** Revokes every live grant of a user (optionally of one client), drops their unused codes; returns how many grants. */
export function revokeUserGrants(db: Db, userId: string, clientId: string | undefined, now: Date): number {
  return db.transaction((tx) => {
    const where = clientId
      ? and(eq(oauthGrants.userId, userId), eq(oauthGrants.clientId, clientId), isNull(oauthGrants.revokedAt))
      : and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt));
    const ids = tx.select({ id: oauthGrants.id }).from(oauthGrants).where(where).all();
    for (const { id } of ids) revokeGrant(tx, id, "revoked", now);
    tx.delete(oauthCodes)
      .where(
        clientId
          ? and(eq(oauthCodes.userId, userId), eq(oauthCodes.clientId, clientId), isNull(oauthCodes.usedAt))
          : and(eq(oauthCodes.userId, userId), isNull(oauthCodes.usedAt)),
      )
      .run();
    return ids.length;
  }, { behavior: "immediate" });
}

export function purgeExpired(db: Db, now: Date): void {
  const nowIso = iso(now);
  db.transaction((tx) => {
    tx.delete(oauthCodes).where(lte(oauthCodes.expiresAt, nowIso)).run();
    tx.delete(oauthTokens).where(lte(oauthTokens.expiresAt, nowIso)).run();
    tx.delete(oauthGrants)
      .where(or(lte(oauthGrants.expiresAt, nowIso), and(isNotNull(oauthGrants.revokedAt), lt(oauthGrants.revokedAt, iso(new Date(now.getTime() - REVOKED_KEEP_MS))))))
      .run();
  });
}
