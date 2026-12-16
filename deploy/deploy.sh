#!/usr/bin/env bash
# Runs on the Mac. Tests and builds the current commit, copies a release to
# home-server with rsync, installs production dependencies there, verifies the
# runtime, backs up the database, switches /opt/viaggi/current and restarts the
# service. Never runs git pull, a build or drizzle-kit on the server.
# Dry run by default; --apply executes. --rollback goes back to the previous release.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

usage() {
  cat <<'HELP'
Uso: bash deploy/deploy.sh [--apply] [--rollback] [--host utente@server]

Dal Mac: esegue test e typecheck, compila, copia la release su home-server con
rsync, installa le dipendenze di produzione, verifica il runtime, fa il backup
del database, attiva la nuova release e riavvia il servizio. Tiene le ultime 3
release. Senza --apply mostra soltanto i comandi.

  --rollback  torna alla release precedente e riavvia. Attenzione: le migrazioni
              del database non si annullano; dopo una migrazione serve il backup.
  --host      server SSH (predefinito: antonio@home-server)

La password di sudo sul server viene chiesta nel terminale.
HELP
}

host=antonio@home-server
rollback=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --rollback) rollback=1 ;;
    --host) host="${2:-}"; shift ;;
    --help) usage; exit 0 ;;
    *) usage; exit 1 ;;
  esac
  shift
done
[[ "$host" =~ ^[A-Za-z0-9._@-]+$ && "$host" != -* ]] || die "server non valido: usa --host utente@server."

health_check="for i in 1 2 3 4 5 6 7 8 9 10; do curl -fsS http://127.0.0.1:3000/health && exit 0; sleep 2; done; echo 'Il servizio non risponde.' >&2; exit 1"

if [[ "$rollback" == 1 ]]; then
  # The release before the active one, by modification time (newest first).
  switch_back="set -e; cd $RELEASES_DIR; cur=\$(basename \"\$(readlink -f $CURRENT_LINK)\"); prev=\$(ls -1t | awk -v c=\"\$cur\" 'f {print; exit} \$0 == c {f = 1}'); [ -n \"\$prev\" ] || { echo 'Nessuna release precedente.' >&2; exit 1; }; echo \"Torno a \$prev\"; ln -sfn $RELEASES_DIR/\$prev $APP_ROOT/current.new; mv -T $APP_ROOT/current.new $CURRENT_LINK; sudo systemctl restart viaggi.service"
  run ssh -t "$host" "$switch_back"
  run ssh "$host" "$health_check" || die "il servizio non risponde: controlla con journalctl -u viaggi."
  exit 0
fi

cd "$(git rev-parse --show-toplevel)"
if [[ -n "$(git status --porcelain)" ]]; then
  [[ "$APPLY" == 1 ]] && die "ci sono modifiche non salvate: il deploy parte solo da un commit pulito."
  info "Attenzione: ci sono modifiche non salvate (con --apply il deploy si ferma)."
fi
sha=$(git rev-parse --short=12 HEAD)
release="$RELEASES_DIR/$sha"
info "Release $sha verso $host:$release"

# Never rewrite the release that is running.
if [[ "$APPLY" == 1 ]]; then
  # shellcheck disable=SC2029 # CURRENT_LINK is a local constant, expanded on purpose
  active=$(ssh "$host" "readlink -f $CURRENT_LINK 2>/dev/null || true") || die "il server $host non risponde via ssh."
  [[ "$active" != "$release" ]] || die "la release $sha è già quella attiva: fai un nuovo commit per un nuovo deploy."
else
  run ssh "$host" "readlink -f $CURRENT_LINK"
fi

run npm test
run npm run typecheck
run npm run check:web
run npm run build:all

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
chmod 755 "$stage" # rsync -a copies this mode to the release dir, which viaggi must enter
run mkdir -p "$stage/deploy"
run cp -R dist drizzle legacy package.json package-lock.json "$stage/"
run cp deploy/lib.sh deploy/verify-runtime.sh "$stage/deploy/"
run rsync -a --delete "$stage/" "$host:$release/"

# The Mac's openrsync ignores --chmod, so modes are fixed on the server: viaggi must read the release.
install_release="set -e; cd $release; chmod -R go+rX .; npm ci --omit=dev --no-audit --no-fund; chmod -R go+rX node_modules; bash deploy/verify-runtime.sh"
if ! run ssh "$host" "$install_release"; then
  run ssh "$host" "rm -rf -- $release" # a release that never ran must not count among the 3 kept
  die "installazione o verifica della release fallita: il servizio non è stato toccato."
fi

# Backup (only if a database exists), switch, restart: sudo asks for the password here.
# The backup runs the root-owned copy of viaggi-admin installed by setup-server.sh,
# never a script from the release directory, which antonio can write.
switch="set -e; if sudo test -f $DATA_DIR/viaggi.db; then sudo $ADMIN_BIN db-backup; fi; ln -sfn $release $APP_ROOT/current.new; mv -T $APP_ROOT/current.new $CURRENT_LINK; sudo systemctl restart viaggi.service"
run ssh -t "$host" "$switch"
if ! run ssh "$host" "$health_check"; then
  die "la nuova release non risponde. Per tornare indietro: bash deploy/deploy.sh --rollback --apply"
fi

# Keep the last 3 releases; never delete the active one.
prune="set -e; cd $RELEASES_DIR; cur=\$(basename \"\$(readlink -f $CURRENT_LINK)\"); ls -1t | tail -n +4 | grep -vx \"\$cur\" | while read -r old; do rm -rf -- \"$RELEASES_DIR/\$old\"; done"
run ssh "$host" "$prune"
[[ "$APPLY" == 1 ]] && info "Deploy di $sha completato."
exit 0
