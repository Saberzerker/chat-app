#!/bin/sh
# The whole browser suite, from tests/ (npm test). First the parallel specs, then the ones that share the demo accounts or
# restart the test server, one at a time. Both phases run even if the first fails. One suite runs at a time across all git
# worktrees: they share ports 5173 and 18080.
# Run only some specs: npx playwright test e2e/chat.spec.ts (see docs/setup.md).
set -eu
# --smoke: only the tests tagged @smoke (npm run test:smoke). Anything else runs everything.
[ "${1:-}" = --smoke ] && export E2E_SMOKE=1
cd "$(dirname "$0")/../tests"
common=$(cd "$(git rev-parse --git-common-dir)" && pwd)
lock="$common/e2e.lock"

waited=
until mkdir "$lock" 2>/dev/null; do
  pid=$(cat "$lock/pid" 2>/dev/null || true)
  # The holder was killed without cleaning up, including before it wrote its PID.
  if { [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; } ||
     { [ -z "$pid" ] && [ -z "$(find "$lock" -maxdepth 0 -mmin -1 -print 2>/dev/null)" ]; }; then
    rm -rf "$lock"; continue
  fi
  [ -n "$waited" ] || echo "Waiting for another browser test run to finish..." >&2
  waited=1
  sleep 5
done
echo $$ > "$lock/pid"
trap 'rm -rf "$lock"' EXIT
trap 'exit 130' INT TERM HUP

parallel=0
serial=0
npx playwright test --project=parallel-1440 --project=parallel-390 || parallel=$?
npx playwright test --project=serial-1440 --project=serial-390 --project=serial-publication --workers=1 || serial=$?
[ "$parallel" -ne 0 ] && exit "$parallel"
exit "$serial"
