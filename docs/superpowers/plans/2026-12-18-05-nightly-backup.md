# Cartoline, Plan 5: nightly backups and a tested restore (#28)

**Goal:** Antonio's and Francesca's data can always be recovered: one verified copy of the database every night, the newest 30 kept, and a restore that has been tried.

**Spec:** sections 10 and 13 of `docs/superpowers/specs/2026-12-16-cartoline-app-design.md`. The other half of Plan 5 (offline PWA) is #27.

## Decisions

- The copy is made with the `better-sqlite3` online backup already in the repo. No `sqlite3` package on the server, no Docker.
- The database stays on the exFAT HDD. Nothing here relies on file owners or modes, and nothing calls `chmod`: on that mount the files belong to root, so `chmod` as `cartoline` fails.
- The live database is opened read-only, so the job can never migrate, change or create it.
- `backups/` is writable by others, so names read from it are untrusted. Only regular files named exactly `nightly-<UTC stamp>.db`, with a real date not later than the copy just made, are counted or deleted. A planted file dated in the future therefore cannot push real backups out.
- The copy is built in a new `.nightly-XXXXXX` directory inside `backups/`, checked there, then renamed. A final name never points to an unchecked file.
- A database without trips is never copied. If nightly copies already exist the run fails, because the data has probably disappeared; before the first import it only gives a notice.
- A failure exits non-zero. The unit is `Type=oneshot`, so the failure shows in `systemctl --failed` until the next good run.
- The weekly offsite copy was left out of the first PR. Antonio then chose his Mac as the destination: `deploy/mac-backup.sh`, described in `docs/backup-restore.md`.

## Tasks

1. **Nightly copy.** `src/server/db/nightly.ts` (copy, check, rename, rotate) and the CLI `scripts/db-nightly.ts`. `verifyBackup` moves from `trips/prune.ts` to `db/backup.ts`, to be shared.
   Tests: name and content; live database untouched; rotation at 30; other files, odd names, symlinks, directories and future dates left alone; a failed check or a missing database leaves nothing behind and deletes nothing; leftovers of a killed run removed.
2. **Restore check.** `scripts/db-check-backup.ts --file <backup>` copies the backup to a private temporary directory, opens the copy as the app would, counts trips, revisions, checks and notes, reverts the latest change of each trip inside the copy, then deletes it. The live database and the backup are never written.
   Test: Dublin with revisions, checks and notes, backed up while the source is open, then restored, read back in full and reverted.
3. **systemd.** `deploy/cartoline-backup.service` (user `cartoline`, the sandbox of `cartoline.service`, no network, low CPU and IO priority) and `deploy/cartoline-backup.timer` (05:15 local time, up to 15 minutes of random delay, `Persistent=true`). `deploy/setup-server.sh` installs both and enables the timer; dry run by default.
   Tests in a new file, `tests/deploy/nightly-backup.test.ts`.
4. **Docs.** `docs/backup-restore.md` (restore procedure, restore check), plus spec section 10, `docs/known-issues.md` and the `CLAUDE.md` commands.

## Only verifiable on the server

- After a night there is a new file, and never more than 30.
- The sandboxed unit runs on the real kernel and exFAT mount (`systemd-analyze verify`, one manual `systemctl start`).
- The service does not slow down noticeably while the media server transcodes.
- The restore check passes on a real nightly file.
