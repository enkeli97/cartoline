#!/usr/bin/env bash
# Installs Node 24 on home-server from the NodeSource apt repository.
# Dry run by default; --apply shows the plan, asks, then re-runs itself through sudo.
# Touches only /etc/apt/sources.list.d/nodesource* (plus the key and pin NodeSource's
# setup script writes) and the nodejs package. Never upgrades other packages.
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
  2. chiede di nuovo conferma, poi esegue lo script di NodeSource;
  3. apt-get install -y nodejs (nessun altro pacchetto viene aggiornato da qui).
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

if [[ "$APPLY" -eq 1 && "$(id -u)" -ne 0 ]]; then
  APPLY=0
  echo "[dry-run] curl -fsSL $SETUP_URL -o <file temporaneo>; sha256sum <file temporaneo>"
  echo "[dry-run] bash <file temporaneo>"
  echo "[dry-run] apt-get install -y nodejs"
  confirm "Procedo con sudo?" || { echo "Annullato."; exit 1; }
  exec sudo bash "$0" --apply --from-sudo
fi

if [[ "$APPLY" -eq 0 ]]; then
  run curl -fsSL "$SETUP_URL" -o "<file temporaneo>"
  run sha256sum "<file temporaneo>"
  run bash "<file temporaneo>"
  run apt-get install -y nodejs
  echo "Nessuna modifica (dry run). Ripeti con --apply."
  exit 0
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
run curl -fsSL "$SETUP_URL" -o "$tmp"
run sha256sum "$tmp"
echo "Controlla lo script se vuoi: less $tmp"
confirm "Eseguo lo script di NodeSource?" || { echo "Annullato."; exit 1; }
run bash "$tmp"
run apt-get install -y nodejs
echo "Installato: node $(node -v), npm $(npm -v) in $(command -v node)"
