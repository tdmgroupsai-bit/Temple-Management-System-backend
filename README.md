# Jain Temple Management Platform: backend (`jain-temple-backend`)

Backend for the Jain Temple Management Platform, Phase 1. One organisation (a trust, samaj or
federation) runs many temples on it:

- **Platform base:** organisations, temples, users, staff titles (designations) with tick-box
  permissions that the Super Admin can change at any time.
- **Temple operations:** staff, QR attendance and leave, inventory and purchases, asset register,
  expenses with approval, events.
- **Community:** temple campaigns and devotees' personal campaigns (with approval), pledges, devotee
  accounts, volunteers, hall booking requests.
- **Also:** public website APIs, notifications (email, WhatsApp, SMS, in-app), dashboards, reports
  with Excel export, audit log.

Phase 1 takes no payments: no Razorpay, receipts or 80G. Those come in Phase 2.

**Stack:** NestJS 10, Prisma 5, PostgreSQL 16, JWT access tokens with rotating refresh tokens.

## Documentation

| Document | What it covers |
|---|---|
| [docs/API.md](docs/API.md) | Every endpoint: access rule, fields, example request and response, error codes; screen → endpoint map |
| [docs/RBAC.md](docs/RBAC.md) | Roles, permissions, designations, how to add a permission |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Choices made during the build that the spec left open |
| [docs/PHASE1_PROMPT.md](docs/PHASE1_PROMPT.md) | The Phase 1 build spec |
| `/api/docs` on a running server | Swagger UI |

## Setup

You need Node.js 20.12 or newer and Docker.

```bash
npm install
cp .env.example .env            # then set JWT_ACCESS_SECRET to a long random string
docker compose up -d            # Postgres 16 with databases jain_temple and jain_temple_test
npm run prisma:deploy           # apply the migrations
npm run prisma:seed             # demo data; safe to run again
npm run start:dev               # http://localhost:3000, Swagger at /api/docs
```

If port 5432 is already used on your machine, set `DB_PORT=5433` in `.env` and use the same port in
`DATABASE_URL` (and `TEST_DATABASE_URL`), then run `docker compose up -d`.

If `npm install` reports blocked install scripts (npm 12 and newer), they are already allowed in
`package.json` (`allowScripts`); run `npm rebuild bcrypt prisma @prisma/client @prisma/engines` once.

### Useful commands

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with reload |
| `npm run build` then `npm run start:prod` | Production build and run |
| `npm run prisma:migrate` | Create a migration after changing `prisma/schema.prisma` |
| `npm run prisma:deploy` | Apply migrations |
| `npm run prisma:seed` | Load the demo data |
| `npx prisma migrate reset` | Drop everything, re-apply migrations and seed |
| `npm run lint` | ESLint and Prettier check |
| `npm run format` | Prettier write |
| `npm test` | Unit tests, then e2e tests |
| `npm run test:unit` | Unit tests only (no database) |
| `npm run test:e2e` | E2E tests against `jain_temple_test` (the database is rebuilt and seeded on every run) |

The e2e tests use `TEST_DATABASE_URL` (default
`postgresql://jain_temple:jain_temple@localhost:5432/jain_temple_test`). They never touch the
database in `DATABASE_URL`.

## Demo logins

Created by `npm run prisma:seed` in the organisation **Shri Jain Shwetambar Trust (Demo)**, slug
`demo-jain-trust`.

| Role | Login | Password |
|---|---|---|
| Platform owner | `owner@platform.local` | `Owner@12345` |
| Super Admin | `superadmin@demojaintrust.org` | `SuperAdmin@123` |
| Temple Admin, Shri Parshwanath Jain Mandir | `admin.parshwanath@demojaintrust.org` | `TempleAdmin@123` |
| Temple Admin, Shri Adinath Digambar Jain Mandir | `admin.adinath@demojaintrust.org` | `TempleAdmin@123` |
| Staff, Munim Saab | `munim@demojaintrust.org` | `Staff@1234` |
| Staff, Bhandari | `bhandari@demojaintrust.org` | `Staff@1234` |
| Staff, Koshadhyaksh | `kosh@demojaintrust.org` | `Staff@1234` |
| Staff, Mukhya Pujari | phone `+919900000001` | one-time code |
| Staff, Pujari | phone `+919900000002` | one-time code |
| Devotee, Rahul Jain | phone `+919999900001` | one-time code |

Phone logins: call `POST /auth/otp/request` with `{ "orgSlug": "demo-jain-trust", "phone": "…" }`.
With `OTP_DEV_MODE=true` the response contains the code as `devCode`; send it to
`POST /auth/otp/verify`.

**Change these passwords, or do not seed, on a real deployment.**

The seed also creates the 8 starter designations, 6 donation categories, shifts, inventory items with
opening stock, a vendor and a purchase, two assets, two halls with slots, the event "Paryushan
Mahaparva", a live temple campaign with three pledges, a personal campaign waiting for approval and a
pending hall booking.

## Configuration

All settings are in `.env` (see `.env.example`).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `PORT` | HTTP port (default 3000) |
| `APP_TIMEZONE` | Time zone for dates and scheduled jobs (default `Asia/Kolkata`) |
| `JWT_ACCESS_SECRET` | Signing secret for access tokens. **Set a long random value.** |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Token lifetimes (default `15m`, `7d`) |
| `PUBLIC_WEB_BASE_URL` | Website address used in campaign share links |
| `OTP_DEV_MODE` | `true` returns login codes in the API response. **Must be `false` in production.** |
| `STORAGE_DRIVER`, `UPLOAD_DIR` | `local` (files under `UPLOAD_DIR`, public ones served at `/uploads`) or `s3` |
| `S3_*` | Bucket, region, endpoint and keys for S3 or Cloudflare R2 |
| `SMTP_*` | Email. Without `SMTP_HOST`, emails are written to the log instead of sent |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` | Meta WhatsApp Cloud API. Without them, messages are logged |
| `SMS_PROVIDER`, `MSG91_*` | `log` (default) or `msg91` for login codes by SMS |
| `CORS_ORIGINS` | Comma-separated allowed website origins. Unset allows any origin (development only) |
| `TRUST_PROXY` | Set (for example `loopback`) when running behind Nginx, so rate limits see the real IP |
| `SWAGGER_ENABLED` | Swagger is off when `NODE_ENV=production` unless this is `true` |

Before going live: set `JWT_ACCESS_SECRET`, `OTP_DEV_MODE=false`, `CORS_ORIGINS`, `NODE_ENV=production`,
real SMTP / WhatsApp / SMS credentials, and persistent storage for `UPLOAD_DIR` (or S3).

## Project layout

```
prisma/               schema, migrations, seed
src/
  main.ts, app.module.ts, app.setup.ts
  common/             decorators, guards, filters, interceptors, permissions, errors, utils
  modules/
    auth/             login, phone codes, refresh, logout, /auth/me
    platform/         organisations (platform owner)
    organization/     organisation profile, users, organisation donation categories
    rbac/             permission catalog listing, designations
    temples/          temples, admins, enabled designations, images
    staff/            temple staff, shifts
    attendance/       settings, QR, check-in/out, manual entries, leave, nightly absent job
    inventory/        categories, items, stock ledger, vendors, purchases, low-stock digest
    assets/  expenses/  events/
    campaigns/        campaigns, donation categories, pledges, status job
    halls/            halls, slots, bookings, availability
    volunteers/       volunteers, campaign applications, followers
    devotees/         /me: profile, temples, campaigns, pledges, bookings, volunteering
    public/           public website endpoints
    files/            upload and download (local or S3)
    notifications/    outbox, providers, worker, templates, /me/notifications
    reports/          dashboards, reports, Excel export
    audit/            audit service and /audit-logs
test/
  unit/               rules that need no database
  e2e/                full flows over HTTP against the test database
docs/
```

## Scheduled jobs

All times are Indian time. Every job can run twice without doing its work twice.

| When | Job |
|---|---|
| Every minute | Send pending notifications (3 attempts each) |
| 00:05 | Campaigns: scheduled → live on their start date; live or paused → closed after their end date |
| 00:10 | Hall bookings: approved bookings in the past → completed |
| 03:00 | Delete expired login codes and refresh tokens older than 30 days |
| 08:00 | Low-stock digest to users with `inventory.manage` |
| 23:55 | Mark staff with a shift and no attendance or approved leave as absent |

The jobs, the permission cache and the rate limiter live in the server process, so run **one
instance** of the backend.

## Docker image

`Dockerfile` builds a production image (`node dist/src/main`). Run the migrations with
`npx prisma migrate deploy` before starting a new version.

## Test console (frontend)

A separate project, `Temple_Management_Frontend` (next to this folder), is a simple web console for
testing every module. It is plain HTML/CSS/JS with no build step:

```bash
cd ../Temple_Management_Frontend
npm start                       # http://localhost:5173
```

The two are linked only through CORS. In this backend's `.env`:

```
CORS_ORIGINS=http://localhost:5173
```

(`PUBLIC_WEB_BASE_URL` already points to `http://localhost:5173`, so campaign share links open in
the console.)
