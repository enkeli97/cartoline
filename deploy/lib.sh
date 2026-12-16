# shellcheck shell=bash disable=SC2034  # constants are used by the scripts that source this file
# Shared helpers for the deploy scripts. Sourced, never executed.
# Every script defaults to a dry run: `run` prints the command instead of
# executing it unless APPLY=1 (set by --apply).

APPLY=0

# Paths on home-server (used by the scripts that source this file).
readonly APP_ROOT=/opt/viaggi
readonly RELEASES_DIR=/opt/viaggi/releases
readonly CURRENT_LINK=/opt/viaggi/current
readonly DATA_MOUNT=/media/hdd-data
readonly DATA_GROUP=hdd-data
readonly DATA_DIR=/media/hdd-data/viaggi
readonly BACKUP_DIR=/media/hdd-data/viaggi/backups
readonly ENV_DIR=/etc/viaggi
readonly ENV_FILE=/etc/viaggi/env
readonly UNIT_FILE=/etc/systemd/system/viaggi.service
readonly SERVICE_USER=viaggi
readonly ADMIN_BIN=/usr/local/sbin/viaggi-admin

run() {
  if [[ "$APPLY" == 1 ]]; then
    "$@"
  else
    local arg out='[dry-run]' squote="'\\''"
    for arg in "$@"; do
      if [[ "$arg" =~ ^[A-Za-z0-9_./:=@+,-]+$ ]]; then
        out+=" $arg"
      else
        out+=" '${arg//\'/$squote}'"
      fi
    done
    printf '%s\n' "$out"
  fi
}

info() { printf '%s\n' "$*"; }
die() {
  printf 'Errore: %s\n' "$*" >&2
  exit 1
}

# With --apply and not root: prints the plan (the same script as a dry run),
# asks for confirmation, then re-executes the script as root through sudo.
become_root() {
  [[ "$EUID" -ne 0 ]] || return 0
  local arg dry=()
  for arg in "$@"; do
    [[ "$arg" == --apply ]] || dry+=("$arg")
  done
  info "Comandi che verranno eseguiti come root:"
  bash "$0" "${dry[@]+"${dry[@]}"}"
  confirm "Procedere con sudo?" || die "annullato."
  exec sudo -- bash "$0" "$@"
}

confirm() {
  local answer
  read -r -p "$1 [s/N] " answer
  [[ "$answer" == "s" || "$answer" == "S" ]]
}
