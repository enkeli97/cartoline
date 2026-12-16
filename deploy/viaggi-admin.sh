#!/usr/bin/env bash
# Runs on home-server, as root (sudo): loads /etc/viaggi/env and runs one of the
# compiled admin CLIs of the active release as the viaggi user.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

usage() {
  cat <<'HELP'
Uso: sudo bash deploy/viaggi-admin.sh <comando> [argomenti]

Comandi (eseguiti come utente viaggi, con /etc/viaggi/env):
  set-password --user <id>          imposta la password (chiesta nel terminale)
  set-login --user <id> --login <login Tailscale>
  import-dublino                    importa la guida di Dublino
  oauth-revoke --user <id> [--client <id>]
  db-backup                         backup in /var/lib/viaggi/backups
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

[[ "$EUID" -eq 0 ]] || die "lancia lo script con sudo."
[[ -r "$ENV_FILE" ]] || die "manca $ENV_FILE (deploy/setup-server.sh)."
[[ -d "$CURRENT_LINK" ]] || die "nessuna release attiva in $CURRENT_LINK (deploy/deploy.sh)."

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
[[ -n "${VIAGGI_DB:-}" ]] || die "VIAGGI_DB manca in $ENV_FILE."

extra=()
if [[ "$cmd" == db-backup ]]; then
  extra=(--out "$BACKUP_DIR/pre-deploy-$(date +%Y%m%d-%H%M%S).db")
fi

cd "$CURRENT_LINK"
exec runuser -u "$SERVICE_USER" -- env NODE_ENV="$NODE_ENV" VIAGGI_DB="$VIAGGI_DB" \
  node "dist/node/$script" --db "$VIAGGI_DB" "${extra[@]}" "$@"
