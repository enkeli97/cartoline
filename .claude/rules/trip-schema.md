---
paths:
  - "src/shared/trip.ts"
  - "src/server/db/**"
  - "src/server/trips/**"
  - "drizzle/**"
  - "scripts/import-dublino/**"
---
# Trip schema, database and revisions

- **Revisions** store full plan snapshots (trip, days, stops, places, guide entries, bookings), never checks or notes. They are pruned only for `done` trips ended more than 12 months ago, down to the first and last revision, after a backup (`src/server/trips/prune.ts`); every kept snapshot must stay restorable. Restoring revision N returns the plan to its state before N; checks and notes are never deleted by a restore.
- **Old snapshots stay restorable.** A new field in `TripPlan` is optional, or the change comes with a step in `upgradeSnapshot` (`src/server/trips/snapshot.ts`), which runs before every `TripPlan.parse` of stored data: snapshots and database rows. A tighter rule (a limit, a format) needs a step too. Cleaning steps never depend on `schemaVersion`. Add a test that a snapshot without the new field still parses and restores.
- **Ids** are global primary keys, `<trip-slug>-<random>`, never reused (Plan 1 handoff).
- **Database changes** go only through a drizzle-kit migration in `drizzle/`. Run the `data-migration-reviewer` agent on any change to these paths. Migrations stay additive so `deploy/deploy.sh --rollback` (old code on the migrated DB) keeps working.
- **Writes** happen in an immediate transaction (`inTx`); `savePlan` is internal to the store.
- **Import.** The Dublin importer converts legacy inline HTML to the rich-text subset only in rich-text fields; plain fields get tags stripped and entities decoded.
