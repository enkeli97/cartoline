# Viaggi

Private travel guide web app: trips (starting with Dublin) stored in SQLite, shared plan revisions with undo, separate checks and notes. Spec: [docs/superpowers/specs/2026-12-16-viaggi-app-design.md](docs/superpowers/specs/2026-12-16-viaggi-app-design.md).

## Stack

Node.js 24, TypeScript (ESM, strict), Zod 4, Drizzle ORM + drizzle-kit, better-sqlite3, Vitest, tsx.

## Commands

- `npm test` runs the test suite (Vitest).
- `npm run typecheck` runs `tsc --noEmit`.

## Rules

- No dependencies that need AVX (the server CPU is a Celeron N3050). `better-sqlite3` is the only native module allowed.
- All user-visible text is Italian; code, identifiers, comments and commits are English.
- Never publish port 3000 (web app) through Tailscale Funnel; only 3001 may be published.
- Revisions cover the plan only (trip, days, stops, places, guide entries, bookings), never checks or notes.
- Every change is committed with tests passing.

## Project agents (.claude/agents/)

- `trip-content-writer` — drafts trip content in the Dublin house style as validated TripPlan JSON.
- `ui-builder` — Svelte PWA screens in the original editorial style, per-trip themes.
- `homeserver-ops` — runs commands on the home server over Tailscale; read-only unless the user approves.
- `security-reviewer` — read-only review of anything touching the public surface (OAuth, MCP, ports, funnel, deploy).
- `data-migration-reviewer` — read-only review of schema/migration changes; keeps old revision snapshots restorable.

## Home server

Tailscale name `home-server`, SSH as `antonio` (`ssh antonio@home-server`). Shared with Plex, Pi-hole, qBittorrent, Samba: never touch those services. Use the `homeserver-ops` agent for anything that runs there.
