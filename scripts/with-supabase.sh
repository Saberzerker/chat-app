#!/bin/sh
# Runs a command that needs the local Supabase. Runs on the same migrations share it at once; a reset waits until no run is using it.
#   scripts/with-supabase.sh sh -c 'cd server && ./mvnw test'
# supabase.lock is held for as long as any run of this script is live, so old copies of the script (which take it for their
# whole run) wait for us, and we wait for them. supabase.mutex is held only briefly, to change who is registered.
# Each stage has its own stack (docs/setup.md, "Local Supabase per stage"): the branch name picks the stack, and this script
# points supabase/config.toml at it (project_id and ports; do not commit that change). Other branches fall back to the shared
# stack, which is the one lock below. SUPABASE_STAGE=stage-3 overrides the branch name.
set -u
root=$(git rev-parse --show-toplevel) || exit 1
common=$(cd "$(git rev-parse --git-common-dir)" && pwd) || exit 1
stage=${SUPABASE_STAGE:-$(git -C "$root" branch --show-current)}
case "$stage" in
  stage-3) sid=stage-3; prefix=5533 ;;
  stage-4) sid=stage-4; prefix=5534 ;;
  stage-5) sid=stage-5; prefix=5535 ;;
  main|test) sid=test; prefix=5536 ;;
  *) sid=; prefix= ;;
esac
sfx=${sid:+.$sid}                   # shared stack: no suffix, so old copies of the script still meet us
lock="$common/supabase.lock$sfx"    # its pid is always a live run's pid while we are registered
mutex="$common/supabase.mutex$sfx"
applied="$common/supabase.applied$sfx"  # hash of the migrations the database was last reset with
users="$common/supabase.users$sfx"      # one file per live run, named by its pid
mkdir -p "$users" || exit 1

cfg="$root/supabase/config.toml"
if [ -n "$sid" ]; then
  # Ports 5533x..5536x: Windows reserves 54312-54984 and the shared stack uses 5532x.
  sed -E -e "s/^project_id = .*/project_id = \"chat-app-$sid\"/" -e "s/^((shadow_)?port = )55[0-9][0-9]([0-9])/\1$prefix\3/" "$cfg" > "$cfg.new" &&
    { cmp -s "$cfg" "$cfg.new" && rm -f "$cfg.new" || mv "$cfg.new" "$cfg"; } || exit 1
fi

# A dead holder, or a directory left before its PID was written.
stale_lock() {
  pid=$(cat "$1/pid" 2>/dev/null || true)
  { [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; } ||
    { [ -z "$pid" ] && [ -z "$(find "$1" -maxdepth 0 -mmin -1 -print 2>/dev/null)" ]; }
}

# Takes a mkdir lock, removing it if its holder was killed.
take() {
  until mkdir "$1" 2>/dev/null; do
    if stale_lock "$1"; then rm -rf "$1"; continue; fi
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
      if [ -n "$sid" ] && ! (cd "$root" && npx --yes supabase@2.122.0 status >/dev/null 2>&1); then
        # Own stack not running yet: start it (needs the signing key, see docs/setup.md).
        [ -s "$root/supabase/signing_keys.json" ] || (cd "$root" && echo '[]' > supabase/signing_keys.json && npx --yes supabase@2.122.0 gen signing-key --algorithm ES256 --append)
        (cd "$root" && npx --yes supabase@2.122.0 start >&2)
      fi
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
    if stale_lock "$lock"; then rm -rf "$lock"; rm -rf "$mutex"; continue; fi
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
  if [ -n "$first" ]; then echo "$first" > "$lock/pid"; else
    # Last run out: stop this stage's stack to free memory, unless a stage-end run flagged it (touch supabase.keep.<stage>
    # in the git common dir). The next run starts it again. Done while holding the mutex, so a new run waits for it.
    if [ -n "$sid" ] && [ ! -e "$common/supabase.keep$sfx" ]; then
      rm -f "$applied"
      (cd "$root" && npx --yes supabase@2.122.0 stop --project-id "chat-app-$sid" >/dev/null 2>&1)
    fi
    rm -rf "$lock"
  fi
  rm -rf "$mutex"
}
trap leave EXIT
trap 'exit 130' INT TERM HUP
"$@"
