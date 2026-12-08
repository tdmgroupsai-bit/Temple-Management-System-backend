#!/bin/sh
# Container start-up: apply pending database migrations, then start the API.
# Set RUN_MIGRATIONS=false to skip the migration step (for example to run them by hand).
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Applying database migrations..."
  node node_modules/prisma/build/index.js migrate deploy
fi

# Create the platform owner on first start (email in the script, password from PLATFORM_OWNER_PASSWORD).
node scripts/bootstrap-platform-owner.js || true

exec "$@"
