import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { TooBusyError } from "../errors.js";
import { SecurityLogThrottle, securityLog } from "../log.js";
import { clientIp } from "./client-ip.js";
import { NO_STORE, publicUrlOf, type OAuthDeps } from "./deps.js";
import { pageHeaders, renderErrorPage, renderLoginPage } from "./login-page.js";
import { getPasswordHash, verifyPassword } from "./password.js";
import type { RateLimiter } from "./rate-limit.js";
import { getClient, issueCode, OAuthError } from "./store.js";

const PENDING_TTL_MS = 600_000;
const MAX_PENDING = 100;
const MAX_PENDING_PER_IP = 5;
const MAX_FORM = 8 * 1024;
const MAX_USERNAME = 64;
const MAX_PASSWORD = 200;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const LOCKED = "Troppi tentativi. Riprova tra qualche minuto.";
const BAD_LOGIN = "Nome utente o password non corretti.";

type Pending = { clientId: string; redirectUri: string; codeChallenge: string; resource: string; state?: string; expiresAt: number; ip: string };

export function registerAuthorizeRoutes(
  app: Hono,
  deps: OAuthDeps,
  limiters: { loginIp: RateLimiter; loginUser: RateLimiter; loginGlobal: RateLimiter; authorizeIp: RateLimiter },
): void {
  const now = deps.now ?? (() => new Date());
  const resource = `${publicUrlOf(deps)}/mcp`;
  const pending = new Map<string, Pending>();
  // Per-request refusals: one line per reason and IP a minute, the rest counted.
  const throttledLog = new SecurityLogThrottle({ now: () => now().getTime() });
  const headers = pageHeaders(deps.config.redirectUris);

  const page = (c: Context, status: ContentfulStatusCode, html: string) =>
    c.body(html, status, headers);
  const errorPage = (c: Context, status: 400 | 413 | 429, msg: string) => page(c, status, renderErrorPage(msg));

  function sweep(): void {
    const t = now().getTime();
    for (const [k, p] of pending) if (p.expiresAt <= t) pending.delete(k);
  }

  function redirectBack(redirectUri: string, params: Record<string, string | undefined>): Response {
    const u = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
    return new Response(null, { status: 302, headers: { Location: u.toString(), ...NO_STORE } });
  }

  app.get("/oauth/authorize", (c) => {
    const ip = clientIp(c.req.raw.headers);
    if (!limiters.authorizeIp.hit(ip).ok) {
      throttledLog.log("rate_limited", { ip, reason: "authorize" });
      return errorPage(c, 429, LOCKED);
    }
    const q = new URL(c.req.url).searchParams;
    const client = getClient(deps.db, q.get("client_id") ?? "");
    const redirectUri = q.get("redirect_uri") ?? "";
    if (!client) return errorPage(c, 400, "Richiesta non valida: applicazione sconosciuta.");
    if (!client.redirectUris.includes(redirectUri) || !deps.config.redirectUris.includes(redirectUri))
      return errorPage(c, 400, "Richiesta non valida: indirizzo di ritorno non consentito.");

    const state = q.get("state") ?? undefined;
    const fail = (error: string) => redirectBack(redirectUri, { error, state });
    if (q.get("response_type") !== "code") return fail("unsupported_response_type");
    if (q.get("code_challenge_method") !== "S256") return fail("invalid_request");
    const challenge = q.get("code_challenge") ?? "";
    if (!CHALLENGE_RE.test(challenge)) return fail("invalid_request");
    const res = q.get("resource");
    if (res !== null && res !== resource) return fail("invalid_target");

    sweep();
    const mine = [...pending.entries()].filter(([, p]) => p.ip === ip);
    for (const [k] of mine.slice(0, Math.max(0, mine.length - (MAX_PENDING_PER_IP - 1)))) pending.delete(k);
    // Full: refuse rather than evict someone else's login in progress.
    if (pending.size >= MAX_PENDING) {
      throttledLog.log("rate_limited", { ip, reason: "pending_full" });
      return errorPage(c, 429, "Troppe richieste di accesso in corso. Riprova tra qualche minuto.");
    }
    const requestId = randomBytes(32).toString("base64url");
    pending.set(requestId, {
      clientId: client.clientId,
      redirectUri,
      codeChallenge: challenge,
      resource,
      state,
      expiresAt: now().getTime() + PENDING_TTL_MS,
      ip,
    });
    return page(c, 200, renderLoginPage({ requestId, redirectHost: new URL(redirectUri).hostname }));
  });

  app.post(
    "/oauth/authorize",
    bodyLimit({ maxSize: MAX_FORM, onError: (c) => errorPage(c, 413, "Richiesta troppo grande.") }),
    async (c) => {
      if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded"))
        return errorPage(c, 400, "Richiesta non valida.");
      const form = new URLSearchParams(await c.req.text());
      const requestId = form.get("request_id") ?? "";
      sweep();
      const req = pending.get(requestId);
      if (!req) return errorPage(c, 400, "La richiesta è scaduta. Torna a Claude e riprova.");
      const host = new URL(req.redirectUri).hostname;
      const loginAgain = (status: 401 | 429, error: string) =>
        page(c, status, renderLoginPage({ requestId, redirectHost: host, error }));

      const username = form.get("username") ?? "";
      const password = form.get("password") ?? "";
      const ip = clientIp(c.req.raw.headers);
      // Overlong fields are a failed login, but still cost one derivation (constant timing).
      const knownHash = username.length <= MAX_USERNAME ? getPasswordHash(deps.db, username) : null;
      const knownUser = knownHash !== null ? username : null;
      // Over-long passwords are a failed login; they still cost one derivation against the dummy hash.
      const storedHash = password.length > MAX_PASSWORD ? null : knownHash;

      // Global breaker and IP limit answer before any hash runs.
      if (!limiters.loginGlobal.peek("all").ok) {
        return loginAgain(429, LOCKED); // logged once, when it tripped
      }
      // Count before verifying so concurrent attempts cannot overshoot. A refused attempt is taken back.
      const ipHit = limiters.loginIp.hit(ip);
      if (!ipHit.ok) {
        limiters.loginIp.undo(ip);
        securityLog("login_locked", { ip, ...(knownUser ? { userId: knownUser } : {}) });
        return loginAgain(429, LOCKED);
      }
      const userHit = knownUser ? limiters.loginUser.hit(knownUser) : null;
      const undoCounts = () => {
        limiters.loginIp.undo(ip);
        if (knownUser) limiters.loginUser.undo(knownUser);
      };
      if (userHit && !userHit.ok) {
        // Same cost as any other attempt: no fast path that reveals a locked, existing user.
        limiters.loginUser.undo(knownUser!);
        limiters.loginIp.undo(ip);
        securityLog("login_locked", { ip, userId: knownUser! });
        try {
          await verifyPassword(password, null);
        } catch (e) {
          if (!(e instanceof TooBusyError)) throw e;
        }
        return loginAgain(429, LOCKED);
      }

      let ok: boolean;
      try {
        ok = (await verifyPassword(password, storedHash)) && storedHash !== null;
      } catch (e) {
        undoCounts();
        if (e instanceof TooBusyError) return loginAgain(429, LOCKED);
        throw e;
      }
      if (!ok || !knownUser) {
        const wasOpen = limiters.loginGlobal.peek("all").ok;
        limiters.loginGlobal.hit("all");
        if (wasOpen && !limiters.loginGlobal.peek("all").ok) securityLog("login_locked", { reason: "global" });
        securityLog("login_failed", { ip, ...(knownUser ? { userId: knownUser } : {}) });
        return loginAgain(401, BAD_LOGIN);
      }
      undoCounts();

      let code: string;
      try {
        code = issueCode(
          deps.db,
          {
            clientId: req.clientId,
            userId: knownUser,
            redirectUri: req.redirectUri,
            codeChallenge: req.codeChallenge,
            resource: req.resource,
            scope: "cartoline",
          },
          now(),
        );
      } catch (e) {
        if (e instanceof OAuthError) return errorPage(c, 400, "Richiesta non valida.");
        throw e;
      }
      pending.delete(requestId);
      return redirectBack(req.redirectUri, { code, state: req.state });
    },
  );
}
