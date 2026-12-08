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

You need Node.js 20.12 or newer and PostgreSQL installed locally (16 or newer; on Windows the
installer's service starts with Windows, so nothing has to be opened before running the API).
The database is accessed only through Prisma ORM, from this backend.

```bash
npm install
cp .env.example .env            # then set JWT_ACCESS_SECRET to a long random string
npm run db:setup-local          # Windows, once: asks for the "postgres" password, creates the
                                # jain_temple role + jain_temple / jain_temple_test databases,
                                # restores backups/jain_temple.dump if present, else migrates + seeds
npm run start:dev               # http://localhost:3000, Swagger at /api/docs
```

On macOS/Linux create the role and databases by hand (`create role jain_temple login createdb
password 'jain_temple'; create database jain_temple owner jain_temple; create database
jain_temple_test owner jain_temple;`), then `npm run prisma:deploy` and `npm run prisma:seed`.

Docker is optional for development: `docker compose up -d` still starts a Postgres container if you
prefer it (set `DB_PORT` and the port in `DATABASE_URL` if the local PostgreSQL already uses 5432).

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

### Security

With `NODE_ENV=production` (set by the Docker image and by `npm run start:prod`) the server
**refuses to start** when `JWT_ACCESS_SECRET` is shorter than 32 characters or a known default,
when `OTP_DEV_MODE=true`, when `THROTTLE_DISABLED=true`, or when `CORS_ORIGINS` is empty. Swagger
and internal error text are off, and `npm run prisma:seed` will not load the demo accounts (their
passwords are public) unless `SEED_DEMO=true`.

Built in, in every environment:

- **Sign-in:** 10 wrong passwords for one email in 15 minutes locks that email for the rest of the
  15 minutes; one-time codes allow 5 guesses each, 3 codes per phone per 10 minutes and 12 per day.
- **Sessions:** refresh tokens work once. Presenting one that was already exchanged ends every
  session of that user (it means the token was copied).
- **Adding staff** never changes the email, phone or password of an account that already exists,
  and cannot switch back on an account the Super Admin deactivated.
- **Uploads:** type is read from the file's own bytes (JPEG, PNG, WebP; PDF for bills and ID
  proofs); 5 MB; 20 a minute; a daily allowance per person; staff can only add files to a temple
  they work at. Private files are sent as downloads.
- **Audit log:** salary, asset value and contact fields are left out for a reader whose permissions
  do not include them.
- Behind Nginx or a load balancer set `TRUST_PROXY` (`loopback`, `1`, or the proxy's address), or
  every visitor shares one rate-limit bucket.

Known limits, by design in Phase 1: the access token is a bearer token held by the browser; the
platform owner can read every organisation's data; the attendance QR is static until rotated.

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

`Dockerfile` builds a production image (Node 22, `node dist/src/main`). The container applies pending
migrations when it starts (`RUN_MIGRATIONS=false` turns that off).

**Deploying to a server over SSH:** see [DEPLOY.md](DEPLOY.md). It uses `docker-compose.prod.yml`,
`.env.production.example`, `deploy/deploy.sh`, `deploy/backup.sh`, `deploy/nginx/api.conf` and
`scripts/create-platform-owner.js` (the first login on a fresh production database).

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
