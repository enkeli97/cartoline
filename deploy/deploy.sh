#!/usr/bin/env bash
# Mac-side deploy of Cartoline to home-server. Builds and tests here, ships a release
# directory with rsync, installs production dependencies and verifies the runtime on
# the server, backs up the DB, switches /opt/cartoline/current and restarts cartoline.
# No git pull, no build, no drizzle-kit on the server: migrations run at startup.
# Dry run by default; --apply executes. Antonio types his sudo password in the ssh -t step.
set -euo pipefail

REMOTE=antonio@home-server
BASE=/opt/cartoline
BACKUPS=/media/hdd-data/cartoline/backups
KEEP=3
SOCKET=/run/cartoline/web.sock

usage() {
  cat <<'EOF'
Uso: deploy/deploy.sh [--apply] [--force] [--url https://home-server.<tailnet>.ts.net]
     deploy/deploy.sh --rollback [--apply] [--url ...]

Dal Mac, con l'albero git pulito:
  1. npm test, npm run typecheck, rm -rf dist, npm run build:all;
  2. prepara la release (dist/, drizzle/, legacy/, package.json, package-lock.json,
     deploy/verify-runtime.sh, deploy/cartoline-admin.sh) e la copia con rsync in
     /opt/cartoline/releases/<sha>;
  3. sul server: npm ci --omit=dev --ignore-scripts e deploy/verify-runtime.sh;
  4. ssh -t (chiede la password di sudo): backup del database (tiene gli ultimi
     10 pre-deploy), current -> nuova release, controllo di /health sul socket
     della web app dopo sudo systemctl restart cartoline;
  5. prova https://<host>:8443/health dal Mac, poi sull'indirizzo pubblico che / e
     /api/trips diano 404 e /.well-known/oauth-authorization-server dia 200;
     tiene le ultime 3 release.
Si rifiuta di sovrascrivere la release attiva (stesso commit) senza --force.
--rollback riporta current alla release precedente, riavvia cartoline e mostra il
backup del database fatto prima del deploy che viene annullato. Si rifiuta di tornare a
una release che ascolta ancora sulla porta TCP 3000 invece che sul socket.
--url (oppure CARTOLINE_PUBLIC_URL) serve con --apply per il controllo finale.
Senza --apply mostra soltanto i comandi ([dry-run]).
EOF
}

APPLY=0
FORCE=0
ROLLBACK=0
URL=${CARTOLINE_PUBLIC_URL:-}
while [[ $# -gt 0 ]]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --rollback) ROLLBACK=1 ;;
    --force) FORCE=1 ;;
    --url) URL=${2:-}; shift ;;
    --url=*) URL=${1#*=} ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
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
  if [[ "$APPLY" -eq 1 ]]; then echo "Errore: $1" >&2; exit 1; fi
  echo "Attenzione: $1 (solo dry run)"
}

if [[ "$(hostname -s)" == "home-server" ]]; then
  echo "Errore: deploy.sh va eseguito sul Mac, non su home-server." >&2
  exit 1
fi
if [[ "$(id -u)" -eq 0 ]]; then
  echo "Errore: non eseguirlo come root." >&2
  exit 1
fi
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ -z "$URL" ]]; then
  guard "manca --url (CARTOLINE_PUBLIC_URL)"
  URL='https://home-server.<tailnet>.ts.net'
elif [[ ! "$URL" =~ ^https://[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$ ]]; then
  echo "Errore: --url deve essere https://<host>.<tailnet>.ts.net, senza percorso né / finale." >&2
  exit 2
fi
HEALTH="$URL:8443/health"

# The service is checked on the server, through the web app's socket. antonio cannot open it, so
# this runs as cartoline at the end of the ssh -t step that restarts the service: in the same
# terminal sudo reuses the password typed just before. Up to 15 tries, about 30 s.
SERVER_HEALTH="sudo -u cartoline -- sh -c 'for i in \$(seq 15); do curl -fsS --max-time 5 --unix-socket $SOCKET http://localhost/health >/dev/null 2>&1 && exit 0; sleep 2; done; exit 1' || { echo 'Errore: la web app non risponde su $SOCKET. Log: journalctl -u cartoline -n 50. Per tornare indietro: deploy/deploy.sh --rollback --apply' >&2; exit 1; }; echo 'Health OK sul server ($SOCKET)'"

# Then the tailnet URL from the Mac. Only a warning: tailscale serve does not exist before go-live.
tailnet_health() {
  if [[ "$APPLY" -eq 0 ]]; then
    printf '[dry-run] curl -fsS %s\n' "$HEALTH"
    return
  fi
  local _
  for _ in 1 2 3; do
    if curl -fsS --max-time 5 "$HEALTH" >/dev/null 2>&1; then
      echo "Health OK dalla tailnet: $HEALTH"
      return
    fi
    sleep 2
  done
  echo "Attenzione: $HEALTH non risponde: tailscale serve non attivo o non aggiornato? (deploy/tailscale.sh status, poi up)"
}

# The public URL (funnel :443 -> 3001) must expose only the MCP/OAuth surface.
public_surface() {
  if [[ "$APPLY" -eq 0 ]]; then
    printf '[dry-run] curl %s/ e %s/api/trips -> 404, %s/.well-known/oauth-authorization-server -> 200\n' "$URL" "$URL" "$URL"
    return
  fi
  local path want code bad=0
  for check in "/ 404" "/api/trips 404" "/.well-known/oauth-authorization-server 200"; do
    path=${check% *}
    want=${check#* }
    code=$(curl -s -o /dev/null --max-time 10 -w '%{http_code}' "$URL$path" || true)
    if [[ "$code" == 000 ]]; then
      echo "Attenzione: $URL$path non raggiungibile (Funnel non ancora attivo? deploy/tailscale.sh up)"
    elif [[ "$code" != "$want" ]]; then
      echo "Errore: $URL$path ha risposto $code, atteso $want" >&2
      bad=1
    else
      echo "ok: $URL$path -> $code"
    fi
  done
  if [[ "$bad" -eq 1 ]]; then
    echo "La superficie pubblica non è quella attesa: valuta deploy/tailscale.sh off --apply e deploy/deploy.sh --rollback --apply" >&2
    exit 1
  fi
}

if [[ "$ROLLBACK" -eq 1 ]]; then
  echo "Rollback: current torna alla release in $BASE/previous (le migrazioni sono additive, il DB resta com'è)."
  run ssh -t "$REMOTE" "set -e; prev=\$(readlink $BASE/previous || true); cur=\$(readlink $BASE/current); test -d \"\$prev\" || { echo \"Errore: nessuna release precedente a cui tornare ($BASE/previous: \${prev:-assente}): rollback annullato.\" >&2; exit 1; }; conf=\"\$prev/dist/node/src/server/config.js\"; test -f \"\$conf\" || { echo \"Errore: release precedente incompleta, manca \$conf: rollback annullato.\" >&2; exit 1; }; grep -q CARTOLINE_WEB_SOCKET \"\$conf\" || { echo 'Errore: la release precedente ascolta ancora sulla porta TCP 3000, aperta a ogni programma del server: rollback annullato.' >&2; exit 1; }; ln -sfn \"\$prev\" $BASE/current; ln -sfn \"\$cur\" $BASE/previous; echo \"current -> \$prev\"; sudo systemctl restart cartoline; $SERVER_HEALTH; echo \"Backup fatto prima del deploy di \$(basename \"\$cur\"):\"; find $BACKUPS -maxdepth 1 -name \"pre-deploy-*-\$(basename \"\$cur\").db\" 2>/dev/null || true"
  tailnet_health
  exit 0
fi

if [[ -n "$(git status --porcelain)" ]]; then guard "l'albero git non è pulito (git status)"; fi
SHA=$(git rev-parse --short=12 HEAD)
[[ "$SHA" =~ ^[0-9a-f]{12}$ ]] || { echo "Errore: sha non valido: $SHA" >&2; exit 1; }
REL=$BASE/releases/$SHA
echo "Release $SHA -> $REMOTE:$REL"
if [[ "$APPLY" -eq 1 && "$FORCE" -eq 0 ]]; then
  # shellcheck disable=SC2029 # $BASE is meant to expand here, on the Mac.
  live=$(ssh "$REMOTE" "readlink $BASE/current || true")
  if [[ "$live" == "$REL" ]]; then
    echo "Errore: $SHA è già la release attiva; per rifarla usa --force." >&2
    exit 1
  fi
fi

run npm test
run npm run typecheck
run rm -rf dist
run npm run build:all

# The release keeps package.json at its root with drizzle/ and dist/{web,node} beside it:
# paths.ts finds the project root through package.json, and migrations run at startup.
if [[ "$APPLY" -eq 1 ]]; then
  STAGE=$(mktemp -d)
  trap 'rm -rf "$STAGE"' EXIT
  [[ -f dist/node/src/server/main.js && -f dist/web/index.html ]] || { echo "Errore: build incompleta in dist/." >&2; exit 1; }
else
  STAGE='<cartella temporanea>'
fi
run mkdir -p "$STAGE/release/dist" "$STAGE/release/deploy"
run cp -R dist/web dist/node "$STAGE/release/dist/"
run cp -R drizzle legacy package.json package-lock.json "$STAGE/release/"
run cp deploy/verify-runtime.sh deploy/cartoline-admin.sh "$STAGE/release/deploy/"

run rsync -a --delete --exclude=/node_modules/ "$STAGE/release/" "$REMOTE:$REL/"
# Install scripts are off for every package: better-sqlite3 ships its Linux binary in the npm package.
# No `npm rebuild`: it runs node-gyp, which needs make even when there is nothing to compile.
# go-w on the server: the release must not be writable by anyone but antonio (cartoline only
# reads it). Done there because the Mac's openrsync ignores rsync's --chmod.
run ssh "$REMOTE" "set -e; cd $REL; npm ci --omit=dev --ignore-scripts --no-audit --no-fund; chmod -R go-w,go+rX .; bash deploy/verify-runtime.sh; cmp -s deploy/cartoline-admin.sh /usr/local/sbin/cartoline-admin || echo 'Attenzione: /usr/local/sbin/cartoline-admin è diverso da quello della release: rilancia deploy/setup-server.sh --apply'"

# Backup (old code, old schema) before current moves, then switch and restart.
# cartoline-admin is the root-owned copy installed by setup-server.sh, never the release's own.
run ssh -t "$REMOTE" "set -e; sudo /usr/local/sbin/cartoline-admin db-backup --pre-deploy $SHA; prev=\$(readlink $BASE/current || true); ln -sfn $REL $BASE/current; if [ -n \"\$prev\" ] && [ \"\$prev\" != $REL ]; then ln -sfn \"\$prev\" $BASE/previous; fi; touch $REL; sudo systemctl restart cartoline; $SERVER_HEALTH"

tailnet_health
public_surface

# Keep the newest $KEEP releases, and always current and previous.
run ssh "$REMOTE" "set -e; cd $BASE/releases; cur=\$(basename \"\$(readlink $BASE/current)\"); prev=\$(basename \"\$(readlink $BASE/previous || true)\"); ls -1t | grep -E '^[0-9a-f]{12}\$' | tail -n +$((KEEP + 1)) | while read -r d; do if [ \"\$d\" != \"\$cur\" ] && [ \"\$d\" != \"\$prev\" ]; then echo \"rimuovo \$d\"; rm -rf -- \"$BASE/releases/\$d\"; fi; done"

if [[ "$APPLY" -eq 1 ]]; then echo "Deploy di $SHA completato."; else echo "Nessuna modifica (dry run). Ripeti con --apply."; fi
