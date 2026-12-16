#!/usr/bin/env bash
# Installed by setup-server.sh as /usr/local/sbin/viaggi-admin (root-owned).
# Runs as root (sudo): loads /etc/viaggi/env and runs one of the compiled admin
# CLIs of the active release as the viaggi user. Self-contained on purpose: root
# must not source files from the release directories, which antonio can write.
set -euo pipefail

readonly ENV_FILE=/etc/viaggi/env
readonly CURRENT_LINK=/opt/viaggi/current
readonly BACKUP_DIR=/media/hdd-data/viaggi/backups

die() {
  printf 'Errore: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<'HELP'
Uso: sudo viaggi-admin <comando> [argomenti]

Comandi (eseguiti come utente viaggi, con /etc/viaggi/env):
  set-password --user <id>          imposta la password (chiesta nel terminale)
  set-login --user <id> --login <login Tailscale>
  import-dublino                    importa la guida di Dublino
  oauth-revoke --user <id> [--client <id>]
  db-backup                         backup in /media/hdd-data/viaggi/backups
HELP
}

cmd="${1:-}"
case "$cmd" in
  --help) usage; exit 0 ;;
  set-password) script=scripts/user-set-password.js ;;
  set-login) script=scripts/user-set-login.js ;;
  import-dublino) script=scripts/import-dublino/main.js ;;
  oauth-revoke) script=scripts/oauth-revoke.js ;;
  db-backup) script=scripts/db-backup.js ;;
  *) usage >&2; exit 1 ;;
esac
shift

[[ "$EUID" -eq 0 ]] || die "lancia il comando con sudo."
[[ -r "$ENV_FILE" ]] || die "manca $ENV_FILE (deploy/setup-server.sh)."
[[ -d "$CURRENT_LINK" ]] || die "nessuna release attiva in $CURRENT_LINK (deploy/deploy.sh)."

# Read only the two values we need; the env file is never executed as a script.
env_value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
db=$(env_value VIAGGI_DB)
node_env=$(env_value NODE_ENV)
[[ -n "$db" ]] || die "VIAGGI_DB manca in $ENV_FILE."

extra=()
if [[ "$cmd" == db-backup ]]; then
  extra=(--out "$BACKUP_DIR/pre-deploy-$(date +%Y%m%d-%H%M%S).db")
fi

umask 077 # no effect on the exFAT HDD (mount options decide), kept for anything else
cd "$CURRENT_LINK"
exec runuser -u viaggi -- env -i PATH=/usr/bin:/bin NODE_ENV="${node_env:-production}" VIAGGI_DB="$db" \
  node "dist/node/$script" --db "$db" "${extra[@]}" "$@"
