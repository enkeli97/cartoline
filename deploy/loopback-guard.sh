#!/usr/bin/env bash
# OPT-IN guard against local header spoofing: other local processes (any non-root
# user) could connect to 127.0.0.1:3001 (MCP + OAuth) and send forged
# X-Forwarded-For headers. This adds one nftables rule, in its own table
# `inet cartoline`, that rejects loopback connections to 3001 from any uid but
# root (tailscaled runs as root: deploy/preflight.sh reports its uid).
# The web app does not need this rule: its unix socket can be opened only by root and cartoline
# (#59). Local requests to https://<host>:8443 are a different path, and are safe only while
# home-server has tag:cartoline (checked by deploy/tailscale.sh up and deploy/preflight.sh).
# It never touches or flushes any other table.
# The rule is reloaded at every start of cartoline through a systemd drop-in
# (ExecStartPre=+<nft> -f, with the path found by command -v), so it survives
# reboots. Dry run by default.
set -euo pipefail

NFT_FILE=/etc/cartoline/loopback-guard.nft
DROPIN_DIR=/etc/systemd/system/cartoline.service.d
DROPIN=$DROPIN_DIR/loopback-guard.conf

usage() {
  cat <<'EOF'
Uso: deploy/loopback-guard.sh [--apply] [--remove]

Facoltativo. Blocca le connessioni locali a 127.0.0.1:3001 da qualunque
utente tranne root (tailscaled), così altri programmi del server non possono
fingersi Tailscale. La web app non è coperta da questa regola: la proteggono il
socket unix e il tag tag:cartoline di home-server (deploy/preflight.sh li controlla).
Crea solo la tabella nftables `inet cartoline` (le altre tabelle non vengono
toccate), il file /etc/cartoline/loopback-guard.nft e un
drop-in di cartoline.service che ricarica la regola a ogni avvio.
  (nessuna opzione)  mostra i comandi ([dry-run])
  --apply            applica (chiede conferma, poi usa sudo)
  --remove --apply   toglie tabella, file e drop-in
Nota: dopo l'attivazione anche curl da antonio verso 127.0.0.1:3001 viene
rifiutato; usa l'indirizzo pubblico.
EOF
}

APPLY=0
REMOVE=0
FROM_SUDO=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --remove) REMOVE=1 ;;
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

guard() {
  if [[ "$APPLY" -eq 1 ]]; then echo "Errore: $1" >&2; exit 1; fi
  echo "Attenzione: $1 (solo dry run)"
}
[[ "$(uname -s)" == "Linux" && "$(hostname -s)" == "home-server" ]] || guard "va eseguito su home-server (qui: $(hostname -s))"
if [[ "$(id -u)" -eq 0 && "$FROM_SUDO" -eq 0 ]]; then
  echo "Errore: eseguilo come antonio, non come root: con --apply usa sudo da solo." >&2
  exit 1
fi
NFT_BIN=$(command -v nft || true)
if [[ -z "$NFT_BIN" ]]; then
  guard "nft non trovato (pacchetto nftables): questo script non lo installa"
  NFT_BIN='<percorso di nft>'
fi

# Declaring the table first makes the delete safe when it does not exist yet;
# the whole file is applied atomically and only ever names table inet cartoline.
RULES='table inet cartoline
delete table inet cartoline
table inet cartoline {
  chain output {
    type filter hook output priority 0; policy accept;
    oifname "lo" tcp dport 3001 meta skuid != 0 reject
  }
}'
DROPIN_TEXT="[Service]
ExecStartPre=+$NFT_BIN -f $NFT_FILE"

write_file() { # path mode content
  if [[ "$APPLY" -eq 1 && "$(id -u)" -eq 0 ]]; then
    printf '+ scrivo %s\n' "$1"
    printf '%s\n' "$3" >"$1"
    chmod "$2" "$1"
  else
    printf '[dry-run] scrivo %s (%s):\n%s\n' "$1" "$2" "$3"
  fi
}

plan() {
  if [[ "$REMOVE" -eq 1 ]]; then
    if [[ "$APPLY" -eq 1 && "$(id -u)" -eq 0 ]] && ! nft list table inet cartoline >/dev/null 2>&1; then
      echo "ok: tabella inet cartoline assente"
    else
      run nft delete table inet cartoline
    fi
    run rm -f "$DROPIN" "$NFT_FILE"
    run systemctl daemon-reload
  else
    write_file "$NFT_FILE" 644 "$RULES"
    run nft -f "$NFT_FILE"
    run install -d -o root -g root -m 755 "$DROPIN_DIR"
    write_file "$DROPIN" 644 "$DROPIN_TEXT"
    run systemctl daemon-reload
    run nft list table inet cartoline
  fi
}

if [[ "$APPLY" -eq 1 && "$(id -u)" -ne 0 ]]; then
  APPLY=0
  echo "Piano:"
  plan
  confirm "Procedo con sudo?" || { echo "Annullato."; exit 1; }
  args=(--apply --from-sudo)
  [[ "$REMOVE" -eq 1 ]] && args+=(--remove)
  exec sudo bash "$0" "${args[@]}"
fi

plan
[[ "$APPLY" -eq 1 ]] || echo "Nessuna modifica (dry run). Ripeti con --apply."
