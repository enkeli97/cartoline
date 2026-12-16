#!/usr/bin/env bash
# Runs on home-server inside a release directory after `npm ci --omit=dev`.
# Read-only: checks Node, that better-sqlite3 loads on this CPU, that it is the
# only native module, and how long one production scrypt hash takes.
set -euo pipefail

if [[ "${1:-}" == "--help" ]]; then
  cat <<'HELP'
Uso: bash deploy/verify-runtime.sh   (dalla cartella di una release)

Verifica che Node sia la 24, che better-sqlite3 si carichi su questa CPU senza
AVX, che sia l'unico modulo nativo e quanto dura un hash scrypt. Non cambia nulla.
HELP
  exit 0
fi

[[ -f package.json && -d node_modules ]] || { echo "Errore: esegui lo script dalla cartella della release, dopo npm ci." >&2; exit 1; }

major=$(node -p 'process.versions.node.split(".")[0]')
[[ "$major" == 24 ]] || { echo "Errore: serve Node 24, trovato $(node -v)." >&2; exit 1; }
echo "OK    Node $(node -v)"

sqlite_version=$(node -e 'const D = require("better-sqlite3"); const db = new D(":memory:"); console.log(db.prepare("select sqlite_version() as v").get().v); db.close();')
echo "OK    better-sqlite3 caricato, SQLite $sqlite_version"

# WAL needs shared memory and locks on the data disk (exFAT): try it there.
data_dir=/media/hdd-data/viaggi
if [[ -w "$data_dir" ]]; then
  probe="$data_dir/.verify-wal-$$.db"
  node -e '
const D = require("better-sqlite3");
const db = new D(process.argv[1]);
if (db.pragma("journal_mode = WAL", { simple: true }) !== "wal") throw new Error("WAL non attivo");
db.exec("create table t (x); insert into t values (1);");
const r = new D(process.argv[1], { readonly: true });
if (r.prepare("select x from t").get().x !== 1) throw new Error("lettura fallita");
r.close(); db.close();
' "$probe"
  rm -f "$probe" "$probe-wal" "$probe-shm"
  echo "OK    SQLite in modalità WAL funziona su $data_dir"
else
  echo "WARN  $data_dir non scrivibile da $(id -un): prova WAL saltata"
fi

others=$(find node_modules -name '*.node' -type f | grep -v '^node_modules/better-sqlite3/' || true)
if [[ -n "$others" ]]; then
  echo "Errore: moduli nativi non ammessi:" >&2
  echo "$others" >&2
  exit 1
fi
echo "OK    better-sqlite3 è l'unico modulo nativo"

ms=$(node -e '
const { scryptSync, randomBytes } = require("node:crypto");
const t = process.hrtime.bigint();
scryptSync("prova", randomBytes(16), 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
console.log(Number((process.hrtime.bigint() - t) / 1000000n));
')
if [[ "$ms" -gt 2000 ]]; then echo "WARN  un hash scrypt richiede ${ms} ms (oltre 2 s)"; else echo "OK    un hash scrypt richiede ${ms} ms"; fi
