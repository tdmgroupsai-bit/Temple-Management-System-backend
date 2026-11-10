# Jain Temple Management Platform: backend (`jain-temple-backend`)

Backend for the Jain Temple Management Platform, Phase 1: organisations, temples, staff and
designations, temple operations, campaigns and pledges (no payments), devotees, volunteers, hall
booking requests, public website APIs, notifications, reports and audit.

Stack: NestJS 10, Prisma 5, PostgreSQL, JWT auth with refresh-token rotation.

> Work in progress. The full setup guide, credentials table and docs links arrive with Stage 8.
> The build plan is in [docs/PHASE1_PROMPT.md](docs/PHASE1_PROMPT.md); choices made along the way
> are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Quick start

```bash
npm install
cp .env.example .env          # then edit DATABASE_URL / JWT_ACCESS_SECRET
npx prisma db push            # interim; Stage 2 adds migrations
npm run prisma:seed
npm run start:dev             # http://localhost:3000, Swagger at /api/docs
```
