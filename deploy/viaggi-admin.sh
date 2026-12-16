#!/usr/bin/env bash
# Server-side wrapper for the compiled admin CLIs: loads /etc/viaggi/env (as root,
# without sourcing it) and runs the CLI as user viaggi from /opt/viaggi/current.
# Re-runs itself through sudo when started as antonio.
set -euo pipefail

ENV_FILE=/etc/viaggi/env
CURRENT=/opt/viaggi/current

usage() {
  cat <<'EOF'
Uso: deploy/viaggi-admin.sh <comando> [argomenti]

Comandi (girano come utente viaggi, con il database di /etc/viaggi/env):
  set-password --user <id>                 imposta la password (solo da terminale, senza eco)
  set-login --user <id> --login <login>    imposta il login Tailscale di un utente
  import-dublino                           importa il viaggio a Dublino (se manca)
  oauth-revoke --user <id> [--client <id>] revoca gli accessi OAuth di un utente
  db-backup [etichetta]                    backup online in <cartella del DB>/backups/
                                           (nulla da fare se il database non esiste ancora)
Esempio: sudo deploy/viaggi-admin.sh set-password --user antonio
EOF
}

case "${1:-}" in
  -h | --help) usage; exit 0 ;;
  set-password | set-login | import-dublino | oauth-revoke | db-backup) ;;
  "") usage >&2; exit 2 ;;
  *) echo "Comando sconosciuto: $1" >&2; usage >&2; exit 2 ;;
esac
CMD=$1
shift
for arg in "$@"; do
  case "$arg" in
    --db | --db=*) echo "Errore: il database viene da $ENV_FILE, non passare --db." >&2; exit 2 ;;
    --stdin) echo "Errore: le password si inseriscono solo da terminale." >&2; exit 2 ;;
  esac
done

if [[ "$(uname -s)" != "Linux" || "$(hostname -s)" != "home-server" ]]; then
  echo "Errore: va eseguito su home-server (qui: $(hostname -s))." >&2
  exit 1
fi
if [[ "$(id -u)" -ne 0 ]]; then
  exec sudo bash "$0" "$CMD" "$@"
fi

# Reads one KEY=VALUE from the env file without executing it.
env_value() {
  local line
  line=$(grep -m1 "^$1=" "$ENV_FILE" || true)
  printf '%s' "${line#*=}"
}
[[ -r "$ENV_FILE" ]] || { echo "Errore: manca $ENV_FILE (deploy/setup-server.sh)." >&2; exit 1; }
DB=$(env_value VIAGGI_DB)
[[ "$DB" == /* ]] || { echo "Errore: VIAGGI_DB in $ENV_FILE deve essere un percorso assoluto." >&2; exit 1; }

case "$CMD" in
  set-password) CLI=user-set-password ;;
  set-login) CLI=user-set-login ;;
  import-dublino) CLI=import-dublino/main ;;
  oauth-revoke) CLI=oauth-revoke ;;
  db-backup)
    CLI=db-backup
    if [[ ! -f "$DB" ]]; then
      echo "Database $DB assente: nessun backup da fare."
      exit 0
    fi
    label=${1:-manuale}
    [[ "$label" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Errore: etichetta non valida: $label" >&2; exit 2; }
    set -- --out "$(dirname "$DB")/backups/$label-$(date -u +%Y%m%dT%H%M%SZ).db"
    ;;
esac

[[ -e "$CURRENT/dist/node/scripts/$CLI.js" ]] || { echo "Errore: manca $CURRENT/dist/node/scripts/$CLI.js (nessun deploy?)." >&2; exit 1; }
umask 077
cd "$CURRENT"
echo "+ ($CURRENT, utente viaggi) node dist/node/scripts/$CLI.js --db $DB $*"
exec sudo -u viaggi -- env -i PATH=/usr/bin:/bin NODE_ENV=production VIAGGI_DB="$DB" \
  /usr/bin/node "dist/node/scripts/$CLI.js" --db "$DB" "$@"
