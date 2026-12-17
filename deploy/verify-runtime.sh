#!/usr/bin/env bash
# Runs on home-server inside a release dir (/opt/cartoline/releases/<sha>), after
# `npm ci --omit=dev`, before the release goes live. Read-only, no sudo.
set -euo pipefail

usage() {
  cat <<'EOF'
Uso: deploy/verify-runtime.sh [--help]

Da eseguire su home-server, dentro una release, dopo npm ci --omit=dev:
  - node -v deve essere 24.x;
  - better-sqlite3 si carica e apre un database :memory:;
  - in node_modules gli unici moduli nativi (*.node) sono di better-sqlite3;
  - un hash scrypt con i parametri di produzione (WARN se > 2 s).
Esce con un codice diverso da 0 se un controllo fallisce.
EOF
}

case "${1:-}" in
  -h | --help) usage; exit 0 ;;
  "") ;;
  *) usage >&2; exit 2 ;;
esac

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Errore: va eseguito su home-server (Linux), dentro una release." >&2
  exit 1
fi
if [[ "$(id -u)" -eq 0 ]]; then
  echo "Errore: non eseguirlo come root." >&2
  exit 1
fi

RELEASE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$RELEASE"
[[ -f package.json && -d node_modules && -f dist/node/src/server/main.js ]] || {
  echo "Errore: $RELEASE non è una release installata (package.json, node_modules, dist/node)." >&2
  exit 1
}

v=$(node -v)
major=${v#v}; major=${major%%.*}
if [[ "$major" != 24 ]]; then echo "FAIL  node $v (serve la 24)" >&2; exit 1; fi
echo "OK    node $v"

avx=$(grep -c -w avx /proc/cpuinfo || true)
echo "OK    flag avx nella CPU: $avx (i controlli sotto girano comunque su questa CPU)"

sqlite=$(node -e 'const D = require("better-sqlite3"); const db = new D(":memory:"); console.log(db.prepare("select sqlite_version() as v").get().v); db.close();')
echo "OK    better-sqlite3 carica, SQLite $sqlite"

# The DB uses WAL (shared memory and locks) on the HDD, which may be exFAT: try it there,
# with a second connection reading what the first wrote. Runs as antonio (group hdd-data).
DATA=/media/hdd-data/cartoline
if [[ -w "$DATA" ]]; then
  # Random name in a group-writable dir; removed with its -wal/-shm on any exit.
  probe=$(mktemp -p "$DATA" .verify-wal-XXXXXX.db)
  trap 'rm -f -- "$probe" "$probe-wal" "$probe-shm"' EXIT
  if node -e '
const D = require("better-sqlite3");
const db = new D(process.argv[1]);
if (db.pragma("journal_mode = WAL", { simple: true }) !== "wal") throw new Error("WAL non attivo");
db.exec("create table t (x); insert into t values (1);");
const r = new D(process.argv[1], { readonly: true });
if (r.prepare("select x from t").get().x !== 1) throw new Error("lettura fallita");
r.close(); db.close();' "$probe"; then
    echo "OK    SQLite WAL funziona su $DATA ($(findmnt -no FSTYPE -T "$DATA" | tail -1))"
  else
    echo "FAIL  SQLite WAL non funziona su $DATA" >&2
    exit 1
  fi
else
  echo "WARN  $DATA non scrivibile da $(id -un): prova WAL saltata (gruppo hdd-data?)"
fi

natives=$(find node_modules -name '*.node' -type f)
others=$(printf '%s\n' "$natives" | grep -v '^node_modules/better-sqlite3/' | grep -v '^$' || true)
if [[ -n "$others" ]]; then
  echo "FAIL  moduli nativi fuori da better-sqlite3:" >&2
  printf '      %s\n' "$others" >&2
  exit 1
fi
echo "OK    moduli nativi: $(printf '%s\n' "$natives" | grep -c . || true), tutti in better-sqlite3"

# Same parameters as src/server/oauth/password.ts: N=2^17, r=8, p=1, keylen 64, maxmem 256 MiB.
ms=$(node -e '
const { scryptSync, randomBytes } = require("node:crypto");
const t = process.hrtime.bigint();
scryptSync("prova", randomBytes(16), 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
console.log(Number((process.hrtime.bigint() - t) / 1000000n));')
if [[ "$ms" -gt 2000 ]]; then echo "WARN  scrypt: $ms ms (> 2 s, il login sarà lento)"; else echo "OK    scrypt: $ms ms"; fi
echo "Runtime verificato: $RELEASE"
