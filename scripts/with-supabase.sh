#!/bin/sh
# Runs a command that needs the local Supabase. Runs on the same migrations share it at once; a reset waits until no run is using it.
#   scripts/with-supabase.sh sh -c 'cd server && ./mvnw test'
# supabase.lock is held for as long as any run of this script is live, so old copies of the script (which take it for their
# whole run) wait for us, and we wait for them. supabase.mutex is held only briefly, to change who is registered.
set -u
root=$(git rev-parse --show-toplevel) || exit 1
common=$(cd "$(git rev-parse --git-common-dir)" && pwd) || exit 1
lock="$common/supabase.lock"        # its pid is always a live run's pid while we are registered
mutex="$common/supabase.mutex"
applied="$common/supabase.applied"  # hash of the migrations the database was last reset with
users="$common/supabase.users"      # one file per live run, named by its pid
mkdir -p "$users" || exit 1

# Takes a mkdir lock, removing it if its holder was killed.
take() {
  until mkdir "$1" 2>/dev/null; do
    pid=$(cat "$1/pid" 2>/dev/null)
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$1"; continue; fi
    sleep 1
  done
  echo $$ > "$1/pid"
}

drop_dead_users() {
  for f in "$users"/*; do
    [ -e "$f" ] || continue
    kill -0 "${f##*/}" 2>/dev/null || rm -f "$f"
  done
}

first_user() {
  for f in "$users"/*; do [ -e "$f" ] && { echo "${f##*/}"; return; }; done
}

want=$(cat "$root"/supabase/config.toml "$root"/supabase/migrations/*.sql | tr -d '\r' | sha1sum | cut -d' ' -f1)
waited=
while :; do
  take "$mutex"
  drop_dead_users
  if [ -n "$(first_user)" ]; then
    # The group holds supabase.lock and the database is at the group's migrations: join it, or wait for it to end.
    if [ "$want" = "$(cat "$applied" 2>/dev/null)" ]; then echo "$(first_user)" > "$lock/pid"; break; fi
  elif mkdir "$lock" 2>/dev/null; then
    # Nobody is registered: we take supabase.lock, which waits for old copies that hold it for their whole run.
    echo $$ > "$lock/pid"
    if [ "$want" != "$(cat "$applied" 2>/dev/null)" ]; then
      echo "Resetting the local Supabase for this worktree's migrations..." >&2
      rm -f "$applied"
      # A reset keeps the running containers, so config.toml changes need a stop and start by hand.
      if ! (cd "$root" && npx --yes supabase@2.122.0 db reset --local >/dev/null 2>&1); then
        rm -rf "$lock"; rm -rf "$mutex"
        echo "supabase db reset failed: is the local Supabase running?" >&2
        exit 1
      fi
      echo "$want" > "$applied"
    fi
    break
  else
    # supabase.lock is held by an old copy of the script, or it is stale.
    pid=$(cat "$lock/pid" 2>/dev/null)
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf "$lock"; rm -rf "$mutex"; continue; fi
  fi
  rm -rf "$mutex"
  [ -n "$waited" ] || echo "Waiting for other test runs to finish with the local Supabase..." >&2
  waited=1
  sleep 5
done
touch "$users/$$"
rm -rf "$mutex"

leave() {
  take "$mutex"
  rm -f "$users/$$"
  drop_dead_users
  first=$(first_user)
  # Hand the lock to a live run, or release it when none is left.
  if [ -n "$first" ]; then echo "$first" > "$lock/pid"; else rm -rf "$lock"; fi
  rm -rf "$mutex"
}
trap leave EXIT
trap 'exit 130' INT TERM HUP
"$@"
