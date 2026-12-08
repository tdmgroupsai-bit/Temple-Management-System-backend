#!/usr/bin/env bash
# Build and (re)start the production stack. Run on the server from the project folder:
#   ./deploy/deploy.sh            # deploy what is checked out
#   ./deploy/deploy.sh --pull     # git pull first, then deploy
# Migrations run automatically when the API container starts.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose --env-file .env.production -f docker-compose.prod.yml)

if [ ! -f .env.production ]; then
  echo "Missing .env.production. Copy .env.production.example and fill it in first." >&2
  exit 1
fi
if grep -q 'CHANGE_ME' .env.production; then
  echo ".env.production still contains CHANGE_ME values. Fill them in first." >&2
  exit 1
fi

if [ "${1:-}" = "--pull" ]; then
  git pull --ff-only
fi

echo "Building the API image..."
"${COMPOSE[@]}" build api

echo "Starting containers..."
"${COMPOSE[@]}" up -d

echo "Waiting for the API to report healthy..."
for _ in $(seq 1 60); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q api)" 2>/dev/null || echo starting)
  if [ "$status" = "healthy" ]; then
    echo "API is healthy."
    "${COMPOSE[@]}" ps
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 3
done

echo "The API did not become healthy within 3 minutes. Recent logs:" >&2
"${COMPOSE[@]}" logs --tail 80 api >&2
exit 1
