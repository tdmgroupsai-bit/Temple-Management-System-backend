# Decisions log

Choices made while building Phase 1 that `docs/PHASE1_PROMPT.md` (the spec) did not fix.
Each entry says what was decided and why. Newest stage at the bottom.

## History

This project started from the CRM codebase (`nestjs-crm-backend`, GitHub `Samarth-1211/RCRM_Backend`,
commit `3d41b28`). The first commit of this repository ("Start from CRM codebase") is that code
without its git history. Everything after it is the Jain Temple Management Platform.

---

## Stage 0: inventory of the CRM vs spec §2

Checked by reading the whole repository, building it, running its tests and booting it against a
Postgres 16 container.

### What matches §2

- NestJS 10.4, Prisma 5.22, PostgreSQL, port 3000, Swagger at `/api/docs`, CORS on.
- Global `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })` and `HttpExceptionFilter`
  with the envelope `{ statusCode, error, message, path, timestamp }`.
- `POST /auth/login|refresh|logout`; opaque refresh token `base64url(userId).<random>`, SHA-256
  hashed, single-use rotation, 7 days.
- `Organization` with status, plan, limits, suspend / reactivate / archive, `isDemo`, audit logs,
  managed by `SUPER_ADMIN`.
- Roles `SUPER_ADMIN → ADMIN → MANAGER → PRESALES / POSTSALES / AGENT`, `@Roles()` + `RolesGuard`,
  `@CurrentUser()`.
- `Project` + `ProjectManager`, `Lead`, `LeadActivityLog`, `LeadSource` (46 values), lead webhook,
  `LeadAllocationService`, duplicate `LeadQueryDto` (`lead-ingestion/dto/lead-querry-dto.ts` and
  `platform_IntegrationModule/dto/lead-query.dto.ts`), `UserAuditLog` + `OrganizationAuditLog`.
- Suspending an org does not revoke access tokens: `JwtStrategy.validate()` never touches the DB.

### Differences from §2

| §2 says | Reality |
|---|---|
| Access JWT 15 min, payload `{ sub, email, role, organizationId }` | Payload matches, but the default lifetime is **1 h** (`JWT_ACCESS_EXPIRES_IN` default `'1h'`). |
| `ValidationPipe` options as listed | Also sets `transformOptions.enableImplicitConversion: true`. |
| Error filter as listed | Also hides raw (non-HTTP) error messages when `NODE_ENV=production`. |
| Mounted: Prisma, UserIntegration, LeadIngestion, EmployeeManagement | Also mounted: `ScheduleModule`, `AuthTokensModule` (personal access tokens `tdm_pat_…`, login rate limiter), `HealthModule` (`GET /health`), `UserDeletionModule`, `MailModule` (nodemailer), `VerificationModule` (email verification, password-reset OTP), `LeadAllocationAdminModule`, `WhatsAppIntegrationModule` (Meta Cloud API, webhooks, chat), `TasksModule`, `NotificationsModule` (in-app + web push), `CallTrackingModule`. |
| `platform_IntegrationModule` not mounted | It **is** mounted in `app.module.ts` (`/platform-integrations`), together with its duplicate leads service. |
| Auth = login, refresh, logout | Also `auth/super-admin/login`, `verify-email`, `forgot-password`, `reset-password`, `auth/personal-access-tokens`. |
| `EmployeeManagementModule` = summaries with mocked call metrics | Also real attendance (check-in/out), leave, activities and targets endpoints, plus a 23:55 IST absent job. Call metrics now come from `CallTrackingModule`. |
| `passwordHash` returned by 6 endpoints | `users.service.ts` now has a `sanitize()` on its 5 returns; the other services were not audited because they are all deleted or rewritten. |
| Webhook secret check is optional | `leads-webhook.service.ts` now rejects a wrong secret (401). Moot: deleted in Stage 1. |
| Debug `console.log`s | 2, both in `platform_IntegrationModule/services/leads.service.ts`. |
| ESLint + Prettier (§3.12) | `lint` and `format` scripts exist but **no ESLint/Prettier config or packages** are installed; `npm run lint` cannot run. |
| Jest tests (§14) | Tests use Node's built-in `node:test` runner (`npm test`), 122 unit tests, no e2e. Baseline: 121 pass, 1 fails (`lead-ingestion/upload-allocation.spec.ts` "rejects a split that does not add up"); that file is deleted in Stage 1. |
| — | Extra files: `DEPLOYMENT.md` (CRM VPS guide), `Dockerfile` (node:20-alpine), `.github/workflows/deploy.yml` (SSH deploy to the CRM server `/opt/rcrm-backend`), `LEAD_ALLOCATION_SUMMARY.txt`, `trace.txt`, `check-tokens.tmp.js`, `docs/employee-management.md`, `docs/user-integration.md`. |
| — | `main.ts` imports `dotenv` directly, but `dotenv` is only a transitive dependency. |
| — | The CRM `prisma/seed.ts` creates "Demo Realty Group". 34 CRM migrations exist. |

### Decisions

1. **Repository layout.** The CRM clone was placed in the sub-folder `RCRM_Backend/` with the CRM's own
   `.git`. The CRM repository keeps the backend at its root (not in a `nestjs-crm-backend/` sub-folder),
   so the backend was flattened into this repository's root, where every path in the spec
   (`prisma/`, `src/`, `docs/`) resolves directly. The CRM's `.git` folder was moved, not deleted, to
   `D:\Freelancing Projects\RCRM_Backend.git-backup` (everything in it was already pushed to GitHub;
   it can be deleted). A new repository was started on branch `main`.
2. **npm 12 install scripts.** The local toolchain is Node 26 + npm 12, which blocks dependency install
   scripts unless listed under `allowScripts` in `package.json`. `bcrypt` (native binary) and the three
   Prisma packages (engines + client generation) need theirs, so they are allowed; `@nestjs/core`'s
   (an opencollective banner) is denied. Older npm versions ignore the field.
3. **Root `schema.prisma` shadows `prisma/schema.prisma`.** Prisma looks for `./schema.prisma` before
   `./prisma/schema.prisma`, so the delivered reference schema had to move to
   `docs/reference/schema.prisma` before anything could build. Verified identical to spec §8.3.
4. **Temporary database for Stages 0–1.** Boot checks before Stage 2 use a throwaway Postgres 16
   container (`jt-bootcheck-db`, port 5433). Stage 2 replaces it with `docker-compose.yml`.

---

## Stage 1: clean out and rename

5. **Removed more than §2.1 lists.** Besides the leads, projects, managers, lead webhook, allocation,
   `platform_IntegrationModule`, mocked metrics and old audit logs, these CRM modules were deleted
   because Phase 1 does not include them or rebuilds them to the spec: WhatsApp chat/webhooks, call
   tracking, tasks, web push + CRM in-app notifications (rebuilt as the §11.10 outbox in Stage 3),
   mail templates (rebuilt as notification templates), email verification, personal access tokens,
   the in-memory login rate limiter (replaced by `@nestjs/throttler` in Stage 3), user deletion,
   credential encryption, lead allocation admin and the CRM employee management module. Packages
   `archiver`, `web-push` and `@types/web-push` went with them.
6. **Auth routes trimmed to §9.** `auth/super-admin/login`, `verify-email`, `forgot-password` and
   `reset-password` are gone; §9 does not list them. Password resets are done by a Super Admin
   (`POST /org/users/:id/reset-password`, Stage 4).
7. **`GET /health` kept.** It is existing infrastructure for Docker and uptime checks (database ping,
   no data), not a domain feature.
8. **Interim schema.** Stage 1 cannot build on the CRM schema once its modules are gone, so
   `prisma/schema.prisma` holds just `Organization`, `User` and `RefreshToken`, copied from §8.3.
   The 34 CRM migrations were deleted (no CRM data is migrated); Stage 2 adds the full schema and
   a fresh initial migration.
9. **Organisations moved early.** The CRM `organizations` controller became
   `modules/platform` at `/platform/organizations` for `PLATFORM_OWNER` (§2.1 "keep and move").
   Suspend and archive already bump `tokenVersion` and revoke refresh tokens.
10. **Test and lint tooling.** §3.12 and §14 require ESLint + Prettier and Jest + supertest, which the
    CRM did not have. Added as dev dependencies (not in §3.1's list, but required by the spec):
    `jest`, `ts-jest`, `@types/jest`, `supertest`, `@types/supertest`, `eslint` 9 (flat config),
    `@eslint/js`, `typescript-eslint`, `eslint-config-prettier`, `globals`, `prettier` 3
    (`printWidth` 120, single quotes). `npm run lint` runs ESLint and `prettier --check`; it does not
    auto-fix (`npm run format` does). ESLint bans `console` (§3.11).
11. **CORS.** `CORS_ORIGINS` (comma-separated) stays optional; when unset every origin is allowed so
    local frontends work without setup. Set it in production.
12. **bcrypt cost 10** (the spec minimum) instead of the CRM's 12, to keep seeding and tests fast.
13. **Deployment files.** `DEPLOYMENT.md` and `.github/workflows/deploy.yml` deployed to the CRM's own
    server (`/opt/rcrm-backend`), so they were deleted rather than renamed. The generic `Dockerfile`
    stays.
14. **`dotenv`.** `main.ts` no longer imports `dotenv` (an undeclared transitive dependency);
    `ConfigModule` loads `.env`. `TRUST_PROXY` is applied only when set.
15. **Rename check.** After Stage 1 the §4.1 grep finds only: this file's history notes, the spec
    itself, generic package names in `package-lock.json`, `@ApiProperty`, and one comment in the
    spec's reference schema ("replaces the CRM's UserAuditLog…"), which is kept because §8.1 says to
    copy the schema exactly.

---

## Stage 2: schema

16. **Schema copied exactly.** `prisma/schema.prisma` is byte-identical to `docs/reference/schema.prisma`
    (spec §8.3). No fields or indexes were added in Stage 2; any later addition is logged here.
17. **Initial migration.** `prisma/migrations/20261110000000_init` was generated with
    `prisma migrate diff --from-empty`, then the §8.2 partial unique index
    `hall_bookings_approved_unique` was appended. `prisma migrate diff --from-migrations` reports no
    drift.
18. **docker-compose.** One Postgres 16 service (`jain-temple-db`, volume `jain-temple-pgdata`). An init
    script also creates `jain_temple_test` for the e2e tests. The host port reads `DB_PORT` (default
    5432) because developer machines may already run Postgres on 5432. The app itself is not in
    compose; it runs with `npm run start:dev` or the `Dockerfile`.
19. **`.env.example`** is §12.6 verbatim, followed by a commented "Optional" block for variables the
    code also reads: `CORS_ORIGINS`, `TRUST_PROXY`, `SWAGGER_ENABLED`, `DB_PORT`, `TEST_DATABASE_URL`.
