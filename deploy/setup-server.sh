#!/usr/bin/env bash
# One-time (idempotent) server setup: service user, directories, env file and
# systemd unit. Does not start the service. Dry run by default; --apply executes.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib.sh
. "$here/lib.sh"

usage() {
  cat <<'HELP'
Uso: bash deploy/setup-server.sh --public-url https://<host>.<tailnet>.ts.net [--apply]

Prepara il server: utente di sistema viaggi, cartelle /opt/viaggi (codice),
/media/hdd-data/viaggi (database e backup, l'utente viaggi entra nel gruppo
hdd-data), /etc/viaggi/env (solo se manca), il comando
/usr/local/sbin/viaggi-admin e l'unità systemd viaggi.service (abilitata, non avviata). Si può rilanciare senza danni.
Senza --apply mostra soltanto i comandi.
HELP
}

public_url=""
args=("$@")
while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --public-url) public_url="${2:-}"; shift ;;
    --help) usage; exit 0 ;;
    *) usage; exit 1 ;;
  esac
  shift
done

[[ "$public_url" =~ ^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$ ]] ||
  die "indica --public-url https://<host>.<tailnet>.ts.net (https, senza percorso né barra finale)."

owner="${SUDO_USER:-$(id -un)}"
[[ "$owner" != root ]] || die "lancia lo script come utente normale (non root): la cartella del codice è sua."

[[ "$APPLY" == 1 ]] && become_root "${args[@]}"

if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  run useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SERVICE_USER"
else
  info "Utente $SERVICE_USER già presente."
fi

run install -d -o "$owner" -g "$owner" -m 755 "$APP_ROOT" "$RELEASES_DIR"
# exFAT: owners and modes come from the mount options, so no chown/chmod here.
if ! grep -q "^$DATA_GROUP:" /etc/group || ! ls "$DATA_MOUNT/" >/dev/null 2>&1; then
  msg="serve $DATA_MOUNT montato con il gruppo $DATA_GROUP."
  if [[ "$APPLY" == 1 ]]; then die "$msg"; else info "Attenzione: $msg"; fi
fi
run usermod -aG "$DATA_GROUP" "$SERVICE_USER"
run mkdir -p "$DATA_DIR" "$BACKUP_DIR"
run install -d -o root -g "$SERVICE_USER" -m 750 "$ENV_DIR"

if [[ -e "$ENV_FILE" ]]; then
  info "$ENV_FILE esiste già: non lo tocco."
else
  [[ "$EUID" -eq 0 ]] || info "Se $ENV_FILE manca (senza sudo non si vede), viene scritto così:"
  tmp_env=$(mktemp)
  trap 'rm -f "$tmp_env"' EXIT
  sed "s|PUBLIC_URL_PLACEHOLDER|$public_url|" "$here/env.example" >"$tmp_env"
  # The env file holds no secrets (passwords are hashed in the database), so it can be shown.
  info "Contenuto di $ENV_FILE:"
  grep -v '^#' "$tmp_env" | sed 's/^/    /'
  run install -o root -g "$SERVICE_USER" -m 640 "$tmp_env" "$ENV_FILE"
fi

# Root runs viaggi-admin (deploy.sh backups), so it is a root-owned copy, outside
# the release directories that antonio can write. Rerun this script after changing it.
run install -o root -g root -m 755 "$here/viaggi-admin.sh" "$ADMIN_BIN"
run install -o root -g root -m 644 "$here/viaggi.service" "$UNIT_FILE"
run systemctl daemon-reload
run systemctl enable viaggi.service
info "Il servizio parte al primo deploy (deploy/deploy.sh dal Mac)."
