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

---

## Stage 3: platform core

20. **Extra error codes.** Besides the §12.2 list, `error-codes.ts` has generic fallbacks for errors with
    no specific code: `BAD_REQUEST`, `UNAUTHORIZED`, `CONFLICT`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`.
    A plain 403 maps to `PERMISSION_DENIED` and 404 to `NOT_FOUND`. `FILE_TOO_LARGE` is HTTP 413 and
    `FILE_TYPE_NOT_ALLOWED` is HTTP 415. The per-phone OTP limit returns 429 `TOO_MANY_REQUESTS`.
21. **Response serializer.** Money Decimals → `"1100.00"`. Quantity Decimals (keys containing
    `quantity`, `reorderLevel`, `balanceAfter`, `weightGrams`) → up to 3 decimals with trailing zeros
    trimmed (`"12.5"`, `"100"`). `@db.Date` columns → `"YYYY-MM-DD"`; other timestamps → ISO UTC.
    As a safety net the serializer also drops `passwordHash`, `tokenVersion`, `codeHash`, `tokenHash`
    and `storageKey` from every response, on top of `sanitizeUser()`.
22. **Guards.** Global order: throttler → JWT (skipped by `@Public()`) → `@Roles()` → temple
    permissions. `@OptionalAuth()` on a public route reads the caller when a token is sent (and
    rejects a bad one). `TempleAccessService` gives role-only temple routes the same 404 rule.
23. **PLATFORM_OWNER** gets read-only (GET) access to temple routes for support, and is excluded
    from `/me/*` and file upload (§5.1, §10.14).
24. **`/auth/me` memberships** list only real `TempleMember` rows. A Super Admin normally has none;
    the frontend treats `SUPER_ADMIN` as holding every permission on every temple of the org (§6.3).
25. **Session cache.** `JwtStrategy` caches the user for 30 s (§6.4), and every code path that bumps
    `tokenVersion` or changes org status clears that cache after its transaction commits. A
    suspended org's tokens therefore fail on the very next request, not up to 30 s later.
26. **OTP details.** Hash = SHA-256 of `orgId:phone:code`. The code is sent immediately (not via
    the minute-by-minute outbox, which would be too slow). The stored notification row never holds
    it, and the dev log provider prints `[redacted]`. If a new phone verifies without `firstName` /
    `acceptTerms`, the code is not consumed, so the app can resubmit with the sign-up fields. OTP
    login is limited to STAFF, TEMPLE_ADMIN and DEVOTEE (§9); other roles get 401. Password login
    runs bcrypt even when no user matches, so response time does not reveal registered emails.
27. **Notification channels.** `notifyUsers()` always writes the IN_APP inbox row, adds EMAIL for
    users with an email (devotees only with `emailOptIn`), and WhatsApp/SMS for devotees with
    `whatsappOptIn`. Messages to a bare phone number (guests, OTP) use WhatsApp when it is
    configured, else SMS. WhatsApp template names are the key with `_` for `.`
    (`campaign_approved`), with body parameters in placeholder order. MSG91 sends OTPs through its OTP
    API (`MSG91_OTP_TEMPLATE_ID`); other SMS need DLT-registered templates that do not exist yet, so
    they are logged and marked sent.
28. **Password reset by an admin** (Stage 4) returns the generated temporary password once to the
    admin. The notification to the user does not contain it, so no password is stored in
    `notifications`.
29. **Files.** The type is checked from the file's first bytes (magic numbers), not the client's
    claim. The local driver keeps public files in `UPLOAD_DIR/public` (served at `/uploads/…`) and
    private ones in `UPLOAD_DIR/private` (never served statically). `GET /files/:id/download` on a
    public file redirects to its URL. `ASSET_PHOTO` is private and downloadable with `asset.view`.
    An upload's `templeId` must belong to the caller's organisation.
30. **Throttling** (in-memory, single instance): global 100/min per IP; `/auth/*` 20/min;
    `/auth/otp/request` 10/hour; public website writes 10/min; public pledges 5/hour.
    `THROTTLE_DISABLED=true` turns throttling off (used by e2e tests).
31. **helmet** is added (§12.1; the CRM had none) with CSP off (JSON API, and Swagger UI needs
    inline scripts) and `Cross-Origin-Resource-Policy: cross-origin` so the website can load images
    from `/uploads`.
32. **Env loading.** `src/load-env.ts` calls Node's `process.loadEnvFile()` before anything else, so
    values read at import time (cron time zones) see `.env`.
33. **`stock.in`.** By §11.2 no movement type maps to `stock.in` (`IN_PURCHASE` goes through
    purchases with `purchase.create`, adjustments need `stock.adjust`, and `IN_DONATION` is Phase 2).
    It stays in the catalog and presets but gates nothing in Phase 1; Phase 2 in-kind donations can
    use it.
34. **Unit test speed.** ts-jest runs with `isolatedModules` (no type-check in tests); `npm run build`
    and ESLint already type-check everything.

---

## Stage 4: admin modules

35. **404 vs 403 inside one organisation.** §3.2 asks for 404 on other tenants' temples, and §14 e2e
    test 4 expects 404 when Temple 1 staff call Temple 2 routes in the *same* organisation. So a
    temple where the caller holds no permission at all answers 404. Holding some permissions there
    but not the required ones answers 403 `PERMISSION_DENIED` with the missing keys. Role-only
    temple routes (Super Admin: deactivate/reactivate, admins, enabled designations) skip that check,
    so an inactive temple can still be reactivated.
36. **Every write is audited.** §10 says "all write endpoints are audited unless noted", which is
    wider than the §11.12 list, so shifts, images, categories etc. are audited as well.
    Action names follow `entity.verb`.
37. **Temple limit** counts active temples; reactivating a temple checks it again.
38. **Temple admins.** A new temple starts with no admin; the last-admin rule (409
    `LAST_TEMPLE_ADMIN`) applies to removals. Removing an admin deactivates only the membership, not
    the user.
39. **Adding staff with an existing account.** The phone is matched first, then the email. An
    existing STAFF user gets a new membership. A DEVOTEE is promoted to STAFF ("one person = one
    account per organisation"; the role change ends their sessions). Admin accounts → 409. An
    existing account's email/password is never overwritten, only filled in when empty.
40. **Staff PATCH** edits membership fields and first/last name. Email and phone are not changed
    there, because one account can be staff at several temples.
41. **Designations.** Renaming regenerates the slug. `?reassignTo=` must name an active designation
    that is enabled at every temple where the old one is held; otherwise 400
    `DESIGNATION_NOT_ENABLED` (moving staff to a designation that grants nothing there would
    silently strip their access). Only active designations can be enabled for a temple.
42. **`GET /permissions`** returns the catalog grouped by `group` in the standard paginated shape
    (`items` are groups); deprecated keys are hidden.
43. **Org profile** (`PATCH /org`) also allows `name`, `contactEmail` and `contactPhone`; plan and
    limits stay with the platform owner.
44. **Self-deactivation** of a Super Admin is refused with 403 `PERMISSION_DENIED`.
45. **`GET /temples`** is for organisation roles; the platform owner reads temples by id.
    `GET /temples/:id/staff` lists STAFF memberships only; admins are under `/admins`.

---

## Stage 5: operations modules

46. **Who checks in.** `/attendance/check-in|check-out` need `attendance.mark_own` at the QR's temple
    and an active membership there (a record belongs to a membership), so STAFF and TEMPLE_ADMIN can
    use them; a Super Admin without a membership gets 403.
47. **One record per member per day.** Any existing record for today (including ON_LEAVE or ABSENT)
    makes a second check-in 409 `ALREADY_CHECKED_IN`; corrections go through the manual entry. A
    second check-out is 409 `CONFLICT`. With the geo-fence on, missing coordinates are 400
    `VALIDATION_FAILED`. An inactive default shift counts as no shift.
48. **QR token privacy.** The settings response never includes `qrToken`; only
    `GET …/attendance/qr` (attendance.manage) reveals the payload.
49. **Absent job rows** are `method = MANUAL`, `markedById = null`, note "Marked absent
    automatically". Approved-leave rows are MANUAL with the approver as `markedById`.
50. **Documents vs lists.** The monthly sheet, reports, dashboards and availability calendars return
    one document, not a paginated list; every collection endpoint is paginated. Monthly-sheet rows
    are STAFF members who are active or have records that month.
51. **Leaves.** Requesting needs an active membership at the temple; one request covers at most a year.
    `GET …/leaves` and the own-leave cancel route accept `leave.request` or `leave.approve`.
52. **Inventory.** Opening stock on item creation is allowed with `inventory.manage` (it is part of
    creating the item). Movements on inactive items are refused. The movement route needs
    `stock.out` or `stock.adjust`, then the specific one for the type. Category, item, vendor and
    shift names are unique case-insensitively per temple.
53. **Purchases.** Line `amount = quantity × unitPrice` rounded to 2 decimals; the same item may
    appear on several lines; the vendor must be active.
54. **Low-stock digest idempotency.** A temple is skipped when a `stock.low_digest` notification
    with its `templeId` in the payload was already created today (IST).
55. **Assets.** Generated codes continue from the highest existing `AST-n` of the temple. A FOUND
    verification leaves the status unchanged.
56. **Expenses.** Deleting a PENDING expense is a hard delete (it has no history yet) and is
    audited. Someone who is neither the creator nor holds `expense.view` gets 404 for a single
    expense.
57. **Events.** The slug is generated once from the title and stays fixed when the title changes,
    so shared links keep working. `GET …/events` also accepts `when=upcoming|past`.

---

## Stage 6: community modules

58. **Personal campaign images.** §11.4 lets the devotee edit "images" after approval, but §10.14 has
    no image route under `/me`. So `POST/PATCH /me/campaigns` (and a reviewer's PATCH) accept
    `imageFileIds`, which replaces the gallery. Temple campaigns use the `…/images` routes.
59. **Who edits a campaign when.** Temple campaigns: `campaign.manage`, in DRAFT, SCHEDULED, LIVE or
    PAUSED. Personal campaigns from the temple side: `campaign.review`, only while PENDING_APPROVAL.
    The devotee: anything while PENDING_APPROVAL (it stays pending) or REJECTED (it is resubmitted;
    the 3-pending limit and the temple's `allowPersonalCampaigns` are checked again and reviewers
    are notified again); after approval only story and images (400 `FIELD_LOCKED`).
60. **Campaign slugs** are generated once from the title and stay fixed.
61. **Status actions.** PUBLISH needs `campaign.manage` (temple campaigns only). PAUSE/RESUME/CLOSE:
    `campaign.manage` or `campaign.review` on temple campaigns, `campaign.review` on personal ones.
    The creator is notified of pause/close/approve/reject unless they did it themselves.
62. **Pledges.** The 10-minute duplicate check counts any pledge from that phone to that campaign,
    under a Postgres advisory lock per campaign+phone. A logged-in caller from another
    organisation pledges as a guest. The thank-you goes to the pledger's phone (WhatsApp when
    configured, else SMS); a personal campaign's creator gets an IN_APP `pledge.received`. A paused
    campaign is hidden from public reads, but a pledge to it gets 409 `CAMPAIGN_NOT_LIVE` instead of
    404. Staff REMINDED/CANCELLED works only on PLEDGED/REMINDED pledges, and the optional `note`
    is kept in the audit log (the table has no note column).
63. **Hall bookings.** `hasConflict` is true when another PENDING or APPROVED booking wants the same
    hall + slot + date. Walk-in bookings may be for today; like an approval, they reject competing
    PENDING requests. The contact defaults to the devotee's name and account phone, and a phone is
    required. Devotees book, follow and request campaigns only at published, active temples of
    their organisation.
64. **Volunteer statuses** move PENDING → ACTIVE/REJECTED, ACTIVE → INACTIVE, INACTIVE/REJECTED →
    ACTIVE. Re-applying after REJECTED/INACTIVE/WITHDRAWN reopens the existing row (the tables have
    unique keys). A rejected campaign application uses the `volunteer.rejected` template.
65. **Event registrations.** `maxRegistrations` counts non-cancelled registrations, not attendees.
    A cancelled registration for the same phone is reopened, and an advisory lock per event
    prevents overbooking. Registration is closed (400) when disabled or after the event ended.
66. **`/me/profile`** also accepts `avatarFileId`, since devotees may upload AVATAR files and no other
    route would use them.
67. **Public responses.** The organisation response has no id. Temple ids are included (devotees
    need them to follow and book). The temple's own contact phone/email are public; users' are
    never returned. Campaign lists default to LIVE + SCHEDULED + CLOSED, event lists to upcoming.
    `ogImage` is the cover URL as stored (relative with local storage).
68. **Follows** keep the source of the first follow (a devotee who followed and later pledged stays
    FOLLOWED).

---

## Stage 7: reports and dashboards

69. **Report shape.** A report returns `{ report, filters, summary?, rows, …extra sections }`. Every row
    carries `templeId` and `templeName`, in temple and organisation reports alike. `?format=xlsx`
    returns one sheet per section, with money and quantities as Excel numbers.
70. **Report defaults.** Date ranges default to the 1st of the current month through today (IST); the
    attendance month defaults to the current one. Expenses are APPROVED only unless `status=` is
    given (`ALL` for every status).
71. **Attendance report** gives per-STAFF-member totals for the month (P / L / HD / A / OL / H and
    `presentDays` = P + L + HD).
72. **Stock value** uses the most recent purchase line's unit price (by purchase date). Items never
    purchased have no value.
73. **Temple dashboard sections** are gated by permission: attendance (`attendance.view`), pending
    leaves (`leave.approve`), expenses (`expense.approve`), campaign requests (`campaign.review`),
    hall bookings (`hall.booking.view`), volunteer applications, temple + campaign
    (`volunteer.view`), low stock (`inventory.view`), live campaigns (`campaign.view`), events in the
    next 7 days (`event.view`).
74. **Org dashboard.** Today's attendance % = (PRESENT + LATE + HALF_DAY records today) ÷ active
    staff memberships. Pending approvals = pending leaves + expenses + personal campaign requests +
    hall bookings. Pledged total = sum of `pledgedAmount` over the temple's campaigns.
75. **`/org/reports/:report`** validates its query with exactly the same DTO as the temple route
    (chosen at runtime by the report name), so filters behave identically.
76. **Audit log listing.** `/audit-logs` is for the Super Admin (own organisation, optional
    `templeId`); `/temples/:id/audit-logs` needs `audit.view`. Rows include the actor's name and
    role and the temple.

---

## Stage 8: seed, tests, docs

77. **Seed.** `prisma/seed.ts` is idempotent: every record is looked up by a natural key (slug, email,
    phone, name, bill number) and created only when missing, so a second run changes nothing and
    never overwrites edits made through the API. It runs with `ts-node` (`npm run prisma:seed`, and
    automatically after `prisma migrate reset`). Beyond §13 it adds small extras so screens are not
    empty: contact details, Rahul as an active volunteer of Temple 1, one attendance record, and
    salary and shift details for the seeded staff.
78. **Starter designations for every organisation.** §6.5 calls the 8 presets "starter" designations,
    so `POST /platform/organizations` creates them for each new organisation (same helper as the
    seed). Without this a new client would start with no staff titles at all.
79. **Test layout.** `npm test` runs the unit tests (`test/unit`, no database) and then the e2e tests
    (`test/e2e`, Jest + supertest against `jain_temple_test`, which is rebuilt from the migrations
    and seeded once per run; `TEST_DATABASE_URL` overrides the address). Three e2e files:
    `scenarios` (the 11 scenarios of §14, job idempotency and the secret-key scan), `tour` (a broad
    flow through every module) and `coverage` (the remaining endpoints). Together they call all 196
    routes successfully at least once, and every recorded response is scanned for secret keys.
    `@nestjs/testing` was added as a dev dependency. Throttling is switched off in e2e
    (`THROTTLE_DISABLED=true`), so the rate limits are not covered by automated tests; they were
    checked by hand on a running server (login: 429 from the 21st call in a minute; pledges: 429
    from the 6th in an hour).
80. **`docs/API.md` is generated**, not typed by hand: route list, summaries and request fields come
    from the Swagger document, access rules from the route decorators, and the example requests and
    responses are real exchanges recorded from the e2e run on the seed data. Notes and error-code
    wording are hand-written. After changing endpoints, update the file by hand or regenerate it
    the same way.
81. **Swagger coverage.** Every route has a tag, a summary, bearer auth and documented request DTOs
    with examples. Response DTO classes exist only for auth, files, notifications and designations;
    the other response shapes are documented by the real examples in `docs/API.md`. Writing a
    response class for all 196 routes was judged not worth the duplication in Phase 1.
82. **Bracket notation in §10.** `GET / POST / PATCH …/x[/:id]` is read as: GET the list, POST to
    create, PATCH one. A single-record GET exists where a detail screen needs it (vendors, halls,
    purchases, assets, expenses, events, campaigns, staff, designations), not for small lookup lists
    (categories, slots, shifts).

---

## After Phase 1: test console

83. **`GET /auth/me` uses the general rate limit** (100/min per IP), not the strict `/auth/*` limit
    (20/min). It is a read for an already logged-in user and frontends call it on navigation to
    refresh menus; with the strict limit a normal session was throttled, which also blocked the next
    logins. Login, phone-code, refresh, logout and change-password keep the strict limit.
84. **Frontend.** A separate test console lives outside this repository
    (`Temple_Management_Frontend`, plain HTML/CSS/JS on port 5173). The two are linked only through
    CORS: set `CORS_ORIGINS=http://localhost:5173` in `.env`.
