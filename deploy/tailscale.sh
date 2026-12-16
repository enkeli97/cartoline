#!/usr/bin/env bash
# Publishes Viaggi with Tailscale on home-server:
#   - the web app (127.0.0.1:3000) only to the tailnet, with `serve` on port 8443;
#   - the public MCP/OAuth listener (127.0.0.1:3001) on the internet, with Funnel on port 443.
# The web app port must never be published to the internet. Other ports are left alone.
# Dry run by default; --apply executes.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

usage() {
  cat <<'HELP'
Uso: bash deploy/tailscale.sh [--apply] status|up|off

  status  mostra la configurazione attuale di serve e funnel (non cambia nulla)
  up      web app sulla tailnet (porta 8443) e solo MCP/OAuth su internet (porta 443)
  off     toglie le due pubblicazioni di Viaggi; le altre porte restano com'erano

Senza --apply, up e off mostrano soltanto i comandi. Serve root, oppure
`sudo tailscale set --operator=$USER` una volta.
HELP
}

action=""
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --help) usage; exit 0 ;;
    status | up | off) action="$arg" ;;
    *) usage; exit 1 ;;
  esac
done
[[ -n "$action" ]] || { usage; exit 1; }

# Checks `tailscale serve status --json`.
#   pre:  our two ports hold nothing but our own targets, and the tailnet port is not public.
#   post: web app on the tailnet port only, MCP on the public port, and no port
#         that proxies to the web app is public.
check_config() {
  tailscale serve status --json | python3 -c '
import json, sys
mode = sys.argv[1]
expected = {"443": "http://127.0.0.1:3001", "8443": "http://127.0.0.1:3000"}
raw = sys.stdin.read().strip()
cfg = json.loads(raw) if raw else {}
web = cfg.get("Web") or {}
public = {k.rsplit(":", 1)[-1] for k, v in (cfg.get("AllowFunnel") or {}).items() if v}
bad = []
for hostport, conf in web.items():
    port = hostport.rsplit(":", 1)[-1]
    for path, handler in (conf.get("Handlers") or {}).items():
        target = handler.get("Proxy", "")
        if "3000" in target and port in public:
            bad.append(f"il web app ({hostport}{path}) è pubblicato su internet")
        if port in expected and (path != "/" or target != expected[port]):
            bad.append(f"{hostport}{path} -> {handler}")
for port in cfg.get("TCP") or {}:
    if port in expected and not any(k.endswith(":" + port) for k in web):
        bad.append(f"porta {port} usata da un altro servizio TCP")
if "8443" in public:
    bad.append("la porta 8443 è aperta su internet")
if mode == "post":
    for port, target in expected.items():
        if not any(k.endswith(":" + port) and (c.get("Handlers") or {}).get("/", {}).get("Proxy") == target for k, c in web.items()):
            bad.append(f"manca {port} -> {target}")
    if public != {"443"}:
        bad.append(f"porte aperte su internet: {sorted(public)} (atteso solo 443)")
if bad:
    print("Errore nella configurazione di Tailscale:", *bad, sep="\n  ", file=sys.stderr)
    sys.exit(1)
' "$1"
}

case "$action" in
  status)
    tailscale serve status
    tailscale funnel status
    ;;
  up)
    if [[ "$APPLY" == 1 ]]; then check_config pre; fi
    run tailscale serve --bg --https=8443 http://127.0.0.1:3000
    run tailscale funnel --bg --https=443 http://127.0.0.1:3001
    if [[ "$APPLY" == 1 ]]; then
      check_config post
      info "Configurazione verificata: web app solo sulla tailnet, MCP su internet."
    fi
    ;;
  off)
    run tailscale funnel --https=443 off
    run tailscale serve --https=8443 off
    ;;
esac
