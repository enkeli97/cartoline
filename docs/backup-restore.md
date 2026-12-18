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

Look at the date of the newest `nightly-*.db` too. If the HDD is not mounted, the backup does not start at all: `systemctl --failed` then lists the mount unit (`media-hdd\x2ddata.mount`), not `cartoline-backup.service`.

To run it now: `sudo systemctl start cartoline-backup.service`. The units are installed by `deploy/setup-server.sh --apply`; run it again after changing them. Installed before a release that contains the backup script is live, the job fails visibly until that release is deployed.

### If the log says `nessun viaggio nel database`

An empty database is never copied and never makes old copies go away.

- **The job failed** (`… i dati probabilmente sono spariti`): nightly copies exist, but the live database has no trips. The file was probably deleted or replaced, and the app made a new, empty one when it started. It fails every night until this is solved.
  1. Do not import or create trips, and do not deploy: both write to the wrong database.
  2. Check that the disk is mounted and which database is in use: `findmnt /media/hdd-data`, `sudo grep CARTOLINE_DB /etc/cartoline/env`, `ls -la /media/hdd-data/cartoline`. If the disk or the path is wrong, fix that first: the real database may still be there.
  3. Otherwise restore the newest nightly copy with the block below. It keeps the empty database aside.
  4. Run `sudo systemctl start cartoline-backup.service`: when it succeeds, the failure is cleared.
- **The job succeeded with that notice** (`nessun backup da salvare`): there are no nightly copies yet, which is normal before the first import. If trips had already been entered, treat it as the case above and look for a `pre-deploy-*.db` or `manuale-*.db`.

## Prove that a backup can be restored

This never opens the live database. It copies the backup to a private temporary directory, opens the copy as the app would (migrations included), counts trips, revisions, checks and notes, reverts the latest change of each trip in the copy, then deletes it. On the server, as `antonio`, without sudo and with the service running:

```bash
cd /opt/cartoline/current
node dist/node/scripts/db-check-backup.js --file /media/hdd-data/cartoline/backups/nightly-AAAAMMGGTHHMMSSZ.db
```

It ends with `Backup ripristinabile: …`, or with an error and exit code 1. On the Mac: `npm run db:check-backup -- --file <file>`.

## Restore

Everything written after the backup is lost, so check the backup first (above) and use the newest good one.

The release that is live must be the one that made the backup or a later one: the app migrates an older database when it starts, but an older release does not know a newer schema.

Run the block in one shell on the server, after putting the chosen file name in `B`. It proves the backup restorable before it stops anything. At the first error it ends: if no file has been moved yet it starts the units again, otherwise it leaves them stopped and says where things are.

```bash
sudo bash -euo pipefail -c '
B=nightly-AAAAMMGGTHHMMSSZ.db
cd /media/hdd-data/cartoline
if [ ! -f "backups/$B" ] || [ -L "backups/$B" ]; then
  echo "Errore: backups/$B non esiste o non è un file normale. Nulla è stato modificato." >&2
  exit 1
fi

# 1. Prove that the backup can be restored, on a temporary copy. The service is still running.
runuser -u cartoline -- /usr/bin/node /opt/cartoline/current/dist/node/scripts/db-check-backup.js --file "$PWD/backups/$B"

# 2. Stop the nightly backup (if installed) and the service: nothing may have the database open.
STEP=2
OLD=""
UNITS="cartoline"
if systemctl cat cartoline-backup.timer >/dev/null 2>&1; then UNITS="cartoline cartoline-backup.timer"; fi
on_exit() {
  status=$?
  if [ "$status" -eq 0 ]; then return; fi
  set +e
  list=""
  if [ "$STEP" -lt 4 ] && [ -z "$(ls -A "$OLD" 2>/dev/null)" ]; then
    if [ -n "$OLD" ]; then rmdir "$OLD" 2>/dev/null; fi
    for u in $UNITS; do
      if systemctl start "$u"; then list="$list $u"; else echo "Errore: $u non riparte (systemctl status $u)." >&2; fi
    done
    echo "Ripristino annullato: il database non è stato toccato. Riavviate:${list:- nessuna}" >&2
  else
    for u in $UNITS; do systemctl is-active --quiet "$u" || list="$list $u"; done
    echo "Ripristino non completato: interrotto al passo $STEP. Unità ferme:${list:- nessuna}" >&2
    echo "Il database precedente è in $PWD/$OLD. Segui \"To go back\" in docs/backup-restore.md." >&2
  fi
  exit "$status"
}
trap on_exit EXIT
if [ "$UNITS" != cartoline ]; then
  systemctl stop cartoline-backup.timer cartoline-backup.service
fi
systemctl stop cartoline

# 3. Keep the current database aside, together with its -wal and -shm. An old -wal left
#    beside the restored file could corrupt it, and without its -wal the old one loses data.
STEP=3
OLD="prima-del-ripristino-$(date -u +%Y%m%dT%H%M%SZ)"
runuser -u cartoline -- mkdir "$OLD"
for f in cartoline.db cartoline.db-wal cartoline.db-shm; do
  if [ -e "$f" ]; then runuser -u cartoline -- mv -- "$f" "$OLD/"; fi
done

# 4. Copy the backup into place (copy, not move: the backup stays) and compare.
STEP=4
runuser -u cartoline -- cp -- "backups/$B" cartoline.db
cmp "backups/$B" cartoline.db
sync

# 5. Start.
STEP=5
for u in $UNITS; do systemctl start "$u"; done
trap - EXIT
echo "Ripristino completato. Il database precedente è in $PWD/$OLD"
'
```

Then check:

1. `systemctl status cartoline` is active and `sudo curl -fsS --unix-socket /run/cartoline/web.sock http://localhost/health` answers (only root and `cartoline` can open the socket).
2. In the app, open a trip: days, notes, checks and `Modifiche` are there.
3. Passwords and Claude's access are restored too, as they were at backup time. If a password was changed or an access revoked after the backup, do it again: `sudo cartoline-admin set-password --user <id>`, `sudo cartoline-admin oauth-revoke --user <id>`.

### If the block stops before the end

- **Step 1, or before:** nothing was changed. Choose another file. If the error is `Cannot find module … db-check-backup.js`, the live release is older than the restore check, and the backup is not to blame. Copy the file to the Mac (`scp antonio@home-server:/media/hdd-data/cartoline/backups/<file> .`), run `npm run db:check-backup -- --file <file>` there, and if it passes run the block again without the `runuser … db-check-backup.js` line of step 1.
- **`Ripristino annullato`:** no file was moved and the units were started again. Solve the error shown and run the block again.
- **`Ripristino non completato`:** the message gives the step, the units that are stopped and the directory with the previous database. If it stopped at step 5, the backup is already in place and checked: try `sudo systemctl start` with the units listed first. Otherwise go back, then solve the error.

### To go back

This also works later, if the restored data turns out to be wrong.

1. `sudo systemctl stop cartoline cartoline-backup.timer` (here and below, leave the timer out if it is not installed).
2. Only if the block got to step 4 or beyond: move any `cartoline.db`, `cartoline.db-wal` and `cartoline.db-shm` now in `/media/hdd-data/cartoline` into a new directory. They belong to the restored copy. If the block stopped at step 3, **leave them where they are**: they are still the previous database, a `-wal` included.
3. Move the files that are in `prima-del-ripristino-…` back to `/media/hdd-data/cartoline`.
4. `sudo systemctl start cartoline cartoline-backup.timer`.

Delete `prima-del-ripristino-…` by hand once the data has been checked; nothing does it automatically.
