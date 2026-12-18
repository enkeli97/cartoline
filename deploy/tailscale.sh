#!/usr/bin/env bash
# Publishes Cartoline with Tailscale on home-server:
#   :8443 (tailnet only, serve)  -> unix:/run/cartoline/web.sock web app
#   :443  (public, funnel)       -> 127.0.0.1:3001 MCP + OAuth
# The web app is never published with funnel. Other serve/funnel ports are left alone.
# Dry run by default; --apply runs the tailscale commands through sudo.
set -euo pipefail

usage() {
  cat <<'EOF'
Uso: deploy/tailscale.sh [--apply] [up|off|status]

  up      (predefinito) pubblica 8443 -> unix:/run/cartoline/web.sock solo nella
          tailnet e 443 -> 127.0.0.1:3001 su internet (Funnel). Si ferma se 443 o
          8443 puntano già a qualcos'altro, se 3001 è di un altro processo o se
          home-server non ha il tag tag:cartoline (deploy/tailscale-acl.example.hujson).
  off     toglie funnel da 443 e serve da 8443 (le altre porte restano).
  status  mostra lo stato di serve e di funnel (sola lettura).
Senza --apply up e off mostrano soltanto i comandi ([dry-run]).
EOF
}

APPLY=0
ACTION=up
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    up | off | status) ACTION=$arg ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

run() {
  if [[ "$APPLY" -eq 1 ]]; then
    printf '+ %s\n' "$*"
    "$@"
  else
    printf '[dry-run] %s\n' "$*"
  fi
}

guard() {
  if [[ "$APPLY" -eq 1 || "$ACTION" == status ]]; then echo "Errore: $1" >&2; exit 1; fi
  echo "Attenzione: $1 (solo dry run)"
}
[[ "$(uname -s)" == "Linux" && "$(hostname -s)" == "home-server" ]] || guard "va eseguito su home-server (qui: $(hostname -s))"
if [[ "$(id -u)" -eq 0 ]]; then
  echo "Errore: eseguilo come antonio, non come root: i comandi che servono usano sudo da soli." >&2
  exit 1
fi

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# Checks the serve config with tailscale-check.mjs (fails closed on an unknown JSON shape):
#   pre:  443 and 8443 free or already ours, funnel on no port but :443
#   post: 443 -> 127.0.0.1:3001 with funnel on, 8443 -> the socket with funnel off
check_serve() {
  sudo tailscale serve status --json | node "$SCRIPT_DIR/tailscale-check.mjs" "$1"
}

# home-server must be tagged: otherwise a local process that opens https://<host>:8443 gets the
# login of the node's owner from tailscaled (#59).
check_tag() {
  tailscale status --self --json | node "$SCRIPT_DIR/tailscale-check.mjs" tag
}

# 127.0.0.1:3001 must be free or held while cartoline is active. The web app's socket needs no
# check: only root can create anything in /run, so no other process can take its place.
check_local_port() {
  local lines
  lines=$(ss -ltnH | awk '$4 ~ /:3001$/')
  if [[ -n "$lines" && "$(systemctl is-active cartoline || true)" != active ]]; then
    echo "Errore: la porta 3001 è occupata ma cartoline non è attivo:" >&2
    printf '%s\n' "$lines" >&2
    exit 1
  fi
  echo "ok: 3001 libera o di cartoline"
}

case "$ACTION" in
  status)
    sudo tailscale serve status
    sudo tailscale funnel status
    ;;
  up)
    if [[ "$APPLY" -eq 1 ]]; then
      if ! check_tag; then
        echo "Non pubblico nulla. Assegna il tag dalla console di Tailscale, dopo aver letto le note" >&2
        echo "in deploy/tailscale-acl.example.hujson, poi ripeti up." >&2
        # An earlier `up` may still be published (the tag can be lost with a new login).
        if ! published=$(sudo tailscale serve status --json); then
          echo "Non riesco a leggere se la web app è già pubblicata: controlla con deploy/tailscale.sh status." >&2
        elif [[ "$published" == *unix:/run/cartoline/web.sock* || "$published" == *http://127.0.0.1:3000* ]]; then
          echo "ATTENZIONE: la web app è già pubblicata su 8443 senza tag. Toglila subito: deploy/tailscale.sh off --apply" >&2
        fi
        exit 1
      fi
      if ! check_serve pre; then
        echo "Se 8443 punta ancora a http://127.0.0.1:3000 (Cartoline prima del socket), togli prima" >&2
        echo "la vecchia configurazione: deploy/tailscale.sh off --apply, poi ripeti up." >&2
        exit 1
      fi
      check_local_port
    else
      echo "[dry-run] controllo prima: status --self --json con tailscale-check.mjs tag, serve status --json con tailscale-check.mjs pre, ss -ltnH (porta locale 3001)"
    fi
    run sudo tailscale serve --bg --https=8443 unix:/run/cartoline/web.sock
    run sudo tailscale funnel --bg --https=443 http://127.0.0.1:3001
    if [[ "$APPLY" -eq 1 ]]; then
      if ! check_serve post; then
        echo "La configurazione pubblicata non è quella attesa. Per annullarla: deploy/tailscale.sh off --apply" >&2
        exit 1
      fi
    else
      echo "[dry-run] controllo dopo: serve status --json con tailscale-check.mjs post"
    fi
    ;;
  off)
    run sudo tailscale funnel --https=443 off
    run sudo tailscale serve --https=8443 off
    ;;
esac
[[ "$APPLY" -eq 1 || "$ACTION" == status ]] || echo "Nessuna modifica (dry run). Ripeti con --apply."
