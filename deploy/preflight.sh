#!/usr/bin/env bash
# Read-only checks of home-server before and after a deploy. Never uses sudo,
# never changes anything, never prints the contents of /etc/viaggi/env.
# Run it on the server as antonio: bash preflight.sh
set -euo pipefail

if [[ "${1:-}" == "--help" ]]; then
  cat <<'HELP'
Uso: bash preflight.sh

Controlli in sola lettura del server prima e dopo un deploy: sistema, CPU senza
AVX, memoria, disco, Node, strumenti di compilazione, Tailscale, porte, utente e
cartelle di Viaggi, stato degli altri servizi. Non usa sudo e non cambia nulla.
HELP
  exit 0
fi

FAILS=0
ok() { printf 'OK    %s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*"; }
fail() {
  printf 'FAIL  %s\n' "$*"
  FAILS=$((FAILS + 1))
}
have() { command -v "$1" >/dev/null 2>&1; }
info() { printf '%s\n' "$*"; }

# System
if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  ok "Sistema: ${PRETTY_NAME:-sconosciuto}, $(uname -m)"
fi

# CPU: the N3050 has SSE4.2 but no AVX; nothing we ship may need AVX.
if grep -qw avx /proc/cpuinfo; then
  warn "La CPU ha AVX: non è il server previsto?"
else
  ok "CPU senza AVX (atteso per il Celeron N3050)"
fi
if grep -qw sse4_2 /proc/cpuinfo; then ok "CPU con SSE4.2"; else fail "CPU senza SSE4.2: Node 24 non parte"; fi

# Memory and disk
avail_mb=$(free -m | awk '/^Mem:/ {print $7}')
if [[ "$avail_mb" -ge 700 ]]; then ok "Memoria disponibile: ${avail_mb} MB"; else warn "Memoria disponibile bassa: ${avail_mb} MB"; fi
root_free_gb=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
if [[ "$root_free_gb" -ge 5 ]]; then ok "Spazio libero su /: ${root_free_gb} GB"; else fail "Spazio libero su / sotto 5 GB: ${root_free_gb} GB"; fi

# Node and build tools (build tools only matter if the better-sqlite3 prebuilt binary is unusable)
if have node; then
  major=$(node -p 'process.versions.node.split(".")[0]')
  if [[ "$major" -ge 24 ]]; then ok "Node $(node -v), npm $(npm -v)"; else fail "Node $(node -v): serve la 24 (deploy/install-node.sh)"; fi
else
  warn "Node non installato (deploy/install-node.sh)"
fi
for tool in make g++ python3 rsync; do
  if have "$tool"; then ok "$tool presente"; else warn "$tool assente"; fi
done

# Tailscale
if have tailscale; then
  ok "Tailscale $(tailscale version | head -1)"
  dns=$(tailscale status --json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' 2>/dev/null || true)
  if [[ -n "$dns" ]]; then ok "Nome MagicDNS: $dns"; else warn "Nome MagicDNS non trovato"; fi
  for kind in serve funnel; do
    out=$(tailscale "$kind" status 2>&1 || true)
    printf '      %s: %s\n' "$kind" "${out//$'\n'/$'\n'      }"
  done
else
  fail "Tailscale non installato"
fi

# Data disk: the database lives on the exFAT HDD (automounted).
ls /media/hdd-data/ >/dev/null 2>&1 || true # triggers the automount
if [[ "$(findmnt -no FSTYPE /media/hdd-data 2>/dev/null | tail -1)" == exfat ]]; then
  ok "/media/hdd-data montato: $(findmnt -no OPTIONS /media/hdd-data | grep -o 'gid=[0-9]*,fmask=[0-9]*,dmask=[0-9]*')"
else
  fail "/media/hdd-data non montato"
fi
if getent group hdd-data >/dev/null; then
  ok "Gruppo hdd-data: $(getent group hdd-data | cut -d: -f4)"
  if [[ " $(id -nG viaggi 2>/dev/null || true) " == *" hdd-data "* ]]; then
    ok "viaggi è nel gruppo hdd-data"
  else
    warn "viaggi non è nel gruppo hdd-data (deploy/setup-server.sh)"
  fi
else
  fail "Gruppo hdd-data assente"
fi

# Ports: free, or held by node (ours).
for port in 3000 3001 443 8443; do
  line=$(ss -ltnH "sport = :$port" 2>/dev/null || true)
  if [[ -z "$line" ]]; then ok "Porta $port libera"; else warn "Porta $port in uso: $line"; fi
done

# Viaggi user, directories and files (modes only)
if id viaggi >/dev/null 2>&1; then ok "Utente viaggi: $(id viaggi)"; else warn "Utente viaggi assente (deploy/setup-server.sh)"; fi
for path in /opt/viaggi /opt/viaggi/releases /opt/viaggi/current /etc/viaggi /etc/viaggi/env /media/hdd-data/viaggi /media/hdd-data/viaggi/backups /usr/local/sbin/viaggi-admin /etc/systemd/system/viaggi.service; do
  if [[ -e "$path" || -L "$path" ]]; then
    ok "$(stat -c '%A %U:%G' "$path") $path"
  elif [[ -d "$(dirname "$path")" && ! -x "$(dirname "$path")" ]]; then
    info "      $path: non verificabile senza sudo ($(dirname "$path") è chiusa, come previsto)"
  else
    warn "Manca $path"
  fi
done
if [[ -L /opt/viaggi/current ]]; then ok "Release attiva: $(readlink /opt/viaggi/current)"; fi

# Baseline of the other services: read only, to compare after go-live.
for unit in viaggi plexmediaserver pihole-FTL lighttpd smbd vsftpd qbittorrent-nox; do
  printf '      %-18s %s\n' "$unit" "$(systemctl is-active "$unit" 2>/dev/null || true)"
done
systemctl list-units --type=service --no-legend 'qbittorrent*' 2>/dev/null | awk '{printf "      %-18s %s\n", $1, $3}' || true

if [[ "$FAILS" -gt 0 ]]; then
  printf '\n%d controlli falliti.\n' "$FAILS"
  exit 1
fi
printf '\nNessun controllo fallito.\n'
