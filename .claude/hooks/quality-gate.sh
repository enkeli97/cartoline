#!/usr/bin/env bash
# Quality gate run when a subagent stops: typecheck, svelte-check and tests in
# the working tree the subagent used. Exit 2 blocks the stop and returns the
# error to the subagent, which must fix it before finishing.
set -uo pipefail

input=$(cat)
# A second stop after a blocked one is let through, so a gate that cannot pass
# never loops forever; the subagent reports the failure instead.
[ "$(printf '%s' "$input" | jq -r '.stop_hook_active // false')" = "true" ] && exit 0

dir=$(printf '%s' "$input" | jq -r '.cwd // empty')
cd "${dir:-${CLAUDE_PROJECT_DIR:-.}}" 2>/dev/null || exit 0
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$root" || exit 0
[ -f package.json ] && [ -d node_modules ] || exit 0

# Read-only subagents (reviewers) leave the tree clean: nothing to gate.
[ -z "$(git status --porcelain --untracked-files=no)" ] && \
  [ "$(git log -1 --format=%ct 2>/dev/null || echo 0)" -lt "$(( $(date +%s) - 3600 ))" ] && exit 0

if ! output=$( { npm run -s typecheck && npm run -s --if-present check:web && npm test --silent; } 2>&1 ); then
  echo "Quality gate failed (typecheck, check:web or tests) in $root: fix it before finishing." >&2
  printf '%s\n' "$output" | tail -n 60 >&2
  exit 2
fi
exit 0
