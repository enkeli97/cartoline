# Backups and restore

## What exists

All in `/media/hdd-data/cartoline/backups/`, each a complete copy of the database:

| File | Made | Kept |
|---|---|---|
| `nightly-<UTC>.db` | every night at 05:15 plus up to 15 minutes (`cartoline-backup.timer`) | newest 30 |
| `pre-deploy-<UTC>-<sha>.db` | before every deploy | newest 10 |
| `pre-prune-<UTC>.db` | before old revisions are pruned | newest 5 |
| `manuale-<UTC>.db` | `sudo cartoline-admin db-backup` | until deleted by hand |

They sit on the same disk as the database: they protect from mistakes and corruption, **not** from losing the disk. The weekly offsite copy is still open: Antonio has to choose its destination (spec section 13, #28).

Did the last night work?

```bash
systemctl list-timers cartoline-backup.timer
systemctl --failed                          # cartoline-backup.service is listed here if the last run failed
journalctl -u cartoline-backup -n 20
ls -l /media/hdd-data/cartoline/backups/
```

To run it now: `sudo systemctl start cartoline-backup.service`. The units are installed by `deploy/setup-server.sh --apply`; run it again after changing them. Installed before a release that contains the backup script is live, the job fails visibly until that release is deployed.

## Prove that a backup can be restored

This never opens the live database. It copies the backup to a private temporary directory, opens the copy as the app would (migrations included), counts trips, revisions, checks and notes, reverts the latest change of each trip in the copy, then deletes it. On the server, as `antonio`, without sudo and with the service running:

```bash
cd /opt/cartoline/current
node dist/node/scripts/db-check-backup.js --file /media/hdd-data/cartoline/backups/nightly-<UTC>.db
```

It ends with `Backup ripristinabile: …`, or with an error and exit code 1. On the Mac: `npm run db:check-backup -- --file <file>`.

## Restore

Everything written after the backup is lost, so check the backup first (above) and use the newest good one.

The release that is live must be the one that made the backup or a later one: the app migrates an older database when it starts, but an older release does not know a newer schema.

Run the block in one shell on the server, after putting the chosen file name in `B`. It stops at the first error.

```bash
sudo bash -euo pipefail -c '
B=nightly-<UTC>.db
cd /media/hdd-data/cartoline
test -f "backups/$B"
test ! -L "backups/$B"

# 1. Stop the service, and a nightly backup if one is running: nothing may have the database open.
systemctl stop cartoline cartoline-backup.service

# 2. Keep the current database aside, together with its -wal and -shm. An old -wal left
#    beside the restored file could corrupt it, and without its -wal the old one loses data.
OLD="prima-del-ripristino-$(date -u +%Y%m%dT%H%M%SZ)"
runuser -u cartoline -- mkdir "$OLD"
for f in cartoline.db cartoline.db-wal cartoline.db-shm; do
  if [ -e "$f" ]; then runuser -u cartoline -- mv -- "$f" "$OLD/"; fi
done

# 3. Copy the backup into place (copy, not move: the backup stays) and compare.
runuser -u cartoline -- cp -- "backups/$B" cartoline.db
cmp "backups/$B" cartoline.db
sync

# 4. Start.
systemctl start cartoline
echo "Previous database kept in $PWD/$OLD"
'
```

Then check:

1. `systemctl status cartoline` is active and `sudo curl -fsS http://127.0.0.1:3000/health` answers (with sudo it also works when the loopback guard is on).
2. In the app, open a trip: days, notes, checks and `Modifiche` are there.
3. Passwords and Claude's access are restored too, as they were at backup time. If a password was changed or an access revoked after the backup, do it again: `sudo cartoline-admin set-password --user <id>`, `sudo cartoline-admin oauth-revoke --user <id>`.

If the block stopped after step 1, the service is still stopped. **To go back**, with the service stopped: move any new `cartoline.db`, `cartoline.db-wal` and `cartoline.db-shm` out of the way, move the three files back from `prima-del-ripristino-…`, then `sudo systemctl start cartoline`. Delete that directory by hand once the restored data has been checked; nothing does it automatically.
