#!/bin/sh
# Runs a command that needs the local Supabase, one at a time across all git worktrees.
# If the last user's migrations differ from this worktree's, the local database is reset first.
#   scripts/with-supabase.sh sh -c 'cd server && ./mvnw test'
set -u
root=$(git rev-parse --show-toplevel) || exit 1
common=$(cd "$(git rev-parse --git-common-dir)" && pwd) || exit 1
lock="$common/supabase.lock"
applied="$common/supabase.applied"

until mkdir "$lock" 2>/dev/null; do
  pid=$(cat "$lock/pid" 2>/dev/null)
  # The holder was killed without cleaning up.
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$lock"; continue; fi
  [ -n "${waited:-}" ] || echo "Waiting for another test run to finish with the local Supabase..." >&2
  waited=1
  sleep 5
done
echo $$ > "$lock/pid"
trap 'rm -rf "$lock"' EXIT
trap 'exit 130' INT TERM HUP

want=$(cat "$root"/supabase/config.toml "$root"/supabase/migrations/*.sql | tr -d '\r' | sha1sum | cut -d' ' -f1)
if [ "$want" != "$(cat "$applied" 2>/dev/null)" ]; then
  echo "Resetting the local Supabase for this worktree's migrations..." >&2
  rm -f "$applied"
  # A reset keeps the running containers, so config.toml changes need a stop and start by hand.
  (cd "$root" && npx --yes supabase@2.122.0 db reset --local >/dev/null 2>&1) || { echo "supabase db reset failed: is the local Supabase running?" >&2; exit 1; }
  echo "$want" > "$applied"
fi
"$@"
