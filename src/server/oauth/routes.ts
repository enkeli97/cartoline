import { OAuthClientMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { SecurityLogThrottle, securityLog } from "../log.js";
import { logError } from "../mcp/tools/common.js";
import { registerAuthorizeRoutes } from "./authorize.js";
import { clientIp } from "./client-ip.js";
import { NO_STORE, publicUrlOf, type OAuthDeps } from "./deps.js";
import { authServerMetadata, protectedResourceMetadata } from "./metadata.js";
import { RateLimiter } from "./rate-limit.js";
import { exchangeCode, getClient, OAuthError, refresh, registerClient } from "./store.js";

const MAX_REGISTER = 16 * 1024;
const MAX_TOKEN = 8 * 1024;
const HOUR = 3600_000;
const LOGIN_WINDOW = 15 * 60_000;

const oauthJson = (c: Context, status: ContentfulStatusCode, body: unknown, extra: Record<string, string> = {}) =>
  c.json(body, status, { ...NO_STORE, ...extra });
const oauthError = (c: Context, status: ContentfulStatusCode, error: string, description: string) =>
  oauthJson(c, status, { error, error_description: description });

/** Mounts the OAuth authorization server on `app`. Returns the limiters (for tests). */
export function registerOAuthRoutes(app: Hono, deps: OAuthDeps) {
  const pub = publicUrlOf(deps);
  const now = deps.now ?? (() => new Date());
  const clock = () => now().getTime();
  const resource = `${pub}/mcp`;
  const limiters = {
    dcrIp: new RateLimiter({ limit: 3, windowMs: HOUR, now: clock }),
    loginIp: new RateLimiter({ limit: 5, windowMs: LOGIN_WINDOW, now: clock }),
    loginUser: new RateLimiter({ limit: 10, windowMs: LOGIN_WINDOW, now: clock }),
    // Failed logins across every IP and username: bounds scrypt work for a distributed attacker.
    loginGlobal: new RateLimiter({ limit: 50, windowMs: LOGIN_WINDOW, now: clock }),
    authorizeIp: new RateLimiter({ limit: 20, windowMs: 10 * 60_000, now: clock }),
  };

  // Per-request refusals: one line per reason and IP a minute, the rest counted.
  const throttledLog = new SecurityLogThrottle({ now: clock });

  const meta = { publicUrl: pub };
  app.get("/.well-known/oauth-protected-resource", (c) => oauthJson(c, 200, protectedResourceMetadata(meta)));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => oauthJson(c, 200, protectedResourceMetadata(meta)));
  app.get("/.well-known/oauth-authorization-server", (c) => oauthJson(c, 200, authServerMetadata(meta)));

  app.post(
    "/oauth/register",
    bodyLimit({ maxSize: MAX_REGISTER, onError: (c) => oauthError(c, 413, "invalid_client_metadata", "Richiesta troppo grande") }),
    async (c) => {
      const ip = clientIp(c.req.raw.headers);
      const rl = limiters.dcrIp.hit(ip);
      if (!rl.ok) {
        throttledLog.log("rate_limited", { ip, reason: "dcr" });
        return oauthJson(c, 429, { error: "too_many_requests", error_description: "Troppe registrazioni. Riprova più tardi." }, { "Retry-After": String(rl.retryAfterS) });
      }
      const reject = (description: string, error = "invalid_client_metadata") => {
        securityLog("dcr_rejected", { ip, reason: error });
        return oauthError(c, 400, error, description);
      };
      if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json"))
        return reject("Il corpo deve essere JSON");
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return reject("JSON non valido");
      }
      const parsed = OAuthClientMetadataSchema.safeParse(raw);
      if (!parsed.success) return reject("Metadati del client non validi");
      const m = parsed.data;
      if (m.token_endpoint_auth_method !== undefined && m.token_endpoint_auth_method !== "none")
        return reject("Autenticazione del client non supportata");
      if (m.grant_types?.some((g) => g !== "authorization_code" && g !== "refresh_token") || m.response_types?.some((r) => r !== "code"))
        return reject("Tipo di richiesta non supportato");
      try {
        const { clientId } = registerClient(
          deps.db,
          { clientName: m.client_name, redirectUris: m.redirect_uris.map(String) },
          deps.config.redirectUris,
          now(),
        );
        const stored = getClient(deps.db, clientId)!;
        return oauthJson(c, 201, {
          client_id: clientId,
          client_id_issued_at: Math.floor(now().getTime() / 1000),
          client_name: stored.clientName,
          redirect_uris: stored.redirectUris,
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        });
      } catch (e) {
        if (e instanceof OAuthError) return reject(e.description ?? "Richiesta non valida", e.error);
        throw e;
      }
    },
  );

  app.post(
    "/oauth/token",
    bodyLimit({ maxSize: MAX_TOKEN, onError: (c) => oauthError(c, 413, "invalid_request", "Richiesta troppo grande") }),
    async (c) => {
      if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded"))
        return oauthError(c, 400, "invalid_request", "Il corpo deve essere application/x-www-form-urlencoded");
      const f = new URLSearchParams(await c.req.text());
      const get = (k: string) => f.get(k) ?? undefined;
      const clientId = get("client_id");
      if (!clientId) return oauthError(c, 400, "invalid_request", "client_id mancante");
      const client = getClient(deps.db, clientId);
      if (!client) return oauthError(c, 401, "invalid_client", "Client sconosciuto");
      const requested = get("resource");
      if (requested !== undefined && requested !== resource)
        return oauthError(c, 400, "invalid_target", "Risorsa non valida");
      try {
        const grantType = get("grant_type");
        let pair;
        if (grantType === "authorization_code") {
          const code = get("code");
          const redirectUri = get("redirect_uri");
          const codeVerifier = get("code_verifier");
          if (!code || !redirectUri || !codeVerifier)
            return oauthError(c, 400, "invalid_request", "Parametri mancanti");
          if (!client.redirectUris.includes(redirectUri) || !deps.config.redirectUris.includes(redirectUri))
            return oauthError(c, 400, "invalid_grant", "Indirizzo di ritorno non consentito");
          pair = exchangeCode(deps.db, { code, clientId, redirectUri, codeVerifier, resource }, now());
        } else if (grantType === "refresh_token") {
          const refreshToken = get("refresh_token");
          if (!refreshToken) return oauthError(c, 400, "invalid_request", "refresh_token mancante");
          pair = refresh(deps.db, { refreshToken, clientId, resource }, now());
        } else {
          return oauthError(c, 400, "unsupported_grant_type", "Tipo di concessione non supportato");
        }
        return oauthJson(c, 200, {
          access_token: pair.accessToken,
          token_type: "Bearer",
          expires_in: pair.expiresIn,
          refresh_token: pair.refreshToken,
          scope: pair.scope,
        });
      } catch (e) {
        if (e instanceof OAuthError) return oauthError(c, 400, e.error, e.description ?? "Richiesta non valida");
        logError(e);
        return oauthError(c, 500, "server_error", "Errore interno. Riprova tra poco.");
      }
    },
  );

  registerAuthorizeRoutes(app, deps, limiters);
  return { limiters };
}
