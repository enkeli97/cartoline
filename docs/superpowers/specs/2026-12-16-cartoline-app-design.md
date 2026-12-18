# Cartoline — private travel guide & diary: design

> **Renamed (#71).** The app is now called Cartoline. Read `VIAGGI_*` as `CARTOLINE_*`, the `viaggi` user, unit, nftables table and Tailscale tag as `cartoline`, and `/opt/viaggi`, `/etc/viaggi`, `/media/hdd-data/viaggi`, `viaggi.db`, `viaggi-admin` with `cartoline` in place of `viaggi`. The rest of this document is kept as written.

Date: 2026-12-16 · Status: approved by Antonio (2026-12-16). No trip scheduled, so the delivery order in section 12 stands.

## 1. Intent

Today there is one hand-made page, `dublino_26_antonio_francesca.html`, a single-file guide for the Dublin trip (10–12 Dec 2026): a day-by-day program of stops and places, with history, things to observe, curiosities and tips, plus food, art, history, practical tips, and info & bookings. It works well, but every new trip means rebuilding the page by hand.

The goal is one private web app, used only by Antonio and Francesca, where every trip (future, ongoing or past) lives in that same format. It acts as a guide before and during the trip, and as a diary afterwards. An LLM chat app on the phone (Claude first) connects to the app, so either of them can ask it to create a trip, add what they want to see, reorganize the program, or give advice, and the LLM writes the result straight into the app.

## 2. Goals, non-goals, anti-goals

Goals
- Many trips, same structure as the Dublin page; past trips kept as a record.
- Both users see the same data and the same "done" checkmarks (today these live only in each browser's localStorage).
- The phone LLM app can read and change trips through MCP.
- Every change, by a person or by the LLM, can be seen and undone.
- Installable on the iPhone home screen (PWA) and readable offline during a trip.
- Running cost 0 €.

Non-goals
- Photos or media of any kind (decided: "no photos, only program, guide and place info").
- Native iOS app, App Store, Apple Developer account.
- Public website, other users, commercial use, multi-tenant anything.
- An LLM chat built into the app, Claude API keys, per-token costs.

Anti-goals (would be a failure even if it works)
- The private trip data reachable from the internet by anyone without login.
- An LLM edit that silently destroys a carefully planned day with no way back.
- An app that is useless abroad because the home server or the network is down.
- Day-to-day maintenance burden: it must run unattended on the home server.

## 3. Constraints

- Users: exactly two people. Both on iPhone (assumed, not contradicted). Antonio also on a Mac.
- LLM: both on the Claude Free plan from the phone. Free allows exactly one custom connector (ours) and includes web search; the 5-hour/weekly usage quota is the real limit, so MCP tools must be economical with tokens. Claude reaches MCP servers from Anthropic's cloud, so the MCP endpoint must be public HTTPS on port 443. ChatGPT and Gemini also speak MCP but support is partial (paid plans, web-only setup); design for the MCP standard, test with Claude only.
- Auth: OAuth is the only auth method all three LLM vendors accept for custom connectors.
- Host: home server, Ubuntu Server, Intel Celeron N3050 (2 cores, 2015, **no AVX**), 3.7 GiB RAM (~2.7 free), 72 GB free on root, 594 GB free on `/media/hdd-data`. Always on, low power. Reached from outside only via Tailscale. No AVX means: no MongoDB 5+, no standard Bun build, no local AI/vector tools.
- Already running on the server (checked 2026-12-16): Plex (32400), Pi-hole (DNS 53, lighttpd on 80), qBittorrent (WebUI 8080), Samba, vsftpd, sshd, a Java app (JDownloader-like, 9665/9666/33473). No `tailscale serve`/`funnel` config exists; ports 3000, 3001, 443 and 8443 are free. Plex transcoding can saturate the 2-core CPU: the app must stay responsive with a busy CPU (no heavy work per request). Node.js presence/version not confirmed: install Node 24 LTS (NodeSource) if missing.
- Network: Tailscale already in use. Tailscale Funnel (beta, ports 443/8443/10000 only, unpublished bandwidth cap) is the way to publish one endpoint without opening router ports.
- Language of the UI and content: Italian.

## 4. Approaches considered

A. **Home server + SQLite (chosen by Antonio).** One Node.js service with web app, API and MCP endpoint; SQLite file; app private on the tailnet, only the MCP/OAuth surface public via Funnel. Cost 0 €, data stays home. Trade-off: if the house loses power or internet, the LLM cannot reach the app (the PWA stays readable offline).

B. Cloudflare free tier (Workers + D1). Always on, zero maintenance, ready-made MCP+OAuth pieces. Rejected: data at a third party, platform lock-in, home server unused.

C. Home server, but trips stored as JSON files in git. History and undo for free, hand-editable in VS Code. Rejected: weaker validation, and concurrent writes from two people plus the LLM need care. The undo benefit is kept in A through a revision log (section 6.3).

## 5. Architecture

```
iPhone (Safari PWA) ──Tailscale──▶ https://<host>.<tailnet>.ts.net:8443  ──▶ socket web app + JSON API
Claude app (cloud)  ──internet───▶ https://<host>.<tailnet>.ts.net       ──▶ :3001  MCP + OAuth only
                                    (Tailscale Funnel, port 443)
                                          one Node.js process ── SQLite (WAL) ── nightly backup
```

- One Node.js process (Node 24 LTS, TypeScript) with **two listeners**:
  - web app — full surface: static PWA, JSON API. In production it listens only on the unix socket `/run/cartoline/web.sock`, in a directory that only the service user and root can enter (#59); in development on TCP `127.0.0.1:3000`. Published only to the tailnet with `tailscale serve` on port 8443.
  - `:3001` — public surface: only `/mcp`, `/oauth/*`, `/.well-known/*`. Published with `tailscale funnel` on port 443. Anything else returns 404. Keeping the public surface on its own listener means a routing mistake can never expose the web app.
- Francesca installs Tailscale on her iPhone and joins the tailnet (or the node is shared with her).
- Web app identity: requests arriving through `tailscale serve` carry the `Tailscale-User-Login` header; the API maps the two known logins to the two users. No separate password for the web app. The API only trusts that header on the web app listener, whose socket no local process but root (tailscaled) and the service itself can open (#59). The server node must also carry `tag:cartoline`: for an untagged node tailscaled adds the owner's login to requests that the server's own local processes send to `https://<host>:8443`; `deploy/tailscale.sh up` refuses to publish without the tag. For a unix target tailscaled sends `Host: localhost` and the real host in `X-Forwarded-Host`, which the CSRF guard uses.

### 5.1 Stack (builder's calls already made)

| Part | Choice | Why |
|---|---|---|
| Runtime | Node.js 24 LTS, TypeScript, ESM | runs fine without AVX; one language front and back |
| HTTP | Hono on `@hono/node-server` | tiny, fast on a weak CPU |
| DB | SQLite via `better-sqlite3`, Drizzle ORM + drizzle-kit migrations | single file, prebuilt linux-x64 binaries, trivial backup |
| Validation | Zod schemas in `src/shared`, used by API, MCP tools and web | one definition of a trip |
| MCP | `@modelcontextprotocol/sdk`, Streamable HTTP transport, stateless | the transport Claude recommends |
| Web | Vite + Svelte 5 SPA, built to static files served by Hono | light bundle, easy to theme |
| Map | Leaflet + OpenStreetMap tiles (as today) | already proven in the Dublin page |
| Images | Wikipedia/Commons thumbnails fetched at runtime (as today) | no photo storage; online-only is acceptable |
| PWA | `vite-plugin-pwa` (Workbox) + IndexedDB | offline shell and trip data |
| Tests | Vitest (unit + API + MCP tools against a temp SQLite) | |

## 6. Data

### 6.1 Model

Generalised from the Dublin JSON (`days → stops → places`, `food`, `art`, `history`, `glossary`, `tips`) plus the "Info & Prenotazioni" section, which today is hard-coded HTML and must become data.

- **users**: id, name, tailscale_login.
- **trips**: id, slug, title, destination, start_date, end_date, status (`idea` | `planned` | `ongoing` | `done`), intro, theme (primary/accent colours, hero eyebrow text), home_base (name, lat, lng — the hotel), timezone, created/updated.
- **days**: id, trip_id, date, title, kicker, intro, gmaps_url (optional; can be generated from stops), position.
- **stops**: id, day_id, position, start_time, end_time (real `HH:MM`, not text), time_label (optional free text such as "Dalle 20:15"), title, summary, lat, lng, wiki, commons, badge, badge_type (`booked` | `walkin` | `tag`), booking_id (optional).
- **places**: id, stop_id, position, name, wiki, commons, history, observe, curiosity, tips.
- **guide_entries**: id, trip_id, kind (`food` | `art` | `history` | `glossary` | `tip`), position, title, category, body, extra (JSON for kind-specific fields: `where` for food, `artist` for art, `era` + `links` for history, term/definition for glossary).
- **bookings**: id, trip_id, kind (`flight` | `lodging` | `transport` | `ticket` | `restaurant` | `other`), title, starts_at, ends_at, status (`booked` | `walkin` | `todo`), details, plan_b.
- **checks**: stop_id, done_at, done_by (user). Shared between both users.
- **notes**: id, trip_id, stop_id (nullable), author (user or `llm:<user>`), body, created_at. Short diary notes ("ci è piaciuto / da evitare").
- **revisions**: id, trip_id, created_at, actor (user, or `llm:<user>` for MCP), summary (one line, e.g. "Spostato Guinness a venerdì"), snapshot (full trip JSON *before* the change).

### 6.2 Trip document

`src/shared` defines `TripDoc`, the whole trip as one nested JSON object (the same shape as the Dublin `app-data`, plus bookings, notes and checks). It is the unit for import/export, revisions, the PWA offline cache and the bulk MCP tool. A Dublin-style trip is ~100 KB of JSON.

### 6.3 Revisions and undo

Every write to the *plan* (trip, days, stops, places, guide entries, bookings), by API or MCP, runs in one SQLite transaction that first stores the current plan as a revision, then applies the change. Undo = restore a chosen snapshot (itself recorded as a new revision, so undo is undoable). Data is tiny, so full snapshots are fine. History is kept in full while a trip is `idea`/`planned`/`ongoing`, or `done` for less than 12 months. Once a `done` trip's `endDate` is more than 12 calendar months old, a daily job (first run 5 minutes after start) prunes its history to the first and the last revision (lowest and highest id), after an online backup to `<dir of VIAGGI_DB>/backups/pre-prune-<YYYY-MM-DD>.db`; if the backup fails nothing is deleted. Checks and notes are never touched (`src/server/trips/prune.ts`).

Checks and notes are *not* part of the snapshot and do not create revisions (Claude's call): they have their own lifecycle, so a restore never wipes checkmarks or diary notes, and the Storico list shows only plan changes. A check or note whose stop no longer exists after a restore stays in the DB and reappears if the stop comes back; notes on a missing stop are shown at trip level.

### 6.4 Migration of Dublin

A one-off import script parses the `app-data` JSON block of `dublino_26_antonio_francesca.html`, converts `"10:00 – 11:30"` strings into start/end times (keeping the original text as `time_label` when it does not parse), maps food/art/history/glossary/tips into `guide_entries`, and turns the hard-coded Info & Prenotazioni cards into `bookings` (hotel, 24h transport pass, return flight, Kilmainham, Guinness, Gallagher's, Book of Kells, Hairy Lemon walk-in with plan B). Existing localStorage checkmarks are not migrated. The original HTML file moves to `legacy/` and stays in git as the visual reference.

## 7. Web app (PWA)

Screens (Italian):
- **Viaggi**: list of trips grouped as In corso / Prossimi / Passati / Idee.
- **Trip**: same experience as the Dublin page — hero with dates and progress, chip bar for days and guide sections, day view with Leaflet map (home base + numbered stops), stop cards opening the detail sheet with per-place sub-tabs, checkmarks, Google Maps directions link, food/art/history/tips views with filters, Info & Prenotazioni built from `bookings`.
- **Diario**: per stop, notes from both users and the LLM; on past trips the whole trip reads as a diary (checked stops + notes).
- **Storico**: the trip's revisions with summary, actor, time and a "Ripristina" button.

Every trip always has its own place-specific theme (colours, flag/local-palette stripe, motif icon, display font, paper tint), chosen when the trip is created (by Claude via MCP or by hand); see plan 2 Task 9. Look: carry over the Dublin page's editorial style (Fraunces / DM Sans / IBM Plex Mono, cards, sheet modal); colours come from `trips.theme`, so each trip has its own palette. The Irish tricolour and shamrock become Dublin's theme, not the app's.

Editing in the web app is minimal by design: checkmarks, notes, reorder stops by drag, edit a stop's time/title, delete a stop, restore a revision. Content writing (new trips, history, curiosities) is the LLM's job via MCP.

Offline map (Claude's call): tiles are not prefetched (OpenStreetMap policy forbids bulk download). Offline, the day view replaces the map with the numbered stop list and a "Apri in Google Maps" link per stop, which works from the Maps app's own offline areas. On the phone the numbered stop cards are that list (#27).

Offline: the service worker caches the app shell; each opened trip's `TripDoc` is stored in IndexedDB and shown when the server is unreachable, with a visible "offline — dati del <time>" banner. Checkmarks and notes made offline are queued and sent when back online (last-write-wins; conflicts are practically impossible with two users).

## 8. MCP server

Stateless Streamable HTTP at `https://<host>.<tailnet>.ts.net/mcp`. Server `instructions` (Italian) explain the trip structure, the content style of the Dublin guide (history / cosa osservare / curiosità / tips per place, Italian, concise), and the rule "read the day before changing it, describe the change in `summary`".

Tools (every write tool takes a required `summary` string stored on the revision):

| Tool | Purpose |
|---|---|
| `list_trips` | id, title, dates, status — compact |
| `get_trip_overview` | days with stop titles and times only, bookings, counts — no long text |
| `get_day` | one day in full |
| `get_stop` | one stop with places in full |
| `get_guide` | guide entries of one kind |
| `create_trip` | trip skeleton only: metadata, home base, days with titles and stop titles/times. Content is then filled day by day with `upsert_stop`/`set_places` and section by section with `upsert_guide_entry` (a Dublin-depth trip is ~100 KB, too much for one tool call; Claude's call) |
| `update_trip` | title, dates, status, intro, theme, home base |
| `upsert_day` / `delete_day` | |
| `upsert_stop` / `delete_stop` / `move_stop` | `move_stop` changes day and/or position and times |
| `set_places` | replace the places of a stop |
| `upsert_guide_entry` / `delete_guide_entry` | |
| `upsert_booking` / `delete_booking` | |
| `add_note` | diary note on a trip or stop |
| `list_revisions` / `revert_to_revision` | undo from the chat |

Token economy (Free plan): read tools return compact JSON with no nulls, and long texts only from `get_day` / `get_stop` / `get_guide`. Every tool result stays under ~4 KB except `get_day`.

Tool annotations: read tools `readOnlyHint: true`; delete/revert tools `destructiveHint: true` so Claude asks for confirmation.

## 9. Security

- Public surface = `:3001` only: MCP + OAuth endpoints. The web app and JSON API are never on Funnel.
- OAuth 2.1 authorization server implemented in-process as Hono routes that reuse the MCP SDK's auth Zod schemas (the SDK's own auth handlers need Express): authorization code + PKCE, dynamic client registration (Claude supports DCR), short-lived access tokens (1 h) and rotating refresh tokens stored hashed in SQLite.
- The OAuth login page accepts only the two users: username + password (hashed with Node's built-in `scrypt`), rate-limited (5 attempts / 15 min / IP, then lockout), served only over Funnel HTTPS. Each user connects their own Claude account once and logs in with their own credentials, so MCP writes are attributed to `llm:<user>`.
- Allowed OAuth redirect URIs: Claude's callback URLs only (configurable list), so a stolen client registration cannot redirect elsewhere.
- Every MCP input validated by Zod; no raw SQL from inputs; request body limit 1 MB.
- MCP limits per OAuth grant: 120 requests/min (HTTP 429), and 20 writes/min and 200 writes/hour (the write tool answers `isError` in Italian and writes nothing). An MCP write is also refused when the trip already has 2000 revisions or 200 MB of snapshots; the web app is not limited (`src/server/mcp/throttle.ts`).
- Logging: no request logger. Only `logError` (the error itself) and `securityLog(event, fields)` with an allowlist of fields: `event`, `userId`, `clientId`, `ip`, `reason`, `suppressed` (count). Per-request refusals are written at most once a minute per reason (and IP), with the dropped lines counted in `suppressed`.
- Admin CLI (`scripts/user-set-password.ts`, on the server through `sudo viaggi-admin set-password` (root-owned copy of `deploy/viaggi-admin.sh` in `/usr/local/sbin`)) to set or reset passwords. It reads the password from the terminal without echo (or from stdin with `--stdin`, refused by the server wrapper), never from argv; no sign-up flow exists.
- The service runs as the system user `viaggi` (no shell, no home) under a sandboxed systemd unit (`ProtectSystem=strict`, only the data dir writable, `UMask=0077`). On ext4/xfs/btrfs only `viaggi` can read the DB file; on the current exFAT HDD every local user can, and group `hdd-data` can change it (§10, #66).

## 10. Operations

- Process: systemd unit `deploy/viaggi.service` (restart on failure), `NODE_ENV=production` pinned in the unit and in the env file `/etc/viaggi/env` (root:viaggi 640, template `deploy/env.example`). Server setup is `deploy/setup-server.sh` and Node 24 comes from NodeSource (`deploy/install-node.sh`); both are dry runs unless Antonio passes `--apply`. `deploy/preflight.sh` is the read-only check.
- Deploy: from the Mac, `deploy/deploy.sh --apply` tests and builds on the Mac (`npm test`, `npm run typecheck`, `npm run build:all`), `rsync`s a release (`dist/`, `drizzle/`, `legacy/`, `package.json`, `package-lock.json`, two server scripts) to `/opt/viaggi/releases/<sha>`, runs `npm ci --omit=dev` and `deploy/verify-runtime.sh` there, then in one `ssh -t` session backs up the DB, points `/opt/viaggi/current` at the release and restarts `viaggi` and checks `/health` on the web app socket (as the service user, because antonio cannot open it), and finally reports whether `:8443` answers too. No `git pull`, build or `drizzle-kit` on the server: migrations run at startup in `openDb`. The last 3 releases are kept; `deploy/deploy.sh --rollback --apply` points `current` back to the previous one, unless that release still listens on TCP 3000.
- Tailscale: `tailscale serve --bg --https=8443 unix:/run/cartoline/web.sock` and `tailscale funnel --bg --https=443 http://127.0.0.1:3001`. Both commands live in `deploy/tailscale.sh`, which refuses to start if 443 or 8443 already point elsewhere and leaves every other port alone. The policy snippet (`funnel` only for home-server, Francesca only to `home-server:8443`) is `deploy/tailscale-acl.example.hujson`.
- Data at `/media/hdd-data/viaggi/viaggi.db` (WAL mode). The HDD is exFAT, automounted (`x-systemd.automount`) with `gid=hdd-data`, `fmask=0002`, `dmask=0002`; `viaggi` joins group `hdd-data` (`SupplementaryGroups=hdd-data`). Antonio accepted the trade-offs (#66): exFAT has no per-file owners or modes, so the DB and backups are readable by every local user and writable by group `hdd-data`, and whoever can write the DB can replace a password hash or insert a token hash and so take over a user's account, MCP access from the internet included; the disk is the Samba share `[data]`, so they are reachable there unless `viaggi/` is vetoed (Antonio's call); exFAT has no journal, so a power cut mid-write is riskier than on ext4. `deploy/verify-runtime.sh` checks that WAL works on that disk.
- Backup: online backups (`scripts/db-backup.ts`, never overwrites) to `/media/hdd-data/viaggi/backups/` before every deploy (`pre-deploy-<time>-<sha>.db`) and before pruning (`pre-prune-<date>.db`). `deploy/deploy.sh` keeps the newest 10 `pre-deploy-*.db`. `deploy/cartoline-backup.timer` makes a checked `nightly-<UTC>.db` every night and keeps the newest 30; restore procedure and restore check: `docs/backup-restore.md`. The weekly offsite copy is on Antonio's Mac: `deploy/mac-backup.sh` installs a launchd agent that pulls the newest nightly backup over Tailscale, checks it and keeps the newest 12. The DB is a few MB at most.
- Health: `GET /health` on the web app socket; from the Mac at `https://<host>:8443/health` once `tailscale serve` is up.

## 11. Repository and VS Code workspace

Single repository `cartoline` (git, `main` branch), private remote on GitHub.

```
cartoline/
  CLAUDE.md               project rules for Claude Code (stack, commands, conventions, never expose the web app publicly)
  .mcp.json               local dev MCP server (http://localhost:3001/mcp) so Claude Code can call the tools while building
  .claude/settings.json   allowed commands (npm test, npm run typecheck, git status/diff)
  docs/superpowers/specs/ design docs     docs/superpowers/plans/ implementation plans
  legacy/                 dublino_26_antonio_francesca.html (reference)
  src/shared/             Zod schemas, TripDoc types
  src/server/             db (Drizzle schema, migrations), api, mcp, oauth, revisions
  src/web/                Svelte PWA
  scripts/                import-dublino/, user-set-password.ts, user-set-login.ts, oauth-revoke.ts, db-backup.ts
  deploy/                 cartoline.service, env.example, preflight.sh, install-node.sh, setup-server.sh,
                          tailscale.sh, deploy.sh, verify-runtime.sh, cartoline-admin.sh, tailscale-acl.example.hujson
  tests/
```

Working with Claude agents:
- Claude Code in VS Code is the builder. Work follows: design (this doc) → implementation plan (`writing-plans`) → execution task by task with tests.
- `CLAUDE.md` holds the stable rules; per-feature context lives in the plan, not in chat.
- Independent tasks (e.g. web UI vs MCP tools) can run in parallel in separate git worktrees, each on its own branch, merged after tests pass.
- During development Claude Code connects to the local MCP server via `.mcp.json` to exercise the tools exactly as the phone Claude will.
- The phone Claude (Free) is the *user* of the system, not a builder; it never touches code.

## 12. Delivery order

1. Repo skeleton, shared schemas, DB + migrations, revisions; Dublin import; tests.
2. JSON API + web app reproducing the Dublin page from the DB (read-only), then checkmarks/notes/history.
3. MCP tools against the DB (tested locally from Claude Code via `.mcp.json`).
4. OAuth + public listener; deploy to the home server; Tailscale serve/funnel; connect both Claude Free accounts from the phone.
5. PWA offline + install; backups.

Each step ends usable; step 2 already replaces the single HTML file.

## 13. Left to the builder / open items

- Claude's calls (check while reading): checks/notes outside revisions (6.3); staged trip creation (8); offline map fallback (7).
- Builder's calls: component structure of the Svelte app, exact Drizzle schema details, CSS organisation, test layout, how `gmaps_url` is generated.
- Decided by Antonio (2026-12-18): the weekly offsite copy goes to his Mac over Tailscale, not to a cloud drive (section 10).
