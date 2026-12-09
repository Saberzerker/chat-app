#!/bin/sh
# End-to-end cache test against a real Redis (about 10 MB while it runs). Run it on its own:
#   scripts/redis-e2e.sh
# Starts a throwaway Redis (project chat-app-redis-e2e, port 16379), runs RedisEndToEndTests (which stops and restarts it), removes it.
set -u
root=$(git rev-parse --show-toplevel) || exit 1
f="$root/tests/docker-compose.redis.yml"
trap 'docker compose -f "$f" down -v >/dev/null 2>&1' EXIT
docker compose -f "$f" up -d || exit 1
export REDIS_E2E_URL=redis://localhost:16379
export REDIS_E2E_COMPOSE_FILE="$f"
"$root/scripts/with-supabase.sh" sh -c 'cd server && ./mvnw -q test -Dtest=RedisEndToEndTests'
