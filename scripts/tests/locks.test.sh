#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat > "$tmp/bin/git" <<'EOF'
#!/bin/sh
case "$*" in
  'rev-parse --show-toplevel') echo "$TEST_ROOT" ;;
  'rev-parse --git-common-dir') echo "$TEST_COMMON" ;;
  *) exit 1 ;;
esac
EOF
cat > "$tmp/bin/npx" <<'EOF'
#!/bin/sh
echo "$*" >> "$TEST_CALLS"
case "$*" in
  *'playwright test'*parallel*) exit 7 ;;
  *'playwright test'*) exit 0 ;;
  *supabase*status*|*supabase*'db reset'*|*supabase*stop*) exit 0 ;;
  *) exit 0 ;;
esac
EOF
chmod +x "$tmp/bin/git" "$tmp/bin/npx"

# A stale browser lock with no PID is removed, both phases run, and the first failure survives.
mkdir -p "$tmp/browser-common/e2e.lock"
touch -d '2 minutes ago' "$tmp/browser-common/e2e.lock"
set +e
PATH="$tmp/bin:$PATH" TEST_COMMON="$tmp/browser-common" TEST_CALLS="$tmp/browser-calls" \
  sh "$root/scripts/browser-tests.sh"
status=$?
set -e
[ "$status" -eq 7 ] || { echo "browser status: expected 7, got $status" >&2; exit 1; }
[ "$(wc -l < "$tmp/browser-calls")" -eq 2 ] || { echo 'both browser phases did not run' >&2; exit 1; }
[ ! -d "$tmp/browser-common/e2e.lock" ] || { echo 'browser lock was not cleaned' >&2; exit 1; }

# The same missing-PID stale lock is removed by with-supabase.sh.
mkdir -p "$tmp/supabase-root/supabase/migrations" "$tmp/supabase-common/supabase.lock.stage-3"
printf 'project_id = "chat-app-stage-3"\nport = 55331\n' > "$tmp/supabase-root/supabase/config.toml"
printf 'select 1;\n' > "$tmp/supabase-root/supabase/migrations/001.sql"
touch -d '2 minutes ago' "$tmp/supabase-common/supabase.lock.stage-3"
PATH="$tmp/bin:$PATH" TEST_ROOT="$tmp/supabase-root" TEST_COMMON="$tmp/supabase-common" \
  TEST_CALLS="$tmp/supabase-calls" SUPABASE_STAGE=stage-3 sh "$root/scripts/with-supabase.sh" true
[ ! -d "$tmp/supabase-common/supabase.lock.stage-3" ] || { echo 'supabase lock was not cleaned' >&2; exit 1; }

echo 'lock tests passed'
