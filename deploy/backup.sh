#!/usr/bin/env bash
# Back up the database and the uploaded files into ./backups, keeping the last 14 days.
# Run daily from cron (see DEPLOY.md):
#   30 2 * * * /home/deploy/Temple_Management_System/deploy/backup.sh >> /home/deploy/backup.log 2>&1
# Copy the backups folder off the server too: a backup on the same disk does not survive losing that disk.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose --env-file .env.production -f docker-compose.prod.yml)
STAMP=$(date +%Y-%m-%d_%H%M)
mkdir -p backups

# Database: custom format, restore with pg_restore (see DEPLOY.md).
"${COMPOSE[@]}" exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "backups/db_$STAMP.dump"

# Uploaded files (only when STORAGE_DRIVER=local; harmless otherwise).
"${COMPOSE[@]}" exec -T api tar -czf - -C /app uploads > "backups/uploads_$STAMP.tar.gz"

find backups -type f -mtime +14 -delete
echo "$(date) backup done: db_$STAMP.dump, uploads_$STAMP.tar.gz"
