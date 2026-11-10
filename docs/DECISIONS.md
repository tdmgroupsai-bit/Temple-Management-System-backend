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
