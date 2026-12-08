#!/bin/sh
# End-to-end outbox test against a real Kafka (about 400 MB while it runs). Run it on its own, not with the other tests:
#   scripts/kafka-e2e.sh
# Starts a throwaway Kafka (project chat-app-kafka-e2e, port 19094), runs KafkaEndToEndTests, removes the Kafka.
set -u
root=$(git rev-parse --show-toplevel) || exit 1
f="$root/tests/docker-compose.kafka.yml"
trap 'docker compose -f "$f" down -v >/dev/null 2>&1' EXIT
docker compose -f "$f" up -d || exit 1
export KAFKA_E2E_COMPOSE_FILE="$f"
export KAFKA_E2E_BOOTSTRAP=localhost:19094
"$root/scripts/with-supabase.sh" sh -c 'cd server && ./mvnw -q test -Dtest=KafkaEndToEndTests'
status=$?
docker stats --no-stream --format 'Kafka memory used: {{.MemUsage}}' chat-app-kafka-e2e-kafka-1
exit $status
