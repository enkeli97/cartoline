#!/usr/bin/env bash
# Installs Node.js 24 from the NodeSource apt repository (pinned to 24.x) and,
# only if missing, rsync (deploy.sh copies releases with it) plus make, g++ and
# python3 (needed only if the better-sqlite3 prebuilt binary cannot be used). Dry run by default; --apply executes.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

usage() {
  cat <<'HELP'
Uso: bash deploy/install-node.sh [--apply]

Installa Node.js 24 dal repository NodeSource (linea 24.x) e, solo se mancano,
rsync (per i deploy) e make, g++, python3 (per compilare better-sqlite3 se serve). Senza --apply mostra soltanto i comandi.
Con --apply scarica lo script di NodeSource, ne mostra lo SHA-256, chiede
conferma e poi lo esegue con sudo. Non aggiorna altri pacchetti.
HELP
}

for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --help) usage; exit 0 ;;
    *) usage; exit 1 ;;
  esac
done

if command -v node >/dev/null 2>&1 && [[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 24 ]]; then
  need_node=0
  info "Node $(node -v) già installato: salto NodeSource."
else
  need_node=1
fi

missing=()
for pkg in make g++ python3 rsync; do
  command -v "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
done

if [[ "$need_node" == 0 && "${#missing[@]}" == 0 ]]; then
  info "Niente da installare."
  exit 0
fi

[[ "$APPLY" == 1 ]] && become_root "$@"

if [[ "$need_node" == 1 ]]; then
  setup=/root/nodesource_setup_24.x.sh
  run curl -fsSL https://deb.nodesource.com/setup_24.x -o "$setup"
  if [[ "$APPLY" == 1 ]]; then
    info "SHA-256 dello script scaricato:"
    sha256sum "$setup"
    info "Puoi leggerlo con: sudo less $setup"
    confirm "Eseguire lo script di NodeSource?" || die "annullato."
  fi
  run bash "$setup"
  run apt-get install -y nodejs
  run rm -f "$setup"
fi
if [[ "${#missing[@]}" -gt 0 ]]; then
  run apt-get install -y --no-upgrade "${missing[@]}"
fi
[[ "$APPLY" == 1 ]] && info "Fatto: $(node -v)."
exit 0
