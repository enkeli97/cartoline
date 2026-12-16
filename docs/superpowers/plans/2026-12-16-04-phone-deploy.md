# Viaggi — Plan 4: phone access (OAuth + Funnel) and deploy to home-server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Antonio and Francesca each add Viaggi as a custom connector in Claude (Free plan) on the iPhone, sign in once with their own credentials, and Claude reads and writes their trips through `https://<host>.<tailnet>.ts.net/mcp`. The same process serves the web app to the tailnet on `:8443`. It runs unattended on home-server as a systemd service.

**Architecture:** One Node 24 process, two listeners (unchanged from Plans 2–3): `127.0.0.1:3000` web + JSON API (published only with `tailscale serve --https=8443`), and `127.0.0.1:3001` public surface (published with `tailscale funnel --https=443`), which now serves `/mcp`, `/oauth/*` and `/.well-known/*` only. `src/server/oauth/` is an in-process OAuth 2.1 authorization server written as Hono routes over SQLite tables. The MCP SDK's own auth handlers are Express-based (`server/auth/router.js` imports `express`), so we reuse only its Zod schemas from `@modelcontextprotocol/sdk/shared/auth.js` for metadata and client registration. Access and refresh tokens are opaque random strings, stored only as SHA-256 hashes. Passwords use `scrypt`. The server code is compiled with `tsc` on the Mac and shipped as a release directory. The server gets only production dependencies, so `better-sqlite3` is the only native module there. Everything that changes the server is a reviewed script in `deploy/` that **Antonio runs himself**. Each script defaults to a dry run and needs `--apply` to change anything.

**Tech Stack:** Node 24, TypeScript (`tsc` build), Hono + `@hono/node-server`, `@modelcontextprotocol/sdk` 1.32 (schemas + Streamable HTTP transport), `node:crypto` (`scrypt`, `timingSafeEqual`, `randomBytes`, `createHash`), Drizzle + better-sqlite3, Vitest, bash + systemd + Tailscale CLI.

**Spec:** `docs/superpowers/specs/2026-12-16-viaggi-app-design.md` sections 3, 5, 8, 9, 10, 12 (step 4). **Also binding:** `docs/superpowers/plans/2026-12-16-01-handoff.md` (Plan 4 items), GitHub issues #23 (OAuth), #24 (Funnel), #25 (systemd deploy), #26 (throttling, revision budget, logs).

**Branch:** one branch per issue (ruling R7), each PR'd in order: `23-oauth` (Tasks 3–6), `24-funnel` (Task 2, Task 8 tailscale part), `25-deploy` (Tasks 1, 8), `26-throttle` (Task 7). Task 9 is the go-live, run by Antonio. Tasks 1 and 2 come first, because every later task uses the config and the build.

## Spec deviations (to be written back into the spec in Task 8)

- §9 "implemented with the MCP SDK's auth helpers" becomes "Hono routes reusing the SDK's auth Zod schemas". The SDK helpers need Express.
- §10 deploy flow: there is no `git pull`/`npm run build`/`drizzle-kit migrate` on the server. The Mac builds and tests, then `rsync`s a release to `/opt/viaggi/releases/<sha>`. The server runs `npm ci --omit=dev`, then switches the `current` symlink and restarts the service. Migrations already run at startup in `openDb` (handoff).
- §11 `scripts/user-set-password.ts` reads the password from the terminal (no echo) or stdin, never from argv.
- §6.3 "keep everything, no pruning" becomes: keep everything while a trip is `idea`/`planned`/`ongoing`, or `done` for less than 12 months. Once a `done` trip's `endDate` is more than 12 months old, its history is pruned to the first and the last revision, after an automatic backup (Decision 2).

## Global Constraints

- **CPU:** Celeron N3050 (Airmont: SSE4.2/POPCNT, **no AVX**). No new runtime dependency with native code. `better-sqlite3` is the only `.node` file allowed in the production `node_modules` (checked by `deploy/verify-runtime.sh`). `tsx`/`esbuild`/`vite`/`rolldown` stay devDependencies and never run on the server.
- **Listeners:** `127.0.0.1` only, never `0.0.0.0`. Web `PORT` 3000, public `MCP_PORT` 3001. **No `funnel` command anywhere in the repo mentions 3000 or 8443** (static test).
- **Public surface (3001):** answers only `POST /mcp`, `GET /.well-known/oauth-protected-resource[/mcp]`, `GET /.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET|POST /oauth/authorize`, `POST /oauth/token`. Everything else 404 JSON `Risorsa non trovata`. Headers named `Tailscale-*` are **never** read on 3001 for identity. Tailnet requests to the funnel port do carry `Tailscale-User-Login`, and that header must make no difference.
- **Public URL:** issuer, metadata and the `resource` value come only from env `VIAGGI_PUBLIC_URL` (e.g. `https://home-server.<tailnet>.ts.net`, https, no path, no trailing slash), never from the request. The canonical resource is `${VIAGGI_PUBLIC_URL}/mcp`.
- **Production:** `NODE_ENV=production`. `loadConfig` refuses to start (Italian error, exit 1) if `VIAGGI_DEV_USER` or `VIAGGI_MCP_DEV_USER` is set, if `VIAGGI_PUBLIC_URL` is missing or not https, or if the redirect allowlist is empty. The MCP dev actor is also refused when `x-forwarded-for` or `tailscale-funnel-request` is present, or when the Host is not loopback.
- **Auth order on `/mcp`:** bearer check → body limit → body read. No byte of the body is read for an unauthenticated request. The actor is `llm:<userId>` and comes **only** from the token's grant.
- **Tokens:** access 3600 s; refresh 90 days, sliding (each rotation issues a new refresh token valid 90 days). Grant (chain) maximum 365 days. Refresh tokens rotate on every use. **Retry grace (Decision 4):** a refresh token used again within 30 s of its first use, by the same `client_id`, revokes the pair issued by that first use (its child access and refresh token, found through `parent_hash`) and issues a new pair; the grant survives and `securityLog("refresh_retry")` is written. Any later reuse, or a reuse by another client, revokes the whole grant (all its tokens) and answers `invalid_grant`. Authorization codes last 300 s, are single use and bound to `client_id`, `redirect_uri`, `code_challenge`, `resource`, user. Tokens, codes and refresh tokens are 32 random bytes, base64url, stored as `sha256` hex. **Nothing secret in clear in the DB.**
- **PKCE:** only `S256`. `plain` or a missing challenge is rejected. The challenge must be 43 base64url chars.
- **Redirect URIs:** exact-string allowlist from env `VIAGGI_OAUTH_REDIRECTS` (comma-separated), default `https://claude.ai/api/mcp/auth_callback`. It is enforced in DCR (every `redirect_uris` entry) and again in `/oauth/authorize` and `/oauth/token`. No loopback redirects in production (Decision 6).
- **DCR:** only `token_endpoint_auth_method: "none"`. JSON body ≤ 16 KiB. `client_name` ≤ 100 chars. At most 20 clients. Each registration first deletes clients older than 24 h that have no grant. At the cap → 400 `invalid_client_metadata`. Rate: 10 registrations per hour globally and 3 per hour per client IP → 429.
- **Login:** two users only (`users` + `user_credentials`). `scrypt` N=2^17, r=8, p=1, keylen 64, salt 16 B, `maxmem` 256 MiB. Stored as `scrypt$17$8$1$<salt b64>$<hash b64>`. Compared with `timingSafeEqual`. An unknown username still hashes against a fixed dummy hash. At most one hash runs at a time; with more than 4 waiting → 429. Limits: **5 failed attempts / 15 min per client IP** (the IP is then blocked for 15 min, correct password included) **and 10 failed attempts / 15 min per username** (that user is then blocked for 15 min). Client IP = the `X-Forwarded-For` value set by tailscaled (rightmost entry, must pass `net.isIP`), else `"local"`. 3001 binds loopback, so only tailscaled or local processes can reach it.
- **Write throttling (per grant):** 20 writes/min and 200 writes/hour. Over the limit a write tool returns `isError` with `Troppe modifiche in poco tempo: riprova tra <n> secondi.` and writes no revision. All `/mcp` requests per grant: 120/min → HTTP 429 JSON `Troppe richieste`.
- **Revision budget:** an MCP write is refused (`isError`, Italian) when the trip already has ≥ 2000 revisions or ≥ 200 MB of `snapshot_json`. The web app (two humans) is not limited.
- **Revision pruning (Decision 2, spec §6.3 changes):** once a day, trips with `status = "done"` whose `endDate` is more than 12 months before today keep only their first and last revision (lowest and highest id); every other revision row of that trip is deleted. Before deleting anything the job writes an online backup `<dir of VIAGGI_DB>/backups/pre-prune-<YYYY-MM-DD>.db`; if the backup fails nothing is deleted. Trips in any other status are never pruned. Checks and notes are untouched.
- **Logging:** no request logger. Never log bodies, `Authorization`, cookies, tokens, codes, passwords, query strings of `/oauth/*`. Only `logError` (existing) and `securityLog(event, fields)` with an allowlist of fields (`event`, `userId`, `clientId`, `ip`, `reason`).
- **Italian:** login page, OAuth `error_description`, every JSON `error`, CLI output. Code and OAuth `error` codes (RFC values) stay English.
- **Server:** service user `viaggi` (system, no shell, no home). Code in `/opt/viaggi/releases/<sha>` (owned by `antonio`, mode 755, not writable by `viaggi`), `/opt/viaggi/current` symlink. Data dir `/media/hdd-data/viaggi` on the exFAT HDD, access through group `hdd-data` (mount options; no per-file modes, see the Task 8 note). Env `/etc/viaggi/env` owned by `root:viaggi`, mode 640. **Never touch** Plex, Pi-hole/lighttpd, qBittorrent, Samba, vsftpd, sshd config, the Java app, or any existing `tailscale serve` entry other than ports 443 and 8443.
- **Claude's role on the server:** none with sudo. `deploy/preflight.sh` (read-only, no sudo) may be run by the `homeserver-ops` agent **only after Antonio approves**. Every other script under `deploy/` is run by Antonio.

## Review Focus

1. `/mcp` with no token, an expired token, a token of a revoked grant, or a token issued for another `resource` → 401 with `WWW-Authenticate: Bearer resource_metadata="…"`, the body is not read and no tool runs. With `Tailscale-User-Login: antonio@…` and no token it is still 401 (Task 6 tests `no body read without bearer`, `tailscale headers ignored on public listener`).
2. Refresh reuse: refresh A → B; using A again after 30 s → `invalid_grant` and B plus the live access token stop working; within 30 s from the same client → a new pair and B dead (Task 4 tests `reuse revokes the chain`, `retry within grace`).
3. Redirect URI outside the allowlist is refused in DCR, in `/oauth/authorize` (no redirect, Italian error page) and in `/oauth/token`. PKCE `plain` refused (Task 5 tests).
4. The sixth wrong login from one IP inside 15 min is blocked even with the right password. A different IP is unaffected until the per-username limit (Task 5 test `login lockout`).
5. Production config with any `*_DEV_USER` refuses to start. A dev actor with `x-forwarded-for` or `tailscale-funnel-request` → 401 (Task 2 tests).
6. `deploy/tailscale.sh` contains exactly one `funnel` invocation, to `http://127.0.0.1:3001` on 443. Port 3000 appears only in the `serve --https=8443` line. All mutating scripts are dry-run by default (Task 8 static tests). The `security-reviewer` signs off on Tasks 2, 5, 6, 8.
7. Migrations `0001` (FK indexes) and `0002` (OAuth tables) are additive. Old revision snapshots still restore (`data-migration-reviewer` on Tasks 1 and 3).
8. Pruning touches only `done` trips ended more than 12 months ago, keeps the first and last revision, and deletes nothing when the backup fails. The kept last revision still restores, and the Storico list of a pruned trip renders (Task 7 tests, `data-migration-reviewer` on Task 7).

---

## File Structure

```
tsconfig.build.json                 emit build: rootDir ".", outDir "dist/node", noEmit false; includes src/server, src/shared, scripts
src/server/paths.ts                 projectRoot(fromUrl): nearest ancestor dir with package.json; projectPath(...seg)
src/server/config.ts                loadConfig(env) → Config (prod guards, public URL, redirects)
src/server/db/index.ts              (modify) migrations folder via projectPath("drizzle")
src/server/db/schema.ts             (modify) FK indexes; userCredentials, oauthClients, oauthGrants, oauthCodes, oauthTokens
drizzle/0001_*.sql, 0002_*.sql      generated by drizzle-kit generate
src/server/oauth/password.ts        hashPassword, verifyPassword, DUMMY_HASH, hashing queue
src/server/oauth/store.ts           clients, codes, grants, tokens (pure DB functions, injectable clock)
src/server/oauth/rate-limit.ts      RateLimiter (fixed window, in-memory, injectable clock)
src/server/oauth/client-ip.ts       clientIp(headers)
src/server/oauth/metadata.ts        protectedResourceMetadata(cfg), authServerMetadata(cfg)
src/server/oauth/login-page.ts      renderLoginPage(opts), renderErrorPage(msg) — Italian HTML, no JS
src/server/oauth/routes.ts          registerOAuthRoutes(app, deps)
src/server/oauth/bearer.ts          bearerAuth(deps) Hono middleware → actor + grantId
src/server/log.ts                   securityLog(event, fields)
src/server/mcp/http.ts              (modify) OAuth routes, bearer, public host/origin, dev-actor guard
src/server/mcp/throttle.ts          WriteThrottle, revisionBudget(db, tripId)
src/server/trips/prune.ts           pruneDoneTrips(db, now, backup) (Decision 2)
src/server/mcp/tools/common.ts      (modify) ToolContext gains guardWrite(); write helpers call it
src/server/main.ts                  (modify) loadConfig, pass cfg to both apps
scripts/user-set-password.ts        CLI: set/reset a password (TTY no echo or --stdin)
scripts/oauth-revoke.ts             CLI: revoke all grants of a user (or one client)
scripts/db-backup.ts                CLI: online backup via better-sqlite3 db.backup() (used by deploy.sh)
deploy/preflight.sh                 read-only server checks (no sudo)
deploy/install-node.sh              Node 24 via NodeSource (dry run default)
deploy/setup-server.sh              user, dirs, env file, unit install (dry run default)
deploy/viaggi.service               systemd unit
deploy/env.example                  /etc/viaggi/env template
deploy/tailscale.sh                 serve 8443 → 3000, funnel 443 → 3001, status, off (dry run default)
deploy/deploy.sh                    Mac-side: test, build, rsync release, remote install, verify, backup, switch, restart
deploy/verify-runtime.sh            runs on server inside a release: node version, AVX-free check, better-sqlite3 load, native scan, scrypt timing
deploy/viaggi-admin.sh              server wrapper: runs a compiled CLI as user viaggi with /etc/viaggi/env
deploy/tailscale-acl.example.hujson ACL snippet: funnel nodeAttr for home-server only, Francesca → home-server:8443 only
tests/server/config.test.ts, tests/server/paths.test.ts, tests/server/db-indexes.test.ts
tests/server/oauth/*.test.ts, tests/server/mcp/auth-http.test.ts, tests/server/mcp/throttle.test.ts
tests/deploy/scripts.test.ts, tests/server/no-secret-logging.test.ts
```

---

### Task 1: Production runtime: tsc build, project paths, FK indexes (#25, handoff)

**Files:** Create `tsconfig.build.json`, `src/server/paths.ts`, `scripts/db-backup.ts`; modify `src/server/db/index.ts`, `src/server/main.ts` (static dir via `projectPath("dist","web")`), `src/server/db/schema.ts`, `package.json`; generate `drizzle/0001_*.sql`. Tests `tests/server/paths.test.ts`, `tests/server/db-indexes.test.ts`.

**Decision (handoff "pick one runtime approach"):** compile with `tsc`, not `tsx`. `tsx` brings `esbuild`, a native binary, which breaks the "better-sqlite3 only" rule. Node 24's type stripping would require rewriting every `.js` import to `.ts`. The build keeps the relative layout (`dist/node/src/server/...`), and paths are resolved by walking up to `package.json`, so the same code works from `src/` (tsx, tests) and from `dist/node/` (production).

**Interfaces:**
- `projectRoot(fromUrl?: string): string` (first ancestor containing `package.json`; throws `Error("package.json non trovato")`); `projectPath(...segments: string[]): string`.
- `package.json` scripts: `build:server` = `tsc -p tsconfig.build.json`; `build:all` = `npm run build && npm run build:server`; `start` = `node dist/node/src/server/main.js`; `dev:server` unchanged (tsx); `user:set-password`, `oauth:revoke`, `db:backup` (tsx, dev). `tsx` stays in devDependencies.
- `schema.ts` indexes: `days(trip_id)`, `stops(day_id)`, `places(stop_id)`, `guide_entries(trip_id)`, `bookings(trip_id)`, `notes(trip_id)`, `revisions(trip_id, id)`. Names `<table>_<cols>_idx`.
- `db-backup.ts --db <path> --out <file>` → `Backup salvato: <file> (<n> KB)`. Refuses to overwrite.

- [ ] Step 1: failing tests: `projectRoot` from a URL inside `src/server/db` and from a fake `dist/node/src/server/db` dir (temp tree with `package.json`) → same root; `openDb` on a fresh temp DB creates every index above (`PRAGMA index_list`); an existing DB migrated from `0000` with the Dublin import keeps every revision restorable (`revertToRevision` on the oldest non-creation revision succeeds); `db-backup` produces a readable copy.
- [ ] Step 2–4: RED, implement, `npx drizzle-kit generate`, GREEN; `npm run build:all` then `VIAGGI_DB=<tmp> node dist/node/src/server/main.js` starts and `/health` answers (manual, report output); `npm run typecheck`.
- [ ] Step 5: `data-migration-reviewer` on `0001`. Commit `chore(deploy): tsc build, project paths and foreign-key indexes`.

---

### Task 2: Config, production guards, public host (#24, #25)

**Files:** Create `src/server/config.ts`, `src/server/log.ts`; modify `src/server/main.ts`, `src/server/mcp/http.ts`; tests `tests/server/config.test.ts`, extend `tests/server/mcp/http.test.ts`.

**Interfaces:**
- `type Config = { nodeEnv: "production" | "development" | "test"; dbPath: string; port: number; mcpPort: number; publicUrl: string | null; publicHost: string | null; redirectUris: string[]; devUser?: string; mcpDevUser?: string }`.
- `loadConfig(env: Record<string, string | undefined>): Config`. Throws `ConfigError` (Italian) on: missing `VIAGGI_DB`; non-integer or out-of-range ports; in production: any `*_DEV_USER`, `VIAGGI_PUBLIC_URL` missing, not `https:`, with path/query/fragment, or `redirectUris` empty or containing a non-https URI. `main.ts` prints the message and exits 1.
- `createMcpApp(db, { config, ... })`: `allowedHosts` = loopback + `config.publicHost` (exact hostname, any port). `allowedOrigins` = loopback origins (dev) + `config.publicUrl`. The dev actor needs non-production **and** a loopback Host **and** no `x-forwarded-for` **and** no `tailscale-funnel-request`.
- `securityLog(event: "login_failed" | "login_locked" | "refresh_reuse" | "dcr_rejected" | "rate_limited" | "host_rejected", fields: { userId?: string; clientId?: string; ip?: string; reason?: string }): void`. One `console.warn` line of JSON with only those keys; values truncated to 100 chars.

- [ ] Step 1: failing tests: `production refuses dev users` (each var separately); `production requires https public url without path`; `public host accepted, unknown host 403, foreign origin 403`; `dev actor refused with x-forwarded-for`; `dev actor refused with tailscale-funnel-request`; `securityLog drops unknown fields`.
- [ ] Step 2–4: RED, implement, GREEN, typecheck.
- [ ] Step 5: Commit `feat(mcp): production config guards and public host`.

---

### Task 3: Credentials and OAuth tables, password hashing, set-password CLI (#23)

**Files:** Create `src/server/oauth/password.ts`, `scripts/user-set-password.ts`; modify `schema.ts`; generate `drizzle/0002_*.sql`; tests `tests/server/oauth/password.test.ts`, `tests/scripts/user-set-password.test.ts`.

**Tables (all new; nothing in the plan/revision tables changes):**
- `user_credentials(user_id PK → users.id cascade, password_hash, updated_at)`.
- `oauth_clients(client_id PK, client_name, redirect_uris_json, created_at, last_used_at)`.
- `oauth_grants(id PK, client_id → oauth_clients cascade, user_id → users cascade, resource, scope, created_at, expires_at, revoked_at, revoked_reason)`; index `(user_id)`, `(client_id)`.
- `oauth_codes(code_hash PK, client_id, user_id, redirect_uri, code_challenge, resource, scope, expires_at, used_at)`.
- `oauth_tokens(token_hash PK, grant_id → oauth_grants cascade, kind 'access'|'refresh', parent_hash (nullable: the refresh token whose use issued this token), expires_at, used_at, revoked_at, created_at)`; index `(grant_id)`, `(parent_hash)`.

**Interfaces:**
- `hashPassword(plain: string): Promise<string>`; `verifyPassword(plain: string, stored: string | null): Promise<boolean>` (`null` → verify against `DUMMY_HASH`, return false). Uses `crypto.scrypt` (async), `timingSafeEqual`. Password length 12–200, else `BadRequestError("La password deve avere tra 12 e 200 caratteri")`.
- `setPassword(db, userId, plain): Promise<void>`; `getPasswordHash(db, username): string | null`. Usernames are `users.id` (`antonio`, `francesca`).
- Internal `hashQueue`: concurrency 1, max 4 waiting, else throws `TooBusyError`.
- CLI `npm run user:set-password -- --user <id> [--db <path>] [--stdin]`: prompts `Nuova password:` / `Ripeti la password:` with no echo; `--stdin` reads one line. It never accepts the password as an argument (an unknown `--password` flag errors). Output `Password di <name> impostata.`

- [ ] Step 1: failing tests: hash format regex `^scrypt\$17\$8\$1\$`; verify true/false; unknown user → false and takes ≥ 50 % of a real verify's time (loose timing guard); DB contains no plaintext (grep the temp DB file bytes for the password); CLI via `--stdin` sets a password; `--password x` → error and exit code 1; queue rejects the 6th concurrent hash.
- [ ] Step 2–4: RED, implement, `drizzle-kit generate`, GREEN.
- [ ] Step 5: `data-migration-reviewer` on `0002`. Commit `feat(oauth): credentials, oauth tables and set-password cli`.

---

### Task 4: OAuth store: clients, codes, grants, rotating tokens (#23)

**Files:** Create `src/server/oauth/store.ts`, `scripts/oauth-revoke.ts`; tests `tests/server/oauth/store.test.ts`.

**Interfaces** (all take `now: Date` for tests; ids `randomBytes(16)` base64url; secrets `randomBytes(32)` base64url, stored `sha256` hex):
- `registerClient(db, meta: { clientName?: string; redirectUris: string[] }, allow: string[], now): { clientId }`. Prunes clients > 24 h old without grants. Cap of 20 → `OAuthError("invalid_client_metadata", "Troppi client registrati")`. A URI not in `allow` → `OAuthError("invalid_redirect_uri", ...)`.
- `getClient(db, clientId): Client | null`.
- `issueCode(db, p: { clientId; userId; redirectUri; codeChallenge; resource; scope }, now): string` (300 s).
- `redeemCode(db, p: { code; clientId; redirectUri; codeVerifier; resource? }, now): { userId; resource; scope }`. Single use (`used_at`). S256 check `base64url(sha256(verifier)) === challenge`. A second use of a code revokes any grant created from it. Failures → `OAuthError("invalid_grant")`.
- `createGrant(db, { clientId; userId; resource; scope }, now): TokenPair` where `TokenPair = { accessToken; refreshToken; expiresIn: 3600; scope }`.
- `refresh(db, { refreshToken; clientId; resource? }, now): TokenPair`. Unknown or expired → `invalid_grant`. Already used less than 30 s ago by the same client → revoke its children (`parent_hash`), issue a new pair, `securityLog("refresh_retry")`. Already used otherwise → revoke grant (`revoked_reason: "refresh_reuse"`), `securityLog("refresh_reuse")`, `invalid_grant`. Otherwise mark used, issue a new pair with `parent_hash`, extend refresh 90 days, never past the grant's `expires_at` (365 d).
- `authenticateAccessToken(db, token, resource, now): { userId; grantId } | null`. Checks kind, expiry, grant not revoked, `grant.resource === resource`.
- `revokeUserGrants(db, userId, clientId?): number`; `purgeExpired(db, now): void` (called hourly by a `setInterval(...).unref()` in `main.ts`).
- CLI `npm run oauth:revoke -- --user <id> [--client <id>] [--db]` → `Revocate <n> autorizzazioni di <name>.`

- [ ] Step 1: failing tests: full code → grant → access valid; `access expires after 3600 s`; `code is single use` (second redeem fails and revokes the grant); wrong verifier → `invalid_grant`; `reuse revokes the chain` (A→B, reuse A after 31 s → B and its access token dead, grant revoked); `retry within grace` (A→B, reuse A after 10 s by the same client → C issued, B and its access token dead, grant alive, C works); `retry within grace from another client revokes`; refresh past 90 d idle fails, at 89 d works; grant capped at 365 d; token for other resource → null; `registerClient` cap and prune; DB rows contain no raw token (compare with returned strings); `revokeUserGrants` kills live tokens.
- [ ] Step 2–4: RED, implement, GREEN. Step 5: commit `feat(oauth): grants and rotating hashed tokens`.

---

### Task 5: OAuth HTTP endpoints and Italian login page (#23)

**Files:** Create `src/server/oauth/{routes,metadata,login-page,rate-limit,client-ip}.ts`; tests `tests/server/oauth/flow.test.ts`, `tests/server/oauth/rate-limit.test.ts`.

**Interfaces:**
- `class RateLimiter { constructor(opts: { limit: number; windowMs: number; now?: () => number }); hit(key): { ok: boolean; retryAfterS: number }; peek(key); reset(key) }` (fixed window, Map, entries swept on access, max 10 000 keys).
- `clientIp(h: Headers): string`.
- `protectedResourceMetadata(cfg)` → `{ resource: "<pub>/mcp", authorization_servers: ["<pub>"], scopes_supported: ["viaggi"], bearer_methods_supported: ["header"], resource_name: "Viaggi" }`, served at `/.well-known/oauth-protected-resource/mcp` **and** `/.well-known/oauth-protected-resource`.
- `authServerMetadata(cfg)` → `{ issuer: "<pub>", authorization_endpoint: "<pub>/oauth/authorize", token_endpoint: "<pub>/oauth/token", registration_endpoint: "<pub>/oauth/register", response_types_supported: ["code"], grant_types_supported: ["authorization_code","refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["viaggi","offline_access"] }`. `client_id_metadata_document_supported` is **not** advertised, so Claude falls back to DCR. Both documents are validated in tests with the SDK's `OAuthProtectedResourceMetadataSchema` / `OAuthMetadataSchema`.
- `POST /oauth/register` (JSON; parsed with `OAuthClientMetadataSchema`) → 201 `{ client_id, client_id_issued_at, client_name, redirect_uris, grant_types: ["authorization_code","refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }`.
- `GET /oauth/authorize`: validates `response_type=code`, known `client_id`, `redirect_uri` registered and in the allowlist, `code_challenge_method=S256`, a challenge, `resource` (absent or canonical). An invalid client or redirect gives a 400 Italian error page and **never redirects**. Other errors redirect with `error=invalid_request` + `state`. On success it stores a pending request (in-memory, random 32 B id, 10 min, max 100) and renders the login form with only that id hidden.
- `POST /oauth/authorize` (form: `request_id`, `username`, `password`): rate-limit check → `verifyPassword` → on success `issueCode`, then a 302 to `redirect_uri?code=…&state=…` and the pending request is deleted. On failure the form is shown again with `Nome utente o password non corretti.`. When locked: `Troppi tentativi. Riprova tra 15 minuti.` (429).
- `POST /oauth/token` (`application/x-www-form-urlencoded` only, ≤ 8 KiB): `authorization_code` | `refresh_token`. Response `{ access_token, token_type: "Bearer", expires_in: 3600, refresh_token, scope }`. Errors are RFC 6749 JSON `{ error, error_description }` (Italian description); `invalid_grant` for any bad or used code or refresh. `Cache-Control: no-store` on all OAuth responses.
- Login page (HTML, no JS, system fonts, mobile width): title `Accedi a Viaggi`; text `Claude (<redirect hostname>) chiede di leggere e modificare i tuoi viaggi.`; fields `Nome utente`, `Password`; button `Accedi`. Headers `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'`, `Referrer-Policy: same-origin` (not `no-referrer`: that makes browsers post the form with `Origin: null`, which the Origin guard refuses), `X-Content-Type-Options: nosniff`.

- [ ] Step 1: failing tests (via `app.request`, fixed clock): metadata validates with the SDK schemas; `full flow with PKCE S256` (register → authorize GET → POST credentials → 302 with code+state → token → refresh); `plain rejected`; `missing challenge rejected`; `redirect outside allowlist rejected in DCR, authorize and token`; `token endpoint rejects JSON body`; `DCR rate limit` (11th in an hour → 429) and cap; `login lockout` (5 wrong → 6th with right password 429; other IP ok; 10 wrong across IPs → user locked); `pending request expires`; `login page is Italian and has CSP`; `no secret in any response header or log` (spy on console).
- [ ] Step 2–4: RED, implement, GREEN, typecheck.
- [ ] Step 5: `security-reviewer` on `src/server/oauth`. Commit `feat(oauth): authorization server endpoints and login page`.

---

### Task 6: Bearer auth on /mcp and the public surface (#23, #24)

**Files:** Create `src/server/oauth/bearer.ts`; modify `src/server/mcp/http.ts`, `src/server/main.ts`; test `tests/server/mcp/auth-http.test.ts`.

**Interfaces:**
- `bearerAuth(deps: { db; config; now? }): MiddlewareHandler`. Reads only `Authorization: Bearer <token>` (case-insensitive scheme, token ≤ 256 chars). Query or cookie tokens are ignored. Sets `actor = { userId }` and `grantId`. On failure → 401 `{ error: "Accesso non autorizzato" }` + `WWW-Authenticate: Bearer resource_metadata="<pub>/.well-known/oauth-protected-resource/mcp", scope="viaggi"` (plus `error="invalid_token"` when a token was sent).
- `/mcp` chain: host/origin guard → `bearerAuth` (production) or dev actor (dev, Task 2 rules) → request limiter per grant (120/min → 429) → `bodyLimit` 1 MiB → handler. OAuth routes are mounted on the same app; everything else → 404.
- `main.ts`: `createMcpApp(db, { config })`. Startup logs both listeners and the public URL; it never logs env values.

- [ ] Step 1: failing tests: `no body read without bearer` (request body stream that throws when read → still 401); `expired token 401 with WWW-Authenticate`; `token for other resource 401`; `revoked grant 401`; `valid token → tools/call add_note writes author llm:francesca`; `tailscale headers ignored on public listener`; `query access_token ignored`; `GET /api/trips and / on 3001 → 404`; `121st request in a minute → 429`.
- [ ] Step 2–4: RED, implement, GREEN; manual: local run with `NODE_ENV=production VIAGGI_PUBLIC_URL=https://example.invalid`, `curl -i 127.0.0.1:3001/mcp -H 'Host: example.invalid'` → 401 with header (report output).
- [ ] Step 5: `security-reviewer` on `src/server/mcp/http.ts` + `bearer.ts`. Commit `feat(mcp): oauth bearer auth on the public listener`.

---

### Task 7: Write throttling, revision budget, pruning of old trips, log hygiene (#26)

**Files:** Create `src/server/mcp/throttle.ts`, `src/server/trips/prune.ts` (test `tests/server/trips/prune.test.ts`); modify `src/server/main.ts` (daily timer, `.unref()`, first run 5 min after start); modify `src/server/mcp/tools/common.ts` (and the write tools' registration helper), `src/server/mcp/server.ts` (`createMcpServer(db, actor, opts?: { throttle?: WriteThrottle })`); tests `tests/server/mcp/throttle.test.ts`, `tests/server/no-secret-logging.test.ts`.

**Interfaces:**
- `class WriteThrottle { constructor(opts?: { perMinute?: 20; perHour?: 200; now?: () => number }); take(key: string): { ok: true } | { ok: false; retryAfterS: number } }`. Key = `grantId` (dev: `dev:<userId>`). One process-wide instance created in `createMcpApp`.
- `revisionBudget(db, tripId): { count: number; bytes: number; ok: boolean }`. Limits are 2000 revisions / 200 MB; the check is one `SELECT count(*), sum(length(snapshot_json)) FROM revisions WHERE trip_id = ?` (uses the Task 1 index).
- `ctx.guardWrite(tripId?: string): void` throws `RateLimitedError` / `BadRequestError("Questo viaggio ha troppe revisioni: chiedi ad Antonio di fare pulizia")`, mapped by `respond` to `isError` Italian text. It is called first in every tool annotated `WRITE`/`DESTRUCTIVE`, and in `add_note` (throttle only, no budget).
- `pruneDoneTrips(db, now: Date, backup: (file: string) => Promise<void>): Promise<{ trips: number; deleted: number }>`. Eligible: `status = "done"` and `endDate` < `now` minus 12 calendar months, and more than 2 revisions. With no eligible trip it returns `{0,0}` and makes no backup. Otherwise it awaits `backup("pre-prune-<YYYY-MM-DD>.db")` first (an existing file of that day is reused, not overwritten), then deletes in one transaction per trip. `main.ts` wires `backup` to the `db-backup` helper of Task 1 into `<dir of VIAGGI_DB>/backups/` and logs one line `Storico sfoltito: <n> viaggi, <m> revisioni` when something was deleted.
- No-logging test: scans `src/server/**/*.ts` for `console.` calls and allows only `logError`, `securityLog`, and the startup lines in `main.ts`. Runtime spy: a full OAuth flow + MCP call writes nothing containing the password, token, code or body text to `console.*`.

- [ ] Step 1: failing tests: 21st write in a minute → `isError` Italian, revision count unchanged, `list_trips` still works; hour limit; budget refusal with a seeded 2000-revision trip; revert on a budget-limited trip still refused via MCP but allowed via web API; `prune keeps first and last revision of a done trip ended 13 months ago`; `prune skips done trip ended 11 months ago and ongoing trips`; `prune makes no change when backup throws`; `no backup when nothing is eligible`; `pruned trip: list_revisions and the web history list work and the last revision restores`; log scan and spy.
- [ ] Step 2–4: RED, implement, GREEN. Update spec §6.3 (see Spec deviations).
- [ ] Step 5: `data-migration-reviewer` on `prune.ts`. Commit `feat(mcp): per-grant write throttling, revision budget and pruning of old trips`.

---

### Task 8: deploy/ scripts, systemd unit, Tailscale script, spec update (#24, #25)

**Files:** Create everything under `deploy/` (see File Structure) and `tests/deploy/scripts.test.ts`; modify the spec §9–§11 per "Spec deviations".

**Changes after the server check (2026-12-16, #48).** The read-only check found Ubuntu 22.04.5, no Node, no gcc/make, no `sqlite3` CLI, no Docker, Tailscale 1.106.5, no serve/funnel config, and `/media/hdd-data` as a root-owned exFAT disk. Antonio first chose `/var/lib/viaggi`; on 2026-12-17, after enabling group writes on the HDD (automount, `gid=999(hdd-data)`, `fmask=0002`, `dmask=0002`), he chose to keep everything on `/media/hdd-data/viaggi` (DB and backups), accepting that exFAT has no per-file modes and that the disk is the Samba share `[data]`. The unit has `SupplementaryGroups=hdd-data`, `ReadWritePaths=/media/hdd-data/viaggi`, `RequiresMountsFor=/media/hdd-data/viaggi`; `setup-server.sh` runs `usermod -aG hdd-data viaggi` and never chowns or chmods on the HDD; `verify-runtime.sh` tests WAL there. Offsite copies are #28. `install-node.sh` also installs `rsync`, `make`, `g++`, `python3` when missing. The scripts share `deploy/lib.sh`. `viaggi-admin.sh` is self-contained and installed root-owned as `/usr/local/sbin/viaggi-admin` by `setup-server.sh` (root never runs scripts from a release dir); it drops to `viaggi` with `runuser`, `umask 077` and a clean environment. The unit adds `IPAddressDeny=any` + `IPAddressAllow=localhost`, `SystemCallFilter=@system-service`, an empty capability set and the other `Protect*` options, and drops `AF_INET6`. `tailscale.sh up` refuses to run if 8443 is already public and verifies the result afterwards. `deploy.sh` checks `/health` over ssh on `127.0.0.1:3000` (serve may not exist at the first deploy), runs `check:web` too, fixes release modes on the server (`chmod -R go+rX`: the Mac's openrsync ignores `--chmod`), deletes a release whose install or verification failed, and switches `current` atomically (`mv -T`). Allowed paths for the scripts: `/opt/viaggi`, `/etc/viaggi`, `/media/hdd-data/viaggi`, `/usr/local/sbin/viaggi-admin`, `/etc/systemd/system/viaggi.service`, `/etc/apt/sources.list.d/nodesource*`, plus `usermod -aG hdd-data viaggi`. Only `install-node.sh` and `setup-server.sh` become root. Pre-deploy backups are not rotated yet (#28). The go-live is #49.

**Common script rules:** `#!/usr/bin/env bash`, `set -euo pipefail`. Default mode is a **dry run** that prints each command it would run (prefixed `[dry-run]`). `--apply` executes. `--help` in Italian. Scripts refuse to run as root unless they need it (`setup-server.sh`, `install-node.sh` re-exec through `sudo` only with `--apply`, after showing the plan). They must pass `shellcheck` (the test is skipped if shellcheck is missing). They never use `systemctl stop|restart|disable` on any unit other than `viaggi`, and never edit files outside `/opt/viaggi`, `/etc/viaggi`, `/etc/systemd/system/viaggi.service`, `/media/hdd-data/viaggi`, `/etc/apt/sources.list.d/nodesource*`.

- `preflight.sh` (read-only, no sudo, safe for `homeserver-ops` with approval). It prints OK/WARN/FAIL for: OS release; `grep -c avx /proc/cpuinfo` = 0 and `sse4_2` present (records the no-AVX fact); RAM/disk (`free -m`, `df -h / /media/hdd-data`); `/media/hdd-data` mounted; `node -v` (≥ 24 or missing), `npm -v`; build tools present (`make`, `g++`, `python3`, only needed if the better-sqlite3 prebuild download fails); `tailscale version`, `tailscale status --self` DNS name; `tailscale serve status` and `tailscale funnel status` (must be empty or only our ports); `ss -ltn` for 3000/3001/443/8443 free or ours; `id viaggi`; `/opt/viaggi`, `/etc/viaggi/env` modes; the DB file mode when present; `systemctl is-active` baseline for `viaggi`, `plexmediaserver`, `pihole-FTL`, `lighttpd`, `smbd`, `vsftpd`, `qbittorrent-nox*` (read only, to compare after go-live). It never prints env file contents.
- `install-node.sh [--apply]`: no-op if `node -v` ≥ 24. Otherwise NodeSource `setup_24.x` (downloaded to a temp file, sha256 printed for Antonio to inspect, then run), then `apt-get install -y nodejs`.
- `setup-server.sh [--apply] --public-url https://<host>.<tailnet>.ts.net`: `useradd --system --no-create-home --shell /usr/sbin/nologin viaggi`; `install -d -o viaggi -g viaggi -m 700 /media/hdd-data/viaggi /media/hdd-data/viaggi/backups`; `install -d -o antonio -g antonio -m 755 /opt/viaggi/releases`; writes `/etc/viaggi/env` from `env.example` (root:viaggi 640) only if absent; installs `viaggi.service`, `systemctl daemon-reload`, `enable` (no start). Idempotent.
- `viaggi.service`: `User=viaggi`, `Group=viaggi`, `EnvironmentFile=/etc/viaggi/env`, `WorkingDirectory=/opt/viaggi/current`, `ExecStart=/usr/bin/node dist/node/src/server/main.js`, `Restart=on-failure`, `RestartSec=5`, `UMask=0077`, `RequiresMountsFor=/media/hdd-data/viaggi`, `After=network-online.target tailscaled.service`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ReadWritePaths=/media/hdd-data/viaggi`, `ProtectHome=yes`, `PrivateTmp=yes`, `PrivateDevices=yes`, `ProtectKernelTunables=yes`, `ProtectControlGroups=yes`, `RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`, `MemoryMax=512M`, `CPUWeight=50` (Plex keeps priority), `Nice=5`.
- `env.example`: `NODE_ENV=production`, `VIAGGI_DB=/media/hdd-data/viaggi/viaggi.db`, `PORT=3000`, `MCP_PORT=3001`, `VIAGGI_PUBLIC_URL=https://home-server.<tailnet>.ts.net`, `VIAGGI_OAUTH_REDIRECTS=https://claude.ai/api/mcp/auth_callback`. No `*_DEV_USER`.
- `tailscale.sh [--apply] [status|up|off]`: `up` runs exactly `tailscale serve --bg --https=8443 http://127.0.0.1:3000` and `tailscale funnel --bg --https=443 http://127.0.0.1:3001`. `off` runs `tailscale funnel --https=443 off` and `tailscale serve --https=8443 off`. `status` runs both `status` commands. Before `up` it aborts if `serve status` shows another target on 443 or 8443. Any other port is left alone.
- `deploy.sh [--apply]` (runs **on the Mac**): it requires a clean git tree and `npm test` + `npm run typecheck` green, then `npm run build:all`. It assembles `release/` (`dist/`, `drizzle/`, `legacy/`, `package.json`, `package-lock.json`, `deploy/verify-runtime.sh`, `deploy/viaggi-admin.sh`) and `rsync`s it to `antonio@home-server:/opt/viaggi/releases/<git sha>`. Over ssh it runs `npm ci --omit=dev` and `verify-runtime.sh`. Then `ssh -t` runs `sudo deploy/viaggi-admin.sh db-backup` (if the DB exists), `ln -sfn` of `current`, and `sudo systemctl restart viaggi`. It finishes with `curl -fsS https://home-server.<tailnet>.ts.net:8443/health`. It keeps the last 3 releases, and `deploy.sh --rollback` points `current` back to the previous one. No `drizzle-kit`, no `git pull` on the server. Antonio types his sudo password in the `ssh -t` session.
- `verify-runtime.sh` (inside a release dir, no sudo): `node -v` major 24; `node -e` opens `better-sqlite3` `:memory:` and prints `sqlite_version()`; `find node_modules -name '*.node'` lists only paths under `better-sqlite3/`; times one `scrypt` hash with the production parameters (WARN if > 2 s). Exits non-zero on failure.
- `viaggi-admin.sh <set-password|set-login|import-dublino|oauth-revoke|db-backup> [args]`: `sudo -u viaggi` with the env file loaded, runs `node /opt/viaggi/current/dist/node/scripts/<cli>.js --db "$VIAGGI_DB" ...`. Passwords only interactively.

- [ ] Step 1: failing static tests (`tests/deploy/scripts.test.ts`): `no funnel line mentions 3000 or 8443`; `exactly one funnel up command, to 127.0.0.1:3001 on 443`; `unit runs as viaggi with NODE_ENV from env file, UMask 0077, no DEV_USER`; `env.example has NODE_ENV=production and no DEV_USER`; `every mutating script defaults to dry run` (running each with `bash script --help` and with no args under a PATH where `sudo`, `systemctl`, `tailscale`, `useradd`, `apt-get`, `ssh`, `rsync` are stubs that record calls → no recorded calls without `--apply`); `no script references plex|pihole|lighttpd|smb|vsftpd|qbittorrent except preflight's read-only is-active list`; shellcheck clean.
- [ ] Step 2–4: RED, implement, GREEN. Update spec §9–§11.
- [ ] Step 5: `security-reviewer` on `deploy/`. Commit `chore(deploy): systemd unit, tailscale script and reviewed deploy scripts`.

---

### Task 9: Go-live checklist (Antonio runs it; #23, #24, #25 acceptance)

No code. The implementer prepares this list as a PR comment / issue checklist. **Claude does not ssh.** Steps marked (H) may be done by the `homeserver-ops` agent only after Antonio approves that specific step. All others are Antonio's.

- [ ] 1 (H) Run `deploy/preflight.sh` on home-server (copy it with `scp`, run as `antonio`, no sudo). Save the output, including the baseline of other services.
- [ ] 2 Tailscale admin console: MagicDNS and HTTPS certificates on; `funnel` nodeAttr for home-server only (Decision 11); note the DNS name `home-server.<tailnet>.ts.net`. Invite Francesca to the tailnet as a user (Decision 9) and add an ACL grant that lets her reach only `home-server:8443`; Antonio's own access stays as it is. Task 8 ships the snippet as `deploy/tailscale-acl.example.hujson` (comments in Italian).
- [ ] 3 `deploy/install-node.sh` (dry run, read it, then `--apply`).
- [ ] 4 `deploy/setup-server.sh --public-url https://home-server.<tailnet>.ts.net` dry run → `--apply`. Check `/etc/viaggi/env`.
- [ ] 5 From the Mac: `deploy/deploy.sh` dry run → `--apply`. `verify-runtime.sh` must report better-sqlite3 loaded and no other `.node` files. The service then starts with an empty DB.
- [ ] 6 `viaggi-admin.sh import-dublino`; `set-login` for both real Tailscale logins; `set-password --user antonio`, `--user francesca` (Francesca types her own).
- [ ] 7 `deploy/tailscale.sh status`, then `up` dry run → `--apply`. `tailscale funnel status` shows only `443 → http://127.0.0.1:3001`; `serve status` shows `8443 → http://127.0.0.1:3000`.
- [ ] 8 From the iPhone on **mobile data with Tailscale off**: `https://<host>/` and `/api/trips` → 404; `/mcp` → 401 with `WWW-Authenticate`; `/.well-known/oauth-protected-resource/mcp` → JSON; `https://<host>:8443/` unreachable.
- [ ] 9 With Tailscale on: `https://<host>:8443` shows Dublino as Antonio; Francesca (tailnet member) sees it as Francesca and cannot reach Plex, Samba or Pi-hole on home-server; `/health` ok from the Mac.
- [ ] 10 Claude app (Antonio's Free account): Impostazioni → Connettori → Aggiungi connettore personalizzato, URL `https://<host>/mcp`, no client id/secret → login page shows `claude.ai` → sign in. Ask "Quali viaggi ho?" → `list_trips`. Ask a small change ("aggiungi una nota alla Guinness Storehouse") → note author `llm:antonio`. Ask a plan change, check Storico shows `llm:antonio` with the summary, then ask Claude to undo it.
- [ ] 11 Same with Francesca's own Claude Free account → actor `llm:francesca`. (Free = one custom connector each; Viaggi uses it.)
- [ ] 12 Next day (access token expired): Claude still works without signing in again (refresh rotation). If it asks to reconnect, check the journal for `refresh_reuse` or `refresh_retry` (Decision 4).
- [ ] 13 Wrong password 6 times from the phone → lockout message in Italian; after 15 min it works.
- [ ] 14 (H) Read-only after checks: `ls -l /media/hdd-data/viaggi` (`-rw-------` viaggi), `systemctl show viaggi -p Environment` has no `DEV_USER`, `systemctl is-active` baseline unchanged for Plex, Pi-hole, lighttpd, Samba, vsftpd, qBittorrent; `journalctl -u viaggi` has no tokens or bodies. `sudo systemctl kill viaggi` (Antonio) → it restarts.
- [ ] 15 Close #23, #24, #25, #26 with links to the evidence. #28 (backups) stays for Plan 5; `deploy.sh` already takes a backup before each deploy.

---

## Issue mapping

| Task | Issues |
|---|---|
| 1 Build, paths, FK indexes | #25 (runtime items 2–4) |
| 2 Config + prod guards + public host | #24 (items 3–5), #25 (item 5) |
| 3 Credentials + tables + set-password | #23 (items 5, 7, 9) |
| 4 OAuth store | #23 (item 4) |
| 5 OAuth endpoints + login | #23 (items 1–3, 5–6) |
| 6 Bearer on /mcp, public routing | #23 (item 8), #24 (items 4, 6) |
| 7 Throttle, revision budget, logs | #26 |
| 8 deploy/ scripts, unit, tailscale | #24 (items 1–2, 7), #25 (items 1, 5–8, 10) |
| 9 Go-live | acceptance of #23, #24, #25 (item 9) |

No new issue is required. The pruning job (Decision 2) is part of #26.

## Research notes (checked 2026-12-16)

- MCP authorization spec 2025-11-25 (https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). Servers MUST serve RFC 9728 protected resource metadata, through `WWW-Authenticate: Bearer resource_metadata=…` on 401 or at `/.well-known/oauth-protected-resource[/<path>]`. The AS MUST offer RFC 8414 or OIDC discovery. Clients MUST use PKCE S256 and refuse when `code_challenge_methods_supported` is absent. Clients send RFC 8707 `resource`, and servers MUST check the token audience. Tokens are never in the query string. Public clients MUST get rotated refresh tokens. DCR is a MAY ("backwards compatibility"); CIMD is a SHOULD.
- Claude connector auth (https://claude.com/docs/connectors/building/authentication). Supports DCR and CIMD by default, and uses CIMD only when the AS advertises `client_id_metadata_document_supported: true` **and** `none`, otherwise DCR. Hosted callback is exactly `https://claude.ai/api/mcp/auth_callback`; Claude Code uses loopback on any port. PKCE S256 is always sent. It needs a 401 to start; `resource` in the metadata must equal the URL entered; only the first `authorization_servers` entry is used. It appends `offline_access` if the AS lists it. `/token` must accept form-urlencoded; dead refresh → `invalid_grant`. Endpoint timeouts: 10 s, refresh 30 s. DCR = public client. OAuth requests come from Anthropic's published egress range. Some user reports also mention `https://claude.com/api/mcp/auth_callback` (**unverified**, so it is configurable through `VIAGGI_OAUTH_REDIRECTS`).
- Tailscale Funnel (https://tailscale.com/kb/1223/funnel): ports 443, 8443, 10000 only. Needs MagicDNS, HTTPS certs and the `funnel` nodeAttr. Bandwidth limits are not published. Serve (https://tailscale.com/kb/1312/serve): Funnel traffic carries no identity headers. Serve and funnel cannot share a port; the latest command for a port wins.
- tailscaled reverse proxy (`ipn/ipnlocal/serve.go`, main branch): `Out.Host = In.Host` (Host preserved, so the allowlist uses the ts.net name). `X-Forwarded-For` is **Set** (client values replaced) to the connection's source address. It always deletes inbound `Tailscale-User-*`/`Tailscale-Funnel-Request` variants, sets `Tailscale-Funnel-Request: ?1` on funnel requests, and adds identity headers for tailnet (non-funnel) requests. **Unverified:** that the source address on funnel requests is the public client IP rather than an ingress relay IP. The go-live step 13 lockout test plus the per-username limit cover both cases.
- CLI syntax `tailscale serve|funnel --bg --https=<port> <target>` and `--https=<port> off` is from the v1.52+ CLI reference, **not re-verified here**. `preflight.sh` prints `tailscale version`, and Antonio checks `tailscale funnel --help` before `--apply`.
- No-AVX facts: the N3050 has SSE4.2/POPCNT (x86-64-v2), so Node 24 binaries run. Whether the better-sqlite3 13.x prebuilt binary works without AVX is **verified only by `verify-runtime.sh` at go-live**. If the prebuilt binary fails, `npm ci` falls back to a source build that needs `make g++ python3` (preflight reports them).

## Decisions (Antonio, 2026-12-16)

1. **Login limits:** per IP (5 failures / 15 min) **and** per username (10 / 15 min). Accepted: a stranger can lock a user out of the login page for 15 min, but an already connected connector keeps working.
2. **Revision retention:** prune `done` trips whose `endDate` is more than 12 months old, keeping the first and last revision, after an automatic backup. The 2000 revisions / 200 MB budget on MCP writes stays as a guard against a looping client. Spec §6.3 changes (Task 7).
3. **Throttle numbers:** 20 writes/min and 200/h per grant; 120 MCP requests/min. Accepted.
4. **Refresh reuse:** 30-second retry grace for the same client; after that, reuse revokes the grant (Task 4).
5. **Refresh lifetime:** 90 days idle, 365 days maximum.
6. **Claude Code against the public server:** no. Only `https://claude.ai/api/mcp/auth_callback` (configurable); the Mac keeps using the local dev server.
7. **Anthropic egress-IP allowlist:** no.
8. **Layout:** service user `viaggi`, `/opt/viaggi`, built on the Mac and copied with rsync. Accepted.
9. **Francesca:** joins Antonio's tailnet as a user, with an ACL that opens only `home-server:8443` to her.
10. **Node install:** NodeSource apt repo, pinned to the 24.x line.
11. **Funnel ACL:** `funnel` nodeAttr for home-server only.
