#!/usr/bin/env bash
# Installs Node 24 on home-server from the NodeSource apt repository.
# Dry run by default; --apply shows the plan, asks, then re-runs itself through sudo.
# What changes on the system (NodeSource's setup script does the first part):
#   - apt-get update (refreshes the package lists of every repository);
#   - apt-get install of ca-certificates, curl, gnupg (may upgrade them if already installed);
#   - /etc/apt/keyrings/nodesource.gpg, /etc/apt/sources.list.d/nodesource.list,
#     /etc/apt/preferences.d/nodejs (pin);
#   - the nodejs package, after a simulation (apt-get -s) shows what it would change.
# No other package is upgraded by this script.
set -euo pipefail

SETUP_URL=https://deb.nodesource.com/setup_24.x
WANT_MAJOR=24

usage() {
  cat <<'EOF'
Uso: deploy/install-node.sh [--apply] [--help]

Installa Node 24 dal repository apt di NodeSource, solo se `node -v` è < 24.
Senza --apply mostra soltanto i comandi ([dry-run]).
Con --apply mostra il piano, chiede conferma e si riavvia con sudo:
  1. scarica setup_24.x in un file temporaneo e ne stampa lo sha256;
  2. chiede conferma, poi esegue lo script di NodeSource, che:
     - esegue apt-get update (liste di tutti i repository);
     - installa ca-certificates, curl e gnupg (se ci sono già, può aggiornarli);
     - scrive /etc/apt/keyrings/nodesource.gpg,
       /etc/apt/sources.list.d/nodesource.list e /etc/apt/preferences.d/nodejs;
  3. simula l'installazione (apt-get -s install --no-install-recommends nodejs)
     e mostra i pacchetti che cambierebbero;
  4. chiede conferma, poi apt-get install -y --no-install-recommends nodejs.
Nessun altro pacchetto viene aggiornato da questo script.
EOF
}

APPLY=0
FROM_SUDO=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --from-sudo) FROM_SUDO=1 ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

run() {
  if [[ "$APPLY" -eq 1 && "$(id -u)" -eq 0 ]]; then
    printf '+ %s\n' "$*"
    "$@"
  else
    printf '[dry-run] %s\n' "$*"
  fi
}

confirm() {
  local answer
  read -r -p "$1 [s/N] " answer </dev/tty
  [[ "$answer" == "s" || "$answer" == "S" ]]
}

# Host and user guards: a dry run only warns, --apply refuses.
guard() {
  if [[ "$APPLY" -eq 1 ]]; then echo "Errore: $1" >&2; exit 1; fi
  echo "Attenzione: $1 (solo dry run)"
}
[[ "$(uname -s)" == "Linux" && "$(hostname -s)" == "home-server" ]] || guard "va eseguito su home-server (qui: $(hostname -s))"
if [[ "$(id -u)" -eq 0 && "$FROM_SUDO" -eq 0 ]]; then
  echo "Errore: eseguilo come antonio, non come root: con --apply usa sudo da solo." >&2
  exit 1
fi

current=""
if command -v node >/dev/null; then current=$(node -v); fi
major=${current#v}; major=${major%%.*}
if [[ -n "$current" && "$major" -ge "$WANT_MAJOR" ]]; then
  [[ "$APPLY" -eq 1 ]] || echo "[dry-run] nessun comando da eseguire"
  echo "Node $current già installato: nulla da fare."
  exit 0
fi
echo "Node attuale: ${current:-assente}. Piano:"

TMP='<file temporaneo>'
plan() {
  run curl -fsSL "$SETUP_URL" -o "$TMP"
  run sha256sum "$TMP"
  run bash "$TMP"
  run apt-get -s install --no-install-recommends nodejs
  run apt-get install -y --no-install-recommends nodejs
}

if [[ "$APPLY" -eq 1 && "$(id -u)" -ne 0 ]]; then
  APPLY=0
  plan
  confirm "Procedo con sudo?" || { echo "Annullato."; exit 1; }
  exec sudo bash "$0" --apply --from-sudo
fi

if [[ "$APPLY" -eq 0 ]]; then
  plan
  echo "Nessuna modifica (dry run). Ripeti con --apply."
  exit 0
fi

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
run curl -fsSL "$SETUP_URL" -o "$TMP"
run sha256sum "$TMP"
echo "Controlla lo script se vuoi: less $TMP"
confirm "Eseguo lo script di NodeSource (apt-get update, ca-certificates/curl/gnupg, chiave e repository)?" || { echo "Annullato."; exit 1; }
run bash "$TMP"
run apt-get -s install --no-install-recommends nodejs
confirm "Installo nodejs con le modifiche mostrate qui sopra?" || { echo "Annullato."; exit 1; }
run apt-get install -y --no-install-recommends nodejs
echo "Installato: node $(node -v), npm $(npm -v) in $(command -v node)"
