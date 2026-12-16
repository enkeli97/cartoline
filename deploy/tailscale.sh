#!/usr/bin/env bash
# Publishes Viaggi with Tailscale on home-server:
#   :8443 (tailnet only, serve)  -> 127.0.0.1:3000 web app
#   :443  (public, funnel)       -> 127.0.0.1:3001 MCP + OAuth
# The web app is never published with funnel. Other serve/funnel ports are left alone.
# Dry run by default; --apply runs the tailscale commands through sudo.
set -euo pipefail

usage() {
  cat <<'EOF'
Uso: deploy/tailscale.sh [--apply] [up|off|status]

  up      (predefinito) pubblica 8443 -> 127.0.0.1:3000 solo nella tailnet
          e 443 -> 127.0.0.1:3001 su internet (Funnel). Si ferma se 443 o 8443
          puntano già a qualcos'altro o se 3000/3001 sono di un altro processo.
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

# Aborts unless ports 443 and 8443 are free or already ours in the serve config,
# and 127.0.0.1:3000/3001 are free or held while viaggi is active.
check_ports() {
  local json
  json=$(sudo tailscale serve status --json)
  # shellcheck disable=SC2016 # JavaScript, not shell: no expansion wanted.
  printf '%s' "$json" | node -e '
    let raw = ""; process.stdin.on("data", (c) => (raw += c)).on("end", () => {
      const cfg = raw.trim() ? JSON.parse(raw) : {};
      const want = { "443": "http://127.0.0.1:3001", "8443": "http://127.0.0.1:3000" };
      const bad = [];
      for (const [port, t] of Object.entries(cfg.TCP ?? {}))
        if (port in want && (t.TCPForward || !t.HTTPS)) bad.push(`${port}: inoltro TCP ${t.TCPForward ?? ""}`);
      for (const [hostPort, web] of Object.entries(cfg.Web ?? {})) {
        const port = hostPort.split(":").pop();
        if (!(port in want)) continue;
        for (const [path, h] of Object.entries(web.Handlers ?? {}))
          if (path !== "/" || h.Proxy !== want[port]) bad.push(`${port}${path} -> ${h.Proxy ?? h.Path ?? h.Text ?? "?"}`);
      }
      if (bad.length) { console.error("Porte 443/8443 già usate da altro:\n  " + bad.join("\n  ")); process.exit(1); }
    });'
  local listeners lines
  listeners=$(ss -ltnH)
  for port in 3000 3001; do
    lines=$(printf '%s\n' "$listeners" | awk -v p=":$port" '$4 ~ p"$"')
    if [[ -n "$lines" && "$(systemctl is-active viaggi || true)" != active ]]; then
      echo "Errore: la porta $port è occupata ma viaggi non è attivo:" >&2
      printf '%s\n' "$lines" >&2
      exit 1
    fi
  done
  echo "ok: 443 e 8443 liberi o già nostri, 3000/3001 liberi o di viaggi"
}

case "$ACTION" in
  status)
    tailscale serve status
    tailscale funnel status
    ;;
  up)
    if [[ "$APPLY" -eq 1 ]]; then check_ports; else echo "[dry-run] controllo porte: serve status --json (443/8443 liberi o nostri) e ss -ltnH (porte locali dell'app)"; fi
    run sudo tailscale serve --bg --https=8443 http://127.0.0.1:3000
    run sudo tailscale funnel --bg --https=443 http://127.0.0.1:3001
    ;;
  off)
    run sudo tailscale funnel --https=443 off
    run sudo tailscale serve --https=8443 off
    ;;
esac
[[ "$APPLY" -eq 1 || "$ACTION" == status ]] || echo "Nessuna modifica (dry run). Ripeti con --apply."
