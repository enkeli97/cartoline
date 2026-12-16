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
