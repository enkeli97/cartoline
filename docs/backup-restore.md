# Backups and restore

## What exists

On the server, all in `/media/hdd-data/cartoline/backups/`, each a complete copy of the database:

| File | Made | Kept |
|---|---|---|
| `nightly-<UTC>.db` | every night at 05:15 plus up to 15 minutes (`cartoline-backup.timer`) | newest 30 |
| `pre-deploy-<UTC>-<sha>.db` | before every deploy | newest 10 |
| `pre-prune-<UTC>.db` | before old revisions are pruned | newest 5 |
| `manuale-<UTC>.db` | `sudo cartoline-admin db-backup` | until deleted by hand |

They sit on the same disk as the database: they protect from mistakes and corruption, **not** from losing the disk. For that there is a weekly copy on Antonio's Mac, in `~/Library/Application Support/Cartoline/backups/` (newest 12): see "The weekly copy on the Mac".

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

## The weekly copy on the Mac

The Mac pulls the copy over Tailscale with the same ssh access as `deploy/deploy.sh`; the server has no access to the Mac. Every day at 12:30, or at the next wake-up, and at every login, a launchd agent runs `copy`. It does nothing until the newest copy on the Mac is 7 days old. Then it takes the newest `nightly-*.db`, proves it restorable with the check below, and only then gives it its final name and deletes all but the newest 12. A file of 200 MB or more is refused (`MAX_MB` in the script; the database is a few MB). A failed run never deletes a copy.

Antonio runs these from the repo (without `--apply` they only show the plan):

```bash
deploy/mac-backup.sh install --apply   # compile, install and activate; the first copy starts at once
deploy/mac-backup.sh status            # agent, copies and log
deploy/mac-backup.sh copy --apply      # run it now (still only if 7 days have passed)
deploy/mac-backup.sh remove --apply    # deactivate; the copies stay
```

Install it after the first nightly backup exists on the server, with ssh already working from the Terminal: the host key must be known, because the job never accepts a new one. `install` makes its own copy of the script and of the restore check in `~/Library/Application Support/Cartoline/copia-settimanale/`, so moving the repo or changing branch does not matter. Run `install --apply` again after a release that changes the database schema, after a new Node major version, or after changing the script.

**ssh key.** The job cannot ask for a passphrase. If the key has one, store it once with `ssh-add --apple-use-keychain ~/.ssh/id_ed25519`; the job loads it from the keychain.

**Notifications.** The log is `~/Library/Logs/cartoline-copia-settimanale.log`. A macOS notification appears when something needs attention; if the one sent by `install` does not show up, allow them in System Settings > Notifications (Script Editor).

| Notification | What to do |
|---|---|
| `home-server non raggiungibile …` | Only after 14 days without a new copy. Check Tailscale on both sides and `ssh antonio@home-server`; the log has the ssh error |
| `il backup notturno … sembra fermo` | The newest nightly on the server is 3 or more days old: see "Did the last night work?" above |
| `nessun backup notturno valido`, `… non si legge` | Same check; also that the HDD is mounted |
| `… non supera la prova di ripristino` | The file was discarded. If the log says the database is damaged, look at the server's backups now. If a deploy has just changed the schema, run `install --apply` again |
| `il controllo dei backup non parte` | Node was upgraded or removed: `install --apply` again |
| `home-server rifiuta la chiave ssh` | At once, not after 14 days. Try `ssh antonio@home-server` from the Terminal; if the key has a passphrase, store it in the keychain (above) |
| `la chiave di home-server è sconosciuta o cambiata` | At once. Expected only if the server was reinstalled. Check the fingerprint on the server itself before accepting it; otherwise something else may be answering in its place |
| `non c'è più spazio sul Mac` | Free some space; the next run tries again |
| `copia di … non riuscita (codice …)` | The server answered but could not send the file: the log has its error. The next run tries again |
| `… è vuoto o supera 200 MB` | The newest nightly on the server is not a normal backup: look at it there |
| `copia settimanale non installata` | The installed program is incomplete: `install --apply` again |
| `la copia settimanale … si è interrotta per un errore` | Anything else, for example a directory that cannot be written: the last lines of the log say which command failed |

Because the server is contacted about once a week, a stopped nightly backup can take up to about ten days to be noticed here.

**Privacy.** The file holds password and token hashes. The directory is 0700 and the files are 0600; it is not a folder that iCloud Drive syncs. Keep FileVault on. Time Machine does include it, which is one more copy, so the Time Machine disk should be encrypted too; to leave it out: `tmutil addexclusion ~/Library/Application\ Support/Cartoline/backups`.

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

### From the copy on the Mac

When the server's disk, or all its backups, are gone. If the disk was replaced, first run `deploy/setup-server.sh --apply` and `deploy/deploy.sh --apply`, so that the app runs (with an empty database). Then, on the Mac, choose the file and send it to the server:

```bash
F=nightly-AAAAMMGGTHHMMSSZ.db
npm run db:check-backup -- --file "$HOME/Library/Application Support/Cartoline/backups/$F"
scp "$HOME/Library/Application Support/Cartoline/backups/$F" antonio@home-server:/media/hdd-data/cartoline/backups/
```

Run the restore block above on the server with the same name in `B`. Up to a week of changes is lost, or more if the last copies failed. On a disk that is not exFAT `antonio` cannot write there: `scp` the file to `/tmp/` and then, on the server, `sudo install -o cartoline -g cartoline -m 600 /tmp/<file> /media/hdd-data/cartoline/backups/ && rm /tmp/<file>`.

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
