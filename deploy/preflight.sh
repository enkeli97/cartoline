#!/usr/bin/env bash
# Read-only checks on home-server before (and after) installing Cartoline.
# No sudo, no writes, never prints the content of /etc/cartoline/env.
# Safe for the homeserver-ops agent, but only after Antonio approves.
set -euo pipefail

usage() {
  cat <<'EOF'
Uso: deploy/preflight.sh [--help]

Controlli di sola lettura su home-server (nessun sudo, nessuna modifica).
Stampa OK / WARN / FAIL per: sistema, CPU (niente AVX), RAM e disco,
/media/hdd-data, Node e npm, strumenti di build, Tailscale (tag, serve e funnel),
porte 3001/443/8443, socket della web app, utente cartoline, permessi di /opt/cartoline,
/etc/cartoline/env e del database, stato di base degli altri servizi.
Esce con 1 se c'è almeno un FAIL.
EOF
}

case "${1:-}" in
  -h | --help) usage; exit 0 ;;
  "") ;;
  *) usage >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != "Linux" || "$(hostname -s)" != "home-server" ]]; then
  echo "FAIL  questo script va eseguito su home-server (qui: $(hostname -s))." >&2
  exit 1
fi
if [[ "$(id -u)" -eq 0 ]]; then
  echo "FAIL  non eseguire come root: i controlli sono di sola lettura." >&2
  exit 1
fi

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)
FAILS=0
ok() { printf 'OK    %s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*"; }
fail() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
section() { printf '\n== %s\n' "$*"; }

# Octal mode and owner of a path, e.g. "700 cartoline:cartoline".
mode_of() { stat -c '%a %U:%G' "$1" 2>/dev/null || echo "?"; }

# Services we only look at, to compare before and after go-live. Never changed by any script.
BASELINE_SERVICES=(cartoline plexmediaserver pihole-FTL lighttpd smbd vsftpd 'qbittorrent-nox*')
# Ports of the Java app, listed read-only for the same before/after comparison.
BASELINE_PORTS=(9665 9666 33473)
# FTP server config, read (never changed) to see whether it exposes the data dir.
VSFTPD_CONF=/etc/vsftpd.conf
DATA=/media/hdd-data/cartoline
WEB_SOCKET=/run/cartoline/web.sock

# Without the tag, a local process that opens https://<host>:8443 gets the login of the node's
# owner from tailscaled (#59). Anything that cannot be checked is a FAIL.
check_tag() {
  local out
  if ! command -v node >/dev/null; then
    fail "tag di home-server non verificabile: serve node (deploy/install-node.sh), poi ripeti"
  elif [[ ! -f "$SCRIPT_DIR/tailscale-check.mjs" ]]; then
    fail "tag di home-server non verificabile: manca $SCRIPT_DIR/tailscale-check.mjs, copialo da deploy/ accanto a preflight.sh e ripeti"
  elif out=$(tailscale status --self --json 2>/dev/null | node "$SCRIPT_DIR/tailscale-check.mjs" tag 2>&1); then
    ok "home-server ha il tag tag:cartoline"
  else
    fail "tag di home-server (vedi deploy/tailscale-acl.example.hujson): $out"
  fi
}

# True if share path $1 is the data dir or one of its parents.
covers_data() {
  local p=${1%/}
  [[ -z "$p" || "$DATA" == "$p" || "$DATA" == "$p"/* ]]
}

section "Sistema"
if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  ok "${PRETTY_NAME:-sconosciuto} ($(uname -r), $(uname -m))"
else
  warn "/etc/os-release non leggibile"
fi

section "CPU"
avx=$(grep -c -w avx /proc/cpuinfo || true)
if [[ "$avx" -eq 0 ]]; then ok "nessun flag avx (atteso sul Celeron N3050)"; else warn "flag avx presente su $avx core (inatteso)"; fi
if grep -q -w sse4_2 /proc/cpuinfo; then ok "sse4_2 presente"; else fail "sse4_2 assente"; fi
grep -m1 'model name' /proc/cpuinfo | sed 's/^/      /' || true

section "RAM e disco"
free -m | sed 's/^/      /'
df -h / /media/hdd-data 2>/dev/null | sed 's/^/      /' || true
ls /media/hdd-data/ >/dev/null 2>&1 || true # triggers the automount
if mountpoint -q /media/hdd-data; then ok "/media/hdd-data montato"; else fail "/media/hdd-data non è un mount point"; fi
# With x-systemd.automount findmnt lists the autofs entry too: take the real file system.
fstype=$(findmnt -no FSTYPE /media/hdd-data 2>/dev/null | grep -vx autofs | tail -1 || true)
case "$fstype" in
  ext4 | xfs | btrfs) ok "/media/hdd-data è $fstype (permessi POSIX)" ;;
  exfat)
    warn "/media/hdd-data è exfat: niente permessi per file, il DB è leggibile da tutti gli utenti locali (rischio accettato, #66)"
    # Options of the exFAT entry (the autofs entry is listed too, with its own options).
    opts=$(findmnt -no FSTYPE,OPTIONS /media/hdd-data 2>/dev/null | awk '$1 != "autofs" { o = $2 } END { print o }' || true)
    gid=$(getent group hdd-data | cut -d: -f3 || true)
    if [[ -n "$gid" && ",$opts," == *",gid=$gid,"* && ",$opts," == *",fmask=0002,"* && ",$opts," == *",dmask=0002,"* ]]; then
      ok "opzioni di montaggio attese (gid=$gid hdd-data, fmask=0002, dmask=0002)"
    else
      fail "opzioni di montaggio inattese: $opts (attese gid=<hdd-data>, fmask=0002, dmask=0002)"
    fi
    ;;
  *) fail "/media/hdd-data è '${fstype:-?}': servono ext4, xfs, btrfs o exfat" ;;
esac
if getent group hdd-data >/dev/null; then
  ok "gruppo hdd-data: $(getent group hdd-data | cut -d: -f4)"
  if [[ " $(id -nG cartoline 2>/dev/null || true) " == *" hdd-data "* ]]; then ok "cartoline è nel gruppo hdd-data"; else warn "cartoline non è nel gruppo hdd-data (deploy/setup-server.sh)"; fi
else
  fail "gruppo hdd-data assente (serve per l'HDD)"
fi

section "Condivisioni di rete (sola lettura)"
if command -v testparm >/dev/null; then
  # testparm -s prints "[share name]" headers and "\tkey = value" lines; names may contain spaces.
  # Output: "<share>\t<key>\t<value>" for path, force user and admin users.
  shares=$(testparm -s 2>/dev/null | awk -F' = ' '
    /^\[.*\]$/ { name = substr($0, 2, length($0) - 2); next }
    NF >= 2 {
      key = $1; sub(/^[[:space:]]+/, "", key); sub(/[[:space:]]+$/, "", key)
      val = substr($0, index($0, " = ") + 3)
      if (key == "path" || key == "force user" || key == "admin users") print name "\t" key "\t" val
    }' || true)
  found=0
  while IFS=$'\t' read -r name key value; do
    [[ -n "${value:-}" ]] || continue
    case "$key" in
      path) if covers_data "$value"; then warn "condivisione Samba [$name] ($value) include $DATA"; found=1; fi ;;
      *) warn "condivisione Samba [$name]: $key = $value (accesso con altri privilegi, verifica)" ;;
    esac
  done <<<"$shares"
  [[ "$found" -eq 1 ]] || ok "nessuna condivisione Samba include $DATA"
else
  ok "testparm assente: nessun controllo Samba"
fi
if [[ -r "$VSFTPD_CONF" ]]; then
  found=0
  while IFS='=' read -r key path; do
    if covers_data "$path"; then warn "FTP $key=$path include $DATA"; found=1; fi
  done < <(grep -E '^[[:space:]]*(local_root|anon_root)=' "$VSFTPD_CONF" | tr -d '[:blank:]' || true)
  [[ "$found" -eq 1 ]] || ok "FTP: local_root/anon_root non includono $DATA (gli utenti locali vedono comunque ciò che possono leggere)"
else
  ok "$VSFTPD_CONF non leggibile o assente"
fi

section "Node"
if command -v node >/dev/null; then
  v=$(node -v)
  major=${v#v}; major=${major%%.*}
  if [[ "$major" -ge 24 ]]; then ok "node $v ($(command -v node))"; else warn "node $v: serve la 24 (deploy/install-node.sh)"; fi
  if [[ "$(command -v node)" != "/usr/bin/node" ]]; then warn "node non è /usr/bin/node: cartoline.service usa /usr/bin/node"; fi
  if command -v npm >/dev/null; then ok "npm $(npm -v)"; else warn "npm assente"; fi
else
  warn "node assente: installalo con deploy/install-node.sh"
fi
for tool in make g++ python3; do
  if command -v "$tool" >/dev/null; then ok "$tool presente"; else warn "$tool assente (serve solo se better-sqlite3 deve compilare da sorgente)"; fi
done

section "Tailscale"
if command -v tailscale >/dev/null; then
  ok "tailscale $(tailscale version | head -n1)"
  status_json=$(tailscale status --self --json 2>/dev/null || true)
  dns=$(sed -n 's/.*"DNSName": *"\([^"]*\)".*/\1/p' <<<"$status_json" | head -n1)
  if [[ -n "$dns" ]]; then ok "nome DNS: ${dns%.} (CARTOLINE_PUBLIC_URL = https://${dns%.})"; else warn "nome DNS non letto da tailscale status --self"; fi
  check_tag
  for kind in serve funnel; do
    if out=$(tailscale "$kind" status 2>&1); then
      if [[ -z "$out" || "$out" == *"No serve config"* ]]; then
        ok "tailscale $kind status: vuoto"
      else
        # Our entries are :443 -> 127.0.0.1:3001 and :8443 -> unix:/run/cartoline/web.sock; anything else is left alone.
        warn "tailscale $kind status non vuoto, verifica che 443/8443 siano liberi o già nostri:"
        printf '%s\n' "$out" | sed 's/^/      /'
      fi
    else
      warn "tailscale $kind status non leggibile senza sudo: $out"
    fi
  done
else
  fail "tailscale assente"
fi

section "Porte e socket"
# How collisions are detected: ss lists kernel listeners. 3001 must be free or held
# while cartoline is active (then it is ours). Tailscale serve/funnel do not show up in ss;
# a kernel listener on *:443 or *:8443 would be shadowed on the tailnet IP once serve starts.
cartoline_active=$(systemctl is-active cartoline 2>/dev/null || true)
listeners=$(ss -ltnH 2>/dev/null || true)
for port in 3001 443 8443; do
  lines=$(printf '%s\n' "$listeners" | awk -v p=":$port" '$4 ~ p"$"' || true)
  if [[ -z "$lines" ]]; then
    ok "porta $port libera"
  elif [[ "$port" == 3001 ]] && [[ "$cartoline_active" == "active" ]]; then
    ok "porta $port in ascolto, cartoline attivo (nostra)"
  elif [[ "$port" == 3001 ]]; then
    fail "porta $port occupata da un altro processo:"; printf '%s\n' "$lines" | sed 's/^/      /'
  else
    warn "porta $port in ascolto nel kernel: tailscale serve la coprirebbe sull'IP tailnet:"; printf '%s\n' "$lines" | sed 's/^/      /'
  fi
done
# The web app listens only on its socket (#59); a listener on 3000 is not ours, or is an old release.
lines=$(printf '%s\n' "$listeners" | awk '$4 ~ /:3000$/' || true)
if [[ -z "$lines" ]]; then ok "nessun listener TCP sulla 3000"; else warn "porta 3000 in ascolto: la web app non la usa (vecchia release o altro programma):"; printf '%s\n' "$lines" | sed 's/^/      /'; fi
if [[ "$cartoline_active" == "active" ]]; then
  unix_listeners=$(ss -lxH 2>/dev/null || true)
  if [[ "$unix_listeners" == *" $WEB_SOCKET "* ]]; then ok "web app in ascolto su $WEB_SOCKET"; else fail "cartoline attivo ma nessun listener su $WEB_SOCKET"; fi
  m=$(mode_of "${WEB_SOCKET%/*}")
  if [[ "$m" == "700 cartoline:cartoline" ]]; then ok "${WEB_SOCKET%/*} $m (solo cartoline e root)"; else fail "${WEB_SOCKET%/*} $m (atteso 700 cartoline:cartoline)"; fi
else
  ok "cartoline non attivo: $WEB_SOCKET non controllato"
fi

tsuid=$(ps -o uid= -C tailscaled 2>/dev/null | head -n1 | tr -d ' ' || true)
if [[ "$tsuid" == 0 ]]; then ok "tailscaled gira come root (uid 0): può aprire il socket della web app, compatibile con deploy/loopback-guard.sh"; else warn "tailscaled uid '${tsuid:-?}': il socket della web app e deploy/loopback-guard.sh presuppongono root"; fi
for port in "${BASELINE_PORTS[@]}"; do
  if [[ -n "$(awk -v p=":$port" '$4 ~ p"$"' <<<"$listeners")" ]]; then ok "porta $port in ascolto (app Java, solo confronto)"; else warn "porta $port non in ascolto (app Java, solo confronto)"; fi
done

section "Utente e cartelle"
if id cartoline >/dev/null 2>&1; then ok "utente cartoline: $(id cartoline)"; else warn "utente cartoline assente (deploy/setup-server.sh)"; fi
for p in /opt/cartoline /opt/cartoline/releases /media/hdd-data/cartoline /etc/cartoline /etc/cartoline/env /etc/systemd/system/cartoline.service; do
  if [[ -e "$p" ]]; then ok "$p $(mode_of "$p")"; else warn "$p assente"; fi
done
if [[ -L /opt/cartoline/current ]]; then ok "/opt/cartoline/current -> $(readlink /opt/cartoline/current)"; else warn "/opt/cartoline/current assente (nessun deploy ancora)"; fi
db=/media/hdd-data/cartoline/cartoline.db
if [[ "$fstype" == exfat ]]; then
  # exFAT (#66): owner and modes come from the mount options (uid 0, gid hdd-data).
  if [[ -e "$db" ]]; then
    m=$(mode_of "$db")
    case "$m" in
      *" root:hdd-data") warn "$db $m (exFAT: leggibile da tutti gli utenti locali, rischio accettato #66)" ;;
      *) fail "$db $m (atteso root:hdd-data dalle opzioni di montaggio)" ;;
    esac
  else
    warn "$db assente (nessun avvio ancora)"
  fi
elif [[ -r /media/hdd-data/cartoline ]]; then
  # POSIX file system: the data dir is 700 cartoline.
  if [[ -e "$db" ]]; then
    m=$(mode_of "$db")
    if [[ "$m" == "600 cartoline:cartoline" ]]; then ok "$db $m"; else fail "$db $m (atteso 600 cartoline:cartoline)"; fi
  else
    warn "$db assente"
  fi
else
  ok "/media/hdd-data/cartoline non leggibile da $(id -un) (atteso: 700 cartoline)"
fi

section "Servizi (solo stato, per confronto dopo il go-live)"
for svc in "${BASELINE_SERVICES[@]}"; do
  printf '      %-20s %s\n' "$svc" "$(systemctl is-active "$svc" 2>/dev/null || true)"
done

echo
if [[ "$FAILS" -gt 0 ]]; then
  echo "Esito: $FAILS FAIL"
  exit 1
fi
echo "Esito: nessun FAIL"
