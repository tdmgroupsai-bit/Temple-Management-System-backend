# syntax=docker/dockerfile:1

# ---- Build stage --------------------------------------------------------
# Node 22 LTS (Node 20 reached end of life in April 2026).
FROM node:22-alpine AS build
# openssl for the Prisma engine; python/make/g++ only in case bcrypt has no prebuilt binary.
RUN apk add --no-cache openssl python3 make g++
WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
# postinstall runs `prisma generate`, which needs prisma/schema.prisma
# already present, hence copying prisma/ before npm ci.
RUN npm ci

COPY . .
RUN npm run build

# ---- Runtime stage -------------------------------------------------------
FROM node:22-alpine AS runtime
# tini forwards stop signals so `docker compose down` shuts the app down cleanly.
RUN apk add --no-cache openssl tini
WORKDIR /app
ENV NODE_ENV=production

# node_modules keeps the Prisma CLI (a dev dependency): the entrypoint needs it to run migrations.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package*.json ./
COPY scripts ./scripts

# Uploaded files are written here. The app runs as the unprivileged "node" user, not root.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads && chmod +x scripts/docker-entrypoint.sh
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/health" >/dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--", "scripts/docker-entrypoint.sh"]
CMD ["node", "dist/src/main"]
