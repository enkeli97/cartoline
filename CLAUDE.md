# Cartoline

Private travel guide web app: trips (starting with Dublin) stored in SQLite, shared plan revisions with undo, separate checks and notes. Spec: [docs/superpowers/specs/2026-12-16-cartoline-app-design.md](docs/superpowers/specs/2026-12-16-cartoline-app-design.md).

## Stack

Node.js 24, TypeScript (ESM, strict), Zod 4, Drizzle ORM + drizzle-kit, better-sqlite3, Vitest, tsx.

## Commands

- `npm test` runs the test suite (Vitest).
- `npm run typecheck` runs `tsc --noEmit`.
- `npm run build:all` builds the web app (vite, into `dist/web`) and the server (tsc, into `dist/node`).
- `npm start` runs the compiled server; it needs `npm run build:all` first.
- `npm run db:backup -- --db <path> --out <file>` writes an online backup of the database (never overwrites).
- `npm run db:check-backup -- --file <file>` proves a backup can be restored, on a temporary copy. Nightly backups and the restore procedure: `docs/backup-restore.md`.
- Deploy entry points (in `deploy/`, dry run unless `--apply`, run by Antonio): `preflight.sh` (read-only), `install-node.sh`, `setup-server.sh`, `tailscale.sh`, `loopback-guard.sh` (opt-in), `sudo cartoline-admin` on the server (root-owned copy installed by `setup-server.sh`); `deploy.sh` (and `--rollback`) and `mac-backup.sh` (weekly offsite copy, launchd agent) from the Mac.

## Rules

- Brand: palette, logo, lockup and the frame-versus-trip rule are in [docs/brand.md](docs/brand.md).
- No dependencies that need AVX (the server CPU is a Celeron N3050). `better-sqlite3` is the only native module allowed.
- All user-visible text is Italian; code, identifiers, comments and commits are English.
- Never publish the web app (`/run/cartoline/web.sock` in production, port 3000 in development) through Tailscale Funnel; only 3001 may be published. home-server must keep `tag:cartoline`: without it any local process can act as its owner (`docs/known-issues.md`).
- Revisions cover the plan only (trip, days, stops, places, guide entries, bookings), never checks or notes.
- Every change is committed with tests passing. A quality gate (`.claude/hooks/quality-gate.sh`, on `SubagentStop`) runs typecheck, `check:web` and the tests in the subagent's working tree and blocks a subagent that leaves them failing. There is no CI: before a PR is merged, run `npm run typecheck`, `npm run check:web`, `npm test` and `npm run build:all` locally and report the results in the PR.
- Area rules live in `.claude/rules/` (web UI, MCP, trip schema and revisions, tests) and load when the matching files are touched. Open questions and known limits are in `docs/known-issues.md`.

## Work on GitHub

Repo `enkeli97/cartoline` (private). Every `gh` call uses the personal account: `GH_TOKEN=$(gh auth token -u enkeli97)`. The work account is never used here.

- **Milestones.** One per plan (`Plan N · …`). The description, in Italian, has three parts: **Obiettivo** (what Antonio and Francesca can do at the end), **Ambito** (what is in and out), **Gate** (measurable close conditions).
- **Issues.** One per plan task, plus one per deferred item that is worth tracking. The title is in Italian after an English conventional-commit prefix (`feat(web): vista giorno con mappa fissa`, `fix(mcp): …`, `chore(deploy): …`), as in the CRM repo. The body is in Italian, with these sections: `## Contesto` (today's state, with files), `## Obiettivo`, `## Cosa fare` (numbered, by area), `## Criteri di accettazione` (checklist), `## Fuori ambito` (with links to the issues that cover it), `## Riferimenti` (plan and task, spec section, commits, PR). A finished issue also gets `## Esito`. Labels: `web`, `mcp`, `server`, `deploy`, `security`, `tech-debt`.
- **Proposal first.** A new plan starts read-only. Its milestone and issues are drafted and shown to Antonio, and they are created on GitHub only after his yes.
- **Branch per issue.** Before starting an issue, assign it to `enkeli97` and create the branch from the issue, so it stays linked: `gh issue develop <n> --base main --name feat/<n>-<slug> --checkout` (`fix/`, `chore/`, `docs/` as fits). Parallel tracks use git worktrees under `.worktrees/`.
- **Commits and push.** Commit messages are in English, conventional-commit style, ending with `(Refs #n)` while the work goes on and `(Closes #n)` on the last one. Push the issue branch after each commit. Never push to `main`.
- **Pull requests.** One PR per issue towards `main`, assigned to `enkeli97`, with `Closes #n`, a summary of the review findings and how they were fixed, and links to the issues of deferred items. Squash merge. Antonio decides when a PR is merged.

## Project agents (.claude/agents/)

- `trip-content-writer` — drafts trip content in the Dublin house style as validated TripPlan JSON.
- `ui-builder` — Svelte PWA screens in the original editorial style, per-trip themes.
- `homeserver-ops` — read-only checks on the home server over Tailscale (preflight, status, logs), after Antonio approves; changes are `deploy/` scripts Antonio runs.
- `security-reviewer` — read-only review of anything touching the public surface (OAuth, MCP, ports, funnel, deploy).
- `reviewer` — independent read-only review of a diff or an area (spec, correctness, YAGNI, conventions, tests, context files); used for task reviews and before merging a PR.
- `data-migration-reviewer` — read-only review of schema/migration changes; keeps old revision snapshots restorable.

## Home server

Tailscale name `home-server`, SSH as `antonio` (`ssh antonio@home-server`). Shared with Plex, Pi-hole, qBittorrent, Samba, vsftpd and a Java app (ports 9665/9666/33473): never touch those services. Use the `homeserver-ops` agent for anything that runs there.
