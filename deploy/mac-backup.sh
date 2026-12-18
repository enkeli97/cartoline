#!/usr/bin/env bash
# Weekly copy of the Cartoline database on Antonio's Mac (#28). The Mac pulls the newest
# nightly backup from home-server over Tailscale; the server has no access to the Mac.
# `install` puts a frozen copy of this script and of the restore check in
# ~/Library/Application Support/Cartoline, and a launchd user agent runs that copy every
# day: the repo can be moved or be on any branch. Dry run by default; --apply executes.
# Must work with the bash 3.2 of macOS.
set -euo pipefail

REMOTE=antonio@home-server
REMOTE_DIR=/media/hdd-data/cartoline/backups
LABEL=com.cartoline.copia-settimanale
KEEP=12
COPY_DAYS=7   # copy when the newest local copy is this old
ALERT_DAYS=14 # an unreachable server becomes a problem after this
STALE_DAYS=3  # the server makes one backup a night: older than this, it has stopped
MAX_MB=200     # the database is a few MB: anything bigger is not ours
DAY=86400

BASE="${HOME:?}/Library/Application Support/Cartoline"
DEST="$BASE/backups"
APP="$BASE/copia-settimanale"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/cartoline-copia-settimanale.log"

usage() {
  cat <<'EOT'
Uso: deploy/mac-backup.sh [copy | install | remove] [--apply]
     deploy/mac-backup.sh status

Dal Mac, la copia settimanale del database fuori dal server:
  copy     se la copia più recente ha almeno 7 giorni, prende da home-server l'ultimo
           backup notturno, prova che si può ripristinare e lo salva; tiene le ultime 12.
           Server non raggiungibile: è un problema solo quando l'ultima copia ha più
           di 14 giorni (notifica). È il comando predefinito;
  install  compila e installa una copia di questo script e del controllo, poi attiva
           l'agente launchd che esegue copy ogni giorno. Da rifare dopo un cambio di
           schema del database o di versione di Node;
  remove   disattiva e toglie l'agente; le copie del database restano;
  status   mostra agente, copie e ultime righe del registro (non cambia nulla).
Copie: ~/Library/Application Support/Cartoline/backups (cartella 700, file 600).
Senza --apply copy, install e remove mostrano soltanto i comandi ([dry-run]).
CARTOLINE_NODE=<percorso> sceglie il Node 24 da usare con install.
EOT
}

CMD=""
APPLY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    copy | install | remove | status)
      [[ -z "$CMD" ]] || { usage >&2; exit 2; }
      CMD=$1
      ;;
    --apply) APPLY=1 ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done
CMD=${CMD:-copy}

run() {
  if [[ "$APPLY" -eq 1 ]]; then
    printf '+ %s\n' "$*"
    "$@"
  else
    printf '[dry-run] %s\n' "$*"
  fi
}

guard() {
  if [[ "$APPLY" -eq 1 ]]; then echo "Errore: $1" >&2; exit 1; fi
  echo "Attenzione: $1 (solo dry run)"
}

notify() {
  # The text is an argument, never part of the AppleScript source.
  osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Cartoline"' -e 'end run' "$1" >/dev/null 2>&1 || true
}

# A problem Antonio must see: log, notification, exit 1. Never deletes a copy.
ALERTED=0
alert() {
  ALERTED=1
  echo "Errore: $1" >&2 || true # the log may be on a full disk
  notify "$1"
  exit 1
}

# Seconds since 1970 of a nightly name; fails on any other name or a field out of range
# (20260231 passes as 3 March: harmless). Plain arithmetic: BSD and GNU date differ.
stamp_epoch() {
  [[ "$1" =~ ^nightly-[0-9]{8}T[0-9]{6}Z\.db$ ]] || return 1
  local s=${1#nightly-} y m d H M S
  y=$((10#${s:0:4})) m=$((10#${s:4:2})) d=$((10#${s:6:2}))
  H=$((10#${s:9:2})) M=$((10#${s:11:2})) S=$((10#${s:13:2}))
  ((m >= 1 && m <= 12 && d >= 1 && d <= 31 && H <= 23 && M <= 59 && S <= 59)) || return 1
  if ((m <= 2)); then y=$((y - 1)) m=$((m + 9)); else m=$((m - 3)); fi
  echo $(((365 * y + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719468) * DAY + H * 3600 + M * 60 + S))
}

# Reads NUL-separated paths and prints the valid nightly names, newest first. The server's
# directory is writable by others: odd names and dates in the future (which would always
# win) are skipped. One day of tolerance for clocks.
valid_names() {
  local f t limit=$(($(date +%s) + DAY))
  while IFS= read -r -d '' f; do
    f=${f##*/}
    t=$(stamp_epoch "$f") || continue
    if ((t <= limit)); then printf '%s\n' "$f"; fi
  done | LC_ALL=C sort -r
}

local_names() {
  [[ -d "$DEST" ]] || return 0
  find "$DEST" -maxdepth 1 -type f -name 'nightly-*.db' -print0 | valid_names
}

days_old() { echo $((($(date +%s) - $(stamp_epoch "$1")) / DAY)); }

# ssh as deploy.sh does, but never interactive and never endless: the alarm survives exec.
# Host keys are checked as usual. $1: seconds, $2: remote command.
remote() {
  perl -e 'alarm shift; exec @ARGV or exit 127' "$1" \
    ssh -n -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 "$REMOTE" "$2"
}
# 255: ssh could not connect or log in. 142: killed by the alarm.
no_connection() { [[ "$1" -eq 255 || "$1" -eq 142 ]]; }

# Runs $2 on the server for at most $1 seconds and saves its output in $3; the exit code goes to
# RC. ssh also exits 255 for problems that never solve themselves: those alert at once.
RC=0
fetch() {
  local err
  RC=0
  # stderr is kept in memory, since the disk may be full; the pipe makes a full disk cat's error.
  err=$({ { remote "$1" "$2" | cat; } >"$3"; } 2>&1) || RC=$?
  if [[ -n "$err" ]]; then printf '%s\n' "$err" >&2 || true; fi
  case "$RC $err" in
    *"No space left on device"*) alert "non c'è più spazio sul Mac per la copia settimanale del database." ;;
    "255 "*"Permission denied"*) alert "home-server rifiuta la chiave ssh del Mac: prova ssh $REMOTE dal Terminale." ;;
    "255 "*"Host key verification failed"*) alert "la chiave di home-server è sconosciuta o cambiata: prova ssh $REMOTE dal Terminale prima di accettarla." ;;
  esac
}

NEWEST=""
unreachable() {
  local age
  if [[ -n "$NEWEST" ]]; then
    age=$(days_old "$NEWEST")
  else
    # No copy yet: count from the installation.
    age=$((($(date +%s) - $(cat "$APP/installed-at")) / DAY))
  fi
  if ((age > ALERT_DAYS)); then
    alert "home-server non raggiungibile e nessuna copia nuova del database da $age giorni. Controlla Tailscale e ssh $REMOTE."
  fi
  echo "home-server non raggiungibile: riprovo al prossimo avvio (ultima copia: ${NEWEST:-nessuna}, limite $ALERT_DAYS giorni)."
  FINISHED=1
  exit 0
}

WORK=""
cleanup() { if [[ -n "$WORK" ]]; then rm -rf -- "${WORK:?}"; fi; }

# Every other way out of copy: a command that failed under set -e, with no message of its own.
# bash 3.2 gives an EXIT trap status 0 for an unset variable, hence FINISHED.
FINISHED=0
on_copy_exit() {
  local status=$?
  set +e
  cleanup
  if [[ "$status" -eq 0 && "$FINISHED" -eq 0 ]]; then status=1; fi
  if [[ "$status" -ne 0 && "$ALERTED" -eq 0 ]]; then
    alert "la copia settimanale del database si è interrotta per un errore: guarda il registro $LOG."
  fi
  exit "$status"
}

cmd_copy() {
  if [[ "$APPLY" -eq 0 ]]; then
    echo "Se la copia più recente in $DEST ha almeno $COPY_DAYS giorni:"
    run ssh "$REMOTE" "find $REMOTE_DIR -maxdepth 1 -type f -name 'nightly-*.db'"
    run ssh "$REMOTE" "find $REMOTE_DIR/nightly-<più recente>.db -type f -size -${MAX_MB}M -exec cat"
    run "<node>" "$APP/dist/node/scripts/db-check-backup.js" --file "<copia temporanea>"
    echo "[dry-run] salva la copia verificata in $DEST e tiene le ultime $KEEP"
    return
  fi

  trap on_copy_exit EXIT
  echo "== $(date '+%Y-%m-%d %H:%M:%S') copia settimanale"
  [[ -f "$APP/node-path" && -f "$APP/installed-at" ]] || alert "copia settimanale non installata: esegui deploy/mac-backup.sh install --apply."
  umask 077
  mkdir -p "$DEST"
  chmod 700 "$BASE" "$DEST"
  # Left by a run that was killed.
  find "${DEST:?}" -maxdepth 1 -type d -name '.in-arrivo.*' -mmin +1440 -exec rm -rf -- {} +

  local names node list try name age old
  names=$(local_names)
  NEWEST=${names%%$'\n'*}
  if [[ -n "$NEWEST" ]]; then
    age=$(days_old "$NEWEST")
    if ((age < COPY_DAYS)); then
      echo "Nulla da fare: $NEWEST ha $age giorni."
      return
    fi
  fi

  # Told apart from a bad backup: a Node upgrade can break the native module.
  node=$(cat "$APP/node-path")
  (cd "$APP" && "$node" -e 'new (require("better-sqlite3"))(":memory:").close()') ||
    alert "il controllo dei backup non parte (Node cambiato?): esegui di nuovo deploy/mac-backup.sh install --apply."

  WORK=$(mktemp -d "$DEST/.in-arrivo.XXXXXX")
  list="$WORK/list"
  # A key whose passphrase is in the keychain is loaded into the agent; otherwise no effect.
  ssh-add --apple-load-keychain >/dev/null 2>&1 || true
  # Right after a wake-up the network may not be there yet.
  for try in 1 2 3; do
    fetch 60 "find $REMOTE_DIR -maxdepth 1 -type f -name 'nightly-*.db' -print0" "$list"
    no_connection "$RC" || break
    if [[ "$try" -lt 3 ]]; then sleep 60; fi
  done
  if no_connection "$RC"; then unreachable; fi
  [[ "$RC" -eq 0 ]] || alert "home-server risponde, ma $REMOTE_DIR non si legge (disco non montato?)."

  names=$(valid_names <"$list")
  name=${names%%$'\n'*}
  [[ -n "$name" ]] || alert "su home-server non c'è nessun backup notturno valido: controlla cartoline-backup.timer."

  if [[ -n "$NEWEST" && ! "$name" > "$NEWEST" ]]; then
    echo "Sul server non c'è un backup più recente di $NEWEST."
  else
    # $name has passed valid_names: nothing in it needs quoting. A file that is too big sends
    # nothing, rather than being left out of the list, where an older one would hide it.
    fetch 900 "find $REMOTE_DIR/$name -maxdepth 0 -type f -size -$((MAX_MB * 1024 * 1024))c -exec cat {} \\;" "$WORK/$name"
    if no_connection "$RC"; then unreachable; fi
    [[ "$RC" -eq 0 ]] || alert "copia di $name non riuscita (codice $RC). Le copie precedenti restano."
    [[ -s "$WORK/$name" ]] || alert "$name su home-server è vuoto o supera $MAX_MB MB: non è stato copiato."
    "$node" "$APP/dist/node/scripts/db-check-backup.js" --file "$WORK/$name" ||
      alert "$name non supera la prova di ripristino ed è stato scartato. Le copie precedenti restano."
    chmod 600 "$WORK/$name"
    sync # the content is on disk before it gets a name that counts as a good copy
    mv "$WORK/$name" "$DEST/$name"
    echo "Copia verificata: $DEST/$name"
    sync # and the new name before any old copy goes
    # Only here, after a good copy.
    local_names | tail -n "+$((KEEP + 1))" | while IFS= read -r old; do
      echo "Rimuovo la vecchia copia $old"
      rm -f -- "${DEST:?}/${old:?}"
    done
  fi

  age=$(days_old "$name")
  if ((age >= STALE_DAYS)); then
    alert "il backup notturno di home-server sembra fermo: il più recente ha $age giorni. Controlla cartoline-backup.timer."
  fi
}

# CARTOLINE_NODE, if set, wins. Then Homebrew's versioned path: it survives upgrades, and
# launchd has no shell PATH.
find_node() {
  local n
  for n in "${CARTOLINE_NODE:-}" /opt/homebrew/opt/node@24/bin/node /usr/local/opt/node@24/bin/node "$(command -v node || true)"; do
    if [[ -x "$n" && "$("$n" -v)" == v24.* ]]; then
      echo "$n"
      return
    fi
  done
  return 1
}

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

plist() {
  cat <<EOT
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$(xml "$APP/deploy/mac-backup.sh")</string>
    <string>copy</string>
    <string>--apply</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>30</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml "$LOG")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOG")</string>
</dict>
</plist>
EOT
}

loaded() { launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; }

unload() {
  if loaded; then run launchctl bootout "gui/$(id -u)/$LABEL"; fi
}

cmd_install() {
  local root node domain stage try
  root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  domain="gui/$(id -u)"
  [[ -f "$root/tsconfig.build.json" ]] || { echo "Errore: install va eseguito dal repository, non dalla copia installata." >&2; exit 1; }
  if [[ -n "$(git -C "$root" status --porcelain)" ]]; then guard "l'albero git non è pulito (git status)"; fi
  [[ -f "$root/node_modules/typescript/bin/tsc" ]] || guard "manca node_modules: esegui npm ci"
  node=$(find_node) || { guard "serve Node 24"; node="<node 24>"; }
  stage="$APP.new"

  if [[ "$APPLY" -eq 0 ]]; then
    run tsc -p tsconfig.build.json --outDir "$stage/dist/node"
    run cp -R drizzle package.json package-lock.json "$stage/"
    run cp deploy/mac-backup.sh "$stage/deploy/"
    run npm ci --omit=dev --ignore-scripts
    run npm rebuild better-sqlite3
    run mv "$stage" "$APP"
    echo "[dry-run] scrive $PLIST (ogni giorno alle 12:30 e all'accesso, con $node)"
    run launchctl bootstrap "$domain" "$PLIST"
    return
  fi

  umask 077
  mkdir -p "$DEST" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
  chmod 700 "$BASE" "$DEST"
  WORK=$stage
  trap cleanup EXIT
  rm -rf -- "${stage:?}"
  mkdir -p "$stage/deploy"
  run "$node" "$root/node_modules/typescript/bin/tsc" -p "$root/tsconfig.build.json" --outDir "$stage/dist/node"
  run cp -R "$root/drizzle" "$root/package.json" "$root/package-lock.json" "$stage/"
  run cp "$root/deploy/mac-backup.sh" "$stage/deploy/"
  # As on the server: no install scripts, only better-sqlite3 is rebuilt. Own npm cache, so the
  # state of the user's does not matter.
  (
    cd "$stage"
    export PATH="${node%/*}:$PATH" npm_config_cache="$stage/.npm-cache"
    run npm ci --omit=dev --ignore-scripts --no-audit --no-fund
    run npm rebuild better-sqlite3
    "$node" -e 'new (require("better-sqlite3"))(":memory:").close()'
    rm -rf -- .npm-cache
  )
  printf '%s\n' "$node" >"$stage/node-path"
  # A reinstall keeps the first date, so it cannot hide that copies never worked.
  if [[ -f "$APP/installed-at" ]]; then cp "$APP/installed-at" "$stage/"; else date +%s >"$stage/installed-at"; fi
  git -C "$root" rev-parse --short=12 HEAD >"$stage/version"

  unload
  rm -rf -- "${APP:?}"
  run mv "$stage" "$APP"
  WORK=""
  plist >"$PLIST"
  plutil -lint "$PLIST"
  touch "$LOG"
  # bootout ends in the background: the first bootstrap after it may be refused.
  for try in 1 2 3 4 5; do
    if run launchctl bootstrap "$domain" "$PLIST"; then break; fi
    [[ "$try" -lt 5 ]] || { echo "Errore: launchd rifiuta l'agente ($PLIST)." >&2; exit 1; }
    sleep 2
  done
  notify "Copia settimanale del database attiva."
  echo "Fatto: la prima copia parte subito, poi un controllo al giorno."
  echo "Tra qualche minuto controlla che la prima copia sia riuscita: deploy/mac-backup.sh status"
  echo "Se non hai visto una notifica, consentila in Impostazioni di Sistema > Notifiche (Script Editor)."
}

cmd_remove() {
  if [[ "$APPLY" -eq 0 ]]; then
    run launchctl bootout "gui/$(id -u)/$LABEL"
  else
    unload
  fi
  run rm -f -- "${PLIST:?}"
  run rm -rf -- "${APP:?}"
  echo "Le copie del database restano in $DEST"
}

cmd_status() {
  local names newest
  if [[ -f "$PLIST" ]] && loaded; then echo "Agente: attivo"; else echo "Agente: non attivo"; fi
  if [[ -f "$APP/version" ]]; then echo "Versione installata: $(cat "$APP/version"), Node: $(cat "$APP/node-path")"; fi
  names=$(local_names)
  newest=${names%%$'\n'*}
  if [[ -n "$newest" ]]; then
    echo "Copie: $(printf '%s\n' "$names" | wc -l | tr -d ' ') in $DEST"
    echo "Più recente: $newest ($(days_old "$newest") giorni)"
  else
    echo "Copie: nessuna in $DEST"
  fi
  if [[ -f "$LOG" ]]; then echo "Registro ($LOG):"; tail -n 10 "$LOG"; fi
}

[[ "$(id -u)" -ne 0 ]] || { echo "Errore: non eseguirlo come root." >&2; exit 1; }
[[ "$(uname -s)" == Darwin ]] || guard "va eseguito sul Mac"
"cmd_$CMD"
FINISHED=1
if [[ "$APPLY" -eq 0 && "$CMD" != status ]]; then echo "Nessuna modifica (dry run). Ripeti con --apply."; fi
