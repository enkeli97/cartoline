#!/usr/bin/env bash
# One-time (idempotent) setup of home-server for Viaggi: service user, directories,
# env file, systemd unit. Dry run by default; --apply shows the plan, asks, then
# re-runs itself through sudo. Writes only under /opt/viaggi, /etc/viaggi,
# /etc/systemd/system/viaggi.service, /usr/local/sbin/viaggi-admin and
# /media/hdd-data/viaggi, and adds viaggi to group hdd-data. Does not start the service.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OWNER=antonio
DATA_DIR=/media/hdd-data/viaggi
DATA_GROUP=hdd-data
ADMIN_BIN=/usr/local/sbin/viaggi-admin
ENV_FILE=/etc/viaggi/env
UNIT_FILE=/etc/systemd/system/viaggi.service
URL_PLACEHOLDER='https://home-server.<tailnet>.ts.net'

usage() {
  cat <<'EOF'
Uso: deploy/setup-server.sh [--apply] --public-url https://home-server.<tailnet>.ts.net

Prepara home-server (si può rieseguire senza danni):
  - utente di sistema viaggi (senza shell né home);
  - utente viaggi nel gruppo hdd-data (accesso all'HDD);
  - /media/hdd-data/viaggi e backups/: su ext4/xfs/btrfs di viaggi con permessi 700;
    su exFAT i permessi li decidono le opzioni di montaggio (gruppo hdd-data);
  - /opt/viaggi e /opt/viaggi/releases (antonio, 755);
  - /etc/viaggi/env da deploy/env.example (root:viaggi, 640), solo se manca;
  - /usr/local/sbin/viaggi-admin (root, 755): la copia che root esegue;
  - /etc/systemd/system/viaggi.service, daemon-reload, enable (non lo avvia).
Senza --apply mostra soltanto i comandi ([dry-run]).
Con --apply mostra il piano, chiede conferma e si riavvia con sudo.
Copia prima la cartella deploy/ sul server, per esempio:
  rsync -a deploy/ antonio@home-server:viaggi-deploy/
EOF
}

APPLY=0
FROM_SUDO=0
PUBLIC_URL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --from-sudo) FROM_SUDO=1 ;;
    --public-url) PUBLIC_URL=${2:-}; shift ;;
    --public-url=*) PUBLIC_URL=${1#*=} ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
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
  echo "Errore: eseguilo come $OWNER, non come root: con --apply usa sudo da solo." >&2
  exit 1
fi
id "$OWNER" >/dev/null 2>&1 || guard "l'utente $OWNER non esiste"
if [[ -z "$PUBLIC_URL" ]]; then
  guard "manca --public-url"
  PUBLIC_URL=$URL_PLACEHOLDER
elif [[ ! "$PUBLIC_URL" =~ ^https://[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$ ]]; then
  echo "Errore: --public-url deve essere https://<host>.<tailnet>.ts.net, senza percorso né / finale." >&2
  exit 2
fi
ls /media/hdd-data/ >/dev/null 2>&1 || true # triggers the automount
mountpoint -q /media/hdd-data 2>/dev/null || guard "/media/hdd-data non è montato"
# With x-systemd.automount findmnt lists the autofs entry too: take the real file system.
fstype=$(findmnt -no FSTYPE /media/hdd-data 2>/dev/null | grep -vx autofs | tail -1 || true)
case "$fstype" in
  ext4 | xfs | btrfs) POSIX=1 ;;
  exfat)
    # Accepted by Antonio (#66): exFAT has no per-file owners or modes.
    POSIX=0
    echo "Attenzione: /media/hdd-data è exfat, senza permessi per file. Il database sarà"
    echo "  leggibile da tutti gli utenti locali, scrivibile dal gruppo $DATA_GROUP e raggiungibile"
    echo "  dalle condivisioni Samba che includono il disco (rischio accettato, #66)."
    ;;
  *) POSIX=1; guard "/media/hdd-data è '${fstype:-?}': servono ext4, xfs, btrfs o exfat" ;;
esac
getent group "$DATA_GROUP" >/dev/null 2>&1 || guard "manca il gruppo $DATA_GROUP (opzioni di montaggio di /media/hdd-data)"
for f in viaggi.service env.example viaggi-admin.sh; do
  [[ -f "$SCRIPT_DIR/$f" ]] || { echo "Errore: manca $SCRIPT_DIR/$f" >&2; exit 1; }
done

plan() {
  if id viaggi >/dev/null 2>&1; then
    echo "ok: utente viaggi già presente"
  else
    run useradd --system --user-group --no-create-home --shell /usr/sbin/nologin viaggi
  fi
  run usermod -aG "$DATA_GROUP" viaggi
  if [[ "$POSIX" -eq 1 ]]; then
    run install -d -o viaggi -g viaggi -m 700 "$DATA_DIR" "$DATA_DIR/backups"
  else
    # exFAT: chown/chmod are not possible; owner and modes come from the mount options.
    run mkdir -p "$DATA_DIR" "$DATA_DIR/backups"
  fi
  run install -d -o "$OWNER" -g "$OWNER" -m 755 /opt/viaggi /opt/viaggi/releases
  run install -d -o root -g viaggi -m 750 /etc/viaggi
  if [[ "$(id -u)" -eq 0 && -e "$ENV_FILE" ]]; then
    echo "ok: $ENV_FILE già presente, non modificato"
    grep -qxF "VIAGGI_PUBLIC_URL=$PUBLIC_URL" "$ENV_FILE" || echo "Attenzione: in $ENV_FILE VIAGGI_PUBLIC_URL è diverso da $PUBLIC_URL"
  else
    echo "(se manca) $ENV_FILE da env.example con VIAGGI_PUBLIC_URL=$PUBLIC_URL"
    if [[ "$APPLY" -eq 1 && "$(id -u)" -eq 0 ]]; then
      tmp=$(mktemp)
      trap 'rm -f "$tmp"' EXIT
      awk -v url="$PUBLIC_URL" '/^VIAGGI_PUBLIC_URL=/ { print "VIAGGI_PUBLIC_URL=" url; next } { print }' "$SCRIPT_DIR/env.example" >"$tmp"
      run install -o root -g viaggi -m 640 "$tmp" "$ENV_FILE"
    else
      run install -o root -g viaggi -m 640 "<env.example con l'URL>" "$ENV_FILE"
    fi
  fi
  # Root runs viaggi-admin (also from deploy.sh): a root-owned copy, never the one in a
  # release directory, which antonio can write. Re-run this script after changing it.
  run install -o root -g root -m 755 "$SCRIPT_DIR/viaggi-admin.sh" "$ADMIN_BIN"
  run install -o root -g root -m 644 "$SCRIPT_DIR/viaggi.service" "$UNIT_FILE"
  run systemctl daemon-reload
  run systemctl enable viaggi
}

if [[ "$APPLY" -eq 1 && "$(id -u)" -ne 0 ]]; then
  APPLY=0
  echo "Piano:"
  plan
  confirm "Procedo con sudo?" || { echo "Annullato."; exit 1; }
  exec sudo bash "$0" --apply --from-sudo --public-url "$PUBLIC_URL"
fi

plan
if [[ "$APPLY" -eq 1 ]]; then
  echo "Fatto. Il servizio è abilitato ma non avviato: parte al primo deploy (deploy/deploy.sh)."
else
  echo "Nessuna modifica (dry run). Ripeti con --apply."
fi
