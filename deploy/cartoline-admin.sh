#!/usr/bin/env bash
# Server-side wrapper for the compiled admin CLIs: loads /etc/cartoline/env (as root,
# without sourcing it) and runs the CLI as user cartoline from /opt/cartoline/current.
# Re-runs itself through sudo when started as antonio.
set -euo pipefail

ENV_FILE=/etc/cartoline/env
CURRENT=/opt/cartoline/current
KEEP_PRE_DEPLOY=10

# Deletes all but the newest $2 pre-deploy backups in $1. backups/ is writable by cartoline,
# by group hdd-data and through the [data] Samba share (exFAT HDD, #66),
# so names read from it are untrusted: listing and deleting run as cartoline (never root),
# names travel NUL-separated, and only exact pre-deploy-<UTC>-<sha>.db files qualify.
rotate_pre_deploy() {
  local dir=$1 keep=$2 re f i
  local -a files=()
  re="^${dir}/pre-deploy-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,40}\\.db\$"
  # Odd names (newlines, other text) are neither counted nor deleted.
  while IFS= read -r -d '' f; do
    if [[ "$f" =~ $re ]]; then files+=("$f"); fi
  done < <(sudo -u cartoline -- find "$dir" -maxdepth 1 -type f -name 'pre-deploy-*.db' -print0 | sort -zr)
  for ((i = keep; i < ${#files[@]}; i++)); do
    echo "rimuovo il vecchio backup ${files[i]##*/}"
    sudo -u cartoline -- rm -f -- "${files[i]}"
  done
}

usage() {
  cat <<'EOF'
Uso: sudo cartoline-admin <comando> [argomenti]

Comandi (girano come utente cartoline, con il database di /etc/cartoline/env):
  set-password --user <id>                 imposta la password (solo da terminale, senza eco)
  set-login --user <id> --login <login>    imposta il login Tailscale di un utente
  import-dublino                           importa il viaggio a Dublino (se manca)
  oauth-revoke --user <id> [--client <id>] revoca gli accessi OAuth di un utente
  db-backup                                backup online in <cartella del DB>/backups/manuale-<ora>.db
  db-backup --pre-deploy <sha>             backup pre-deploy-<ora>-<sha>.db; tiene gli ultimi 10
                                           pre-deploy-*.db (i pre-prune-*.db non vengono toccati)
                                           (nulla da fare se il database non esiste ancora)
Esempio: sudo cartoline-admin set-password --user antonio
(cartoline-admin è la copia di root in /usr/local/sbin, installata da deploy/setup-server.sh)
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
# Root runs only the root-owned copy, never one in a directory antonio can write.
ADMIN_BIN=/usr/local/sbin/cartoline-admin
if [[ "$(id -u)" -ne 0 ]]; then
  cmp -s "$0" "$ADMIN_BIN" || echo "Attenzione: $ADMIN_BIN è diverso da $0: rilancia deploy/setup-server.sh --apply." >&2
  exec sudo "$ADMIN_BIN" "$CMD" "$@"
fi
if [[ "$(readlink -f "$0")" != "$ADMIN_BIN" ]]; then
  echo "Errore: da root usa $ADMIN_BIN (installato da deploy/setup-server.sh), non $0." >&2
  exit 1
fi

# Reads one KEY=VALUE from the env file without executing it.
env_value() {
  local line
  line=$(grep -m1 "^$1=" "$ENV_FILE" || true)
  printf '%s' "${line#*=}"
}
[[ -r "$ENV_FILE" ]] || { echo "Errore: manca $ENV_FILE (deploy/setup-server.sh)." >&2; exit 1; }
DB=$(env_value CARTOLINE_DB)
[[ "$DB" == /* ]] || { echo "Errore: CARTOLINE_DB in $ENV_FILE deve essere un percorso assoluto." >&2; exit 1; }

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
    BACKUPS="$(dirname "$DB")/backups"
    STAMP=$(date -u +%Y%m%dT%H%M%SZ)
    if [[ "${1:-}" == --pre-deploy ]]; then
      [[ "${2:-}" =~ ^[0-9a-f]{7,40}$ ]] || { echo "Errore: sha non valido: ${2:-}" >&2; exit 2; }
      PRE_DEPLOY=1
      set -- --out "$BACKUPS/pre-deploy-$STAMP-$2.db"
    elif [[ $# -eq 0 ]]; then
      set -- --out "$BACKUPS/manuale-$STAMP.db"
    else
      echo "Uso: db-backup [--pre-deploy <sha>]" >&2
      exit 2
    fi
    ;;
esac

[[ -e "$CURRENT/dist/node/scripts/$CLI.js" ]] || { echo "Errore: manca $CURRENT/dist/node/scripts/$CLI.js (nessun deploy?)." >&2; exit 1; }
umask 077
cd "$CURRENT"
echo "+ ($CURRENT, utente cartoline) node dist/node/scripts/$CLI.js --db $DB $*"
sudo -u cartoline -- env -i PATH=/usr/bin:/bin NODE_ENV=production CARTOLINE_DB="$DB" \
  /usr/bin/node "dist/node/scripts/$CLI.js" --db "$DB" "$@"

# Rotation: keep the newest $KEEP_PRE_DEPLOY pre-deploy backups; never touch any other file.
if [[ "${PRE_DEPLOY:-0}" -eq 1 ]]; then
  rotate_pre_deploy "$BACKUPS" "$KEEP_PRE_DEPLOY"
fi
