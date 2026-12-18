#!/usr/bin/env bash
# One-time (idempotent) setup of home-server for Cartoline: service user, directories,
# env file, systemd units. Dry run by default; --apply shows the plan, asks, then
# re-runs itself through sudo. Writes only under /opt/cartoline, /etc/cartoline,
# /etc/systemd/system/cartoline.service, cartoline-backup.{service,timer} beside it,
# /usr/local/sbin/cartoline-admin and
# /media/hdd-data/cartoline, and adds cartoline to group hdd-data. Does not start the service;
# it does start the nightly backup timer, which skips its runs until the first deploy.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OWNER=antonio
DATA_DIR=/media/hdd-data/cartoline
DATA_GROUP=hdd-data
ADMIN_BIN=/usr/local/sbin/cartoline-admin
ENV_FILE=/etc/cartoline/env
UNIT_FILE=/etc/systemd/system/cartoline.service
SOCKET_LINE=CARTOLINE_WEB_SOCKET=/run/cartoline/web.sock
BACKUP_UNITS=(cartoline-backup.service cartoline-backup.timer)
URL_PLACEHOLDER='https://home-server.<tailnet>.ts.net'

usage() {
  cat <<'EOF'
Uso: deploy/setup-server.sh [--apply] --public-url https://home-server.<tailnet>.ts.net

Prepara home-server (si può rieseguire senza danni):
  - utente di sistema cartoline (senza shell né home);
  - utente cartoline nel gruppo hdd-data (accesso all'HDD);
  - /media/hdd-data/cartoline e backups/: su ext4/xfs/btrfs di cartoline con permessi 700;
    su exFAT i permessi li decidono le opzioni di montaggio (gruppo hdd-data);
  - /opt/cartoline e /opt/cartoline/releases (antonio, 755);
  - /etc/cartoline/env da deploy/env.example (root:cartoline, 640), solo se manca;
  - /usr/local/sbin/cartoline-admin (root, 755): la copia che root esegue;
  - /etc/systemd/system/cartoline.service, daemon-reload, enable (non lo avvia);
  - cartoline-backup.service e cartoline-backup.timer nella stessa cartella: backup
    notturno del database; il timer viene abilitato e avviato.
Senza --apply mostra soltanto i comandi ([dry-run]).
Con --apply mostra il piano, chiede conferma e si riavvia con sudo.
Copia prima la cartella deploy/ sul server, per esempio:
  rsync -a deploy/ antonio@home-server:cartoline-deploy/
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
for f in cartoline.service env.example cartoline-admin.sh "${BACKUP_UNITS[@]}"; do
  [[ -f "$SCRIPT_DIR/$f" ]] || { echo "Errore: manca $SCRIPT_DIR/$f" >&2; exit 1; }
done

plan() {
  if id cartoline >/dev/null 2>&1; then
    echo "ok: utente cartoline già presente"
  else
    run useradd --system --user-group --no-create-home --shell /usr/sbin/nologin cartoline
  fi
  run usermod -aG "$DATA_GROUP" cartoline
  if [[ "$POSIX" -eq 1 ]]; then
    run install -d -o cartoline -g cartoline -m 700 "$DATA_DIR" "$DATA_DIR/backups"
  else
    # exFAT: chown/chmod are not possible; owner and modes come from the mount options.
    run mkdir -p "$DATA_DIR" "$DATA_DIR/backups"
  fi
  run install -d -o "$OWNER" -g "$OWNER" -m 755 /opt/cartoline /opt/cartoline/releases
  run install -d -o root -g cartoline -m 750 /etc/cartoline
  if [[ "$(id -u)" -eq 0 && -e "$ENV_FILE" ]]; then
    echo "ok: $ENV_FILE già presente, non modificato"
    # An env file from before the socket (#59) would stop the new release from starting.
    if ! grep -qxF "$SOCKET_LINE" "$ENV_FILE" || grep -q '^PORT=' "$ENV_FILE"; then
      echo "Attenzione: in $ENV_FILE serve la riga $SOCKET_LINE e non deve esserci PORT=: correggilo a mano, altrimenti Cartoline non parte"
    fi
    grep -qxF "CARTOLINE_PUBLIC_URL=$PUBLIC_URL" "$ENV_FILE" || echo "Attenzione: in $ENV_FILE CARTOLINE_PUBLIC_URL è diverso da $PUBLIC_URL"
  else
    echo "(se manca) $ENV_FILE da env.example con CARTOLINE_PUBLIC_URL=$PUBLIC_URL"
    if [[ "$APPLY" -eq 1 && "$(id -u)" -eq 0 ]]; then
      tmp=$(mktemp)
      trap 'rm -f "$tmp"' EXIT
      awk -v url="$PUBLIC_URL" '/^CARTOLINE_PUBLIC_URL=/ { print "CARTOLINE_PUBLIC_URL=" url; next } { print }' "$SCRIPT_DIR/env.example" >"$tmp"
      run install -o root -g cartoline -m 640 "$tmp" "$ENV_FILE"
    else
      run install -o root -g cartoline -m 640 "<env.example con l'URL>" "$ENV_FILE"
    fi
  fi
  # Root runs cartoline-admin (also from deploy.sh): a root-owned copy, never the one in a
  # release directory, which antonio can write. Re-run this script after changing it.
  run install -o root -g root -m 755 "$SCRIPT_DIR/cartoline-admin.sh" "$ADMIN_BIN"
  run install -o root -g root -m 644 "$SCRIPT_DIR/cartoline.service" "$UNIT_FILE"
  local u
  for u in "${BACKUP_UNITS[@]}"; do
    run install -o root -g root -m 644 "$SCRIPT_DIR/$u" "/etc/systemd/system/$u"
  done
  run systemctl daemon-reload
  run systemctl enable cartoline
  run systemctl enable --now cartoline-backup.timer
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
  echo "Backup notturno attivo: systemctl list-timers cartoline-backup.timer"
else
  echo "Nessuna modifica (dry run). Ripeti con --apply."
fi
