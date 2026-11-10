# Jain Temple Management Platform: Phase 1 Build Prompt

> **How to use this (for Samarth, not for Claude)**
> 1. Clone the CRM into a folder named for the new project (not `nestjs-crm-backend`), cut it loose from the CRM's git history, and push it to a new empty GitHub repo. Do not change the CRM repo itself:
>    ```bash
>    git clone <crm-repo-url> jain-temple-backend
>    cd jain-temple-backend
>    rm -rf .git && git init && git add . && git commit -m "Start from CRM codebase"
>    git remote add origin <new-jain-temple-backend-repo-url>
>    git push -u origin main
>    ```
>    If the CRM repo keeps the backend in a sub-folder (`nestjs-crm-backend/`), Claude renames that sub-folder too in Stage 1.
> 2. Copy this file to `docs/PHASE1_PROMPT.md` and `schema.prisma` (delivered with it) to `docs/reference/schema.prisma`.
> 3. Open the repo in Claude Code and say: **"Read docs/PHASE1_PROMPT.md and carry it out stage by stage. Commit after each stage."**
> 4. Review each stage commit before letting it continue. Everything below the line is the prompt.
> 5. Want a different project name? Replace `jain-temple-backend` and "Jain Temple Management Platform" in this file before step 3.

---

## 1. Your role and mission

You are a senior NestJS + Prisma engineer. This repository is a copy of **`nestjs-crm-backend`**, a multi-tenant Real Estate CRM. Your job is to **turn it into the backend for a Jain Temple Management Platform, Phase 1**. Keep its architecture (NestJS modular monolith, Prisma, PostgreSQL, JWT auth with refresh rotation, global validation, error envelope, Swagger). Remove everything real-estate specific, and build the new modules described here.

Work in the stages in §4. Do not skip stages, and do not invent features that are not in this document. If something is ambiguous, choose the simplest option consistent with this document, write the decision in `docs/DECISIONS.md`, and continue.

**Phase 1 scope in one line:** platform base (organisations, temples, users, dynamic designations + permissions), temple operations (staff, attendance, inventory, assets, expenses, events), campaigns **without payments** (temple campaigns, devotee personal campaigns with approval, pledges), devotees and volunteers, hall booking **requests**, public website APIs, notifications, reports, audit.

**Not in Phase 1:** Razorpay or any payment, receipts, 80G/10BD, boli, mobile apps, multi-language content, AI features. See §16.

---

## 2. What exists today (the CRM you are starting from)

- **Stack:** Node.js, NestJS 10, Prisma 5, PostgreSQL, port 3000, Swagger at `/api/docs`, CORS on.
- **Global pipes/filters:** `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`; `HttpExceptionFilter` → `{ statusCode, error, message, path, timestamp }`.
- **Auth:** `POST /auth/login|refresh|logout`; access JWT 15 min `{ sub, email, role, organizationId }`; opaque refresh token 7 days, SHA-256 hashed, single-use rotation.
- **Tenancy:** `Organization` (status, plan, limits, suspend/reactivate/archive, `isDemo`, audit logs) managed by `SUPER_ADMIN`.
- **Roles (CRM):** `SUPER_ADMIN → ADMIN → MANAGER → PRESALES / POSTSALES / AGENT`, with a service-level creation matrix, `@Roles()` + `RolesGuard`, `@CurrentUser()`.
- **Modules mounted:** `PrismaModule`, `UserIntegrationModule` (auth, users, organizations, managers, projects, manager team), `LeadIngestionModule` (leads, lead webhook, auto-allocation), `EmployeeManagementModule` (team/employee summaries with mocked call metrics).
- **Not mounted:** `platform_IntegrationModule` (per-tenant webhook token + secret CRUD) and a duplicate `leads` controller/service.
- **Known defects:** `passwordHash` returned by 6 endpoints; webhook secret check is optional; suspending an org does not revoke access tokens; `ProjectManager.managerId` is overloaded; manager routes open to ADMIN but scoped to `managerId = actor`; audit enum values reused across roles; duplicate `LeadQueryDto`; debug `console.log`s; some list endpoints return bare arrays while others paginate.

### 2.1 Keep, rename, remove

| CRM piece | Action | Becomes |
|---|---|---|
| `main.ts` bootstrap, ValidationPipe, HttpExceptionFilter, Swagger, CORS | **Keep** (extend the error envelope with `code`, see §12.2) | same |
| `PrismaModule` / `PrismaService` | **Keep** | same |
| Auth service (login, refresh rotation, logout, SHA-256 hashing), `JwtStrategy` | **Keep and extend** (OTP login, `tokenVersion`, `/auth/me`) | `modules/auth` |
| `JwtAuthGuard`, `RolesGuard`, `@Roles`, `@CurrentUser` | **Keep** | `common/` |
| Organizations service (create, slug, suspend, reactivate, archive, demo protection) | **Keep and move** to platform owner | `modules/platform` |
| Users service creation matrix + sanitizer | **Rewrite** for the new roles (§5) | `modules/organization`, `modules/staff` |
| `Project` + `ProjectManager` | **Replace** with `Temple` + `TempleMember` | `modules/temples`, `modules/staff` |
| Manager team endpoints | **Replace** with temple staff endpoints | `modules/staff` |
| `LeadActivityLog` pattern | **Reuse the pattern** for `CampaignStatusHistory` and `AuditLog` | — |
| `/employees/*` summaries | **Replace** with real reports | `modules/reports` |
| `platform_IntegrationModule` (token + secret per tenant) | **Delete now.** Phase 2 will reuse the idea for Razorpay webhooks | — |
| `Lead`, `LeadActivityLog`, `LeadSource` (~50 values), lead webhook, `LeadAllocationService`, all lead DTOs, duplicate leads controller/service | **Delete** | — |
| `Project` price / plot size / `PlotSizeUnit` / `activePlatforms`, budgets, unit type | **Delete** | — |
| Mocked call metrics, debug `console.log`s, `UserAuditLog` + `OrganizationAuditLog` | **Delete** | single `AuditLog` |

---

## 3. Ground rules

1. **Same stack and versions** as the CRM: NestJS 10, Prisma 5, PostgreSQL, class-validator / class-transformer, Passport JWT, bcrypt. Allowed new packages: `@nestjs/schedule`, `@nestjs/throttler`, `@nestjs/event-emitter`, `dayjs` (with `utc` and `timezone` plugins), `exceljs`, `qrcode`, `nodemailer`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `slugify`, `multer` types. Ask before adding anything else (write it in `DECISIONS.md`).
2. **Tenancy:** every query on tenant data filters by `organizationId` taken from the **token**, never from the client. Every temple-level query also filters by `templeId`, and the service checks that the temple belongs to the caller's organisation (return 404 if not, never 403, so other tenants' IDs are not confirmed).
3. **No secrets in responses:** one `sanitizeUser()` used everywhere; `passwordHash`, `tokenVersion`, OTP hashes never leave the server.
4. **DTOs match exactly** (forbidNonWhitelisted stays on). Every endpoint has request/response DTOs and Swagger decorators.
5. **Money** is `Decimal` in the DB and is returned as a **string with 2 decimals** (`"1100.00"`) everywhere. Add a global serializer for Prisma `Decimal`. Quantities return as strings with up to 3 decimals.
6. **Time:** store timestamps in UTC. All date-only logic (attendance day, booking date, campaign start/end, "today") uses **`Asia/Kolkata`** via `APP_TIMEZONE`.
7. **Soft delete** anything with history (users, designations, temples, items, assets, halls). Hard delete only pure join rows.
8. **Transactions** for anything that changes a balance or a status with side effects (stock, pledges, approvals, bookings).
9. **Audit** every admin write listed in §11.12.
10. **Lists are always paginated:** `?page=1&pageSize=25` (max 100) → `{ items, total, page, pageSize }`. Fix the CRM's bare-array endpoints.
11. Remove all `console.log`; use Nest `Logger`.
12. Code style: keep the CRM's folder conventions (`controllers/`, `services/`, `dto/` per module), ESLint + Prettier passing.

---

## 4. Work plan (stages)

At the end of **each** stage: `npm run build` and `npm test` pass, run the app once to confirm it boots, commit with message `stage-N: <summary>`, and print a short summary of what changed and anything you decided. Then continue to the next stage.

| Stage | Do |
|---|---|
| **0. Read and report** | Read the whole repo. Confirm the inventory in §2 matches reality and note differences in `docs/DECISIONS.md`. No code changes except that file. |
| **1. Clean out and rename** | Delete everything marked Delete in §2.1. Remove dead imports and modules. **Rename the project everywhere** (§4.1). App must still build and boot (auth + organizations only). |
| **2. Schema** | Replace `prisma/schema.prisma` with the schema in §8 (copy exactly, then only add indexes or fields if a rule in this document needs them, and log them in `DECISIONS.md`). Create a fresh initial migration (the CRM data is not migrated). Add the raw SQL partial unique index for hall bookings (§8.2). Add `docker-compose.yml` with Postgres 16 for local dev, and `.env.example` (§12.6). |
| **3. Platform core** | Auth (password + OTP + `tokenVersion` + `/auth/me`), RBAC (permission catalog sync, designations, `PermissionsGuard`, cache), files, notifications outbox + worker, audit service, Decimal serializer, error codes, throttling, schedulers skeleton. |
| **4. Admin modules** | Platform organisations, org profile + org users, designations, temples (+ admins, + designations enabled, + images), staff, shifts. |
| **5. Operations modules** | Attendance (settings, QR, check-in/out, manual, leaves, nightly absent job), inventory (categories, items, movements, vendors, purchases, low-stock), assets, expenses, events. |
| **6. Community modules** | Donation categories, campaigns (temple + personal + approval + status jobs), pledges, devotees (`/me`), follows, volunteers, halls + slots + booking requests, public APIs. |
| **7. Reports and dashboards** | Temple dashboard, org summary, all reports + Excel export, audit log listing. |
| **8. Seed, tests, docs** | Seed (§13), tests (§14), `docs/API.md` + `docs/RBAC.md` + README (§15). Final check against §17. |

### 4.1 Project rename (Stage 1)

The project is now **Jain Temple Management Platform**, code name **`jain-temple-backend`**. No trace of the CRM name may remain:

| Where | Change to |
|---|---|
| Backend folder (if the code sits in a `nestjs-crm-backend/` sub-folder) | `git mv nestjs-crm-backend jain-temple-backend`, then fix every path that pointed to it (scripts, Dockerfiles, CI, docs) |
| `package.json` / `package-lock.json` `name`, `description` | `jain-temple-backend`, "Backend for the Jain Temple Management Platform" (regenerate the lock file with `npm install`) |
| Swagger `setTitle` / `setDescription` | "Jain Temple Management API" / "Phase 1: temples, staff, operations, campaigns, devotees" |
| README title and intro, `docs/*` | Temple platform wording; delete CRM docs such as `docs/user-integration.md` |
| Database names, docker-compose service / container / volume names | `jain_temple` / `jain-temple-db` / `jain-temple-pgdata` |
| Default emails, seed names, JWT issuer or app name strings | Temple names (see §13) |
| Any remaining `crm`, `realty`, `real estate`, `lead`, `property` in identifiers, comments or text | Removed or renamed |

Finish Stage 1 by running `grep -riE "crm|realty|real.?estate|lead|property|99acres" --exclude-dir=node_modules --exclude-dir=.git .` and fixing every hit that refers to the old real-estate domain (ignore generic code such as `hasOwnProperty`). Exception: the history note in `docs/DECISIONS.md` saying the project started from the CRM codebase.

---

## 5. Users and roles

### 5.1 Fixed system roles (`UserRole` enum)

| Role | Who | Login | Scope |
|---|---|---|---|
| `PLATFORM_OWNER` | The developer team (hidden from clients) | Email + password | All organisations; only `/platform/*` routes + read access for support |
| `SUPER_ADMIN` | **The client** who owns the system (trust / samaj / federation) | Email + password | Everything inside their organisation, all temples |
| `TEMPLE_ADMIN` | Head of a temple (Adhyaksh / Pramukh Trustee) | Email + password, or phone OTP if the phone is on the account | Every temple-scope permission for the temples where they are an `ADMIN` member |
| `STAFF` | Temple staff | Email + password, or phone OTP | Only the permissions of their **designation** at that temple |
| `DEVOTEE` | Public user (shraddhalu). Volunteers are devotees with a `VolunteerProfile` | Phone OTP | Their own data via `/me/*`, plus public routes |

- **Volunteer is not a separate role.** A devotee becomes a volunteer by creating a `VolunteerProfile` (self) or when a temple adds them.
- **Anyone except `PLATFORM_OWNER` can use the devotee features** (`/me/*`: follow temples, personal campaigns, pledges, hall bookings, volunteering). Create `DevoteeProfile` lazily on first use. One person = one account per organisation, keyed by phone.
- **Who can create whom:**
  - `PLATFORM_OWNER` → organisation + its first `SUPER_ADMIN`.
  - `SUPER_ADMIN` → other `SUPER_ADMIN`s, temples, `TEMPLE_ADMIN`s, designations.
  - `TEMPLE_ADMIN` (or staff with `staff.manage`) → `STAFF` for their temple, with a designation that is **enabled for that temple**.
  - `DEVOTEE` → self-signup via OTP. Temples can also create a devotee account by phone when adding a volunteer.

### 5.2 Designations (dynamic staff titles)

Staff titles such as **Mukhya Pujari, Pujari, Koshadhyaksh, Munim Saab, Bhandari, Mantri, Bhojanshala Prabandhak, Karmachari** are **rows in `designations`**, not code. The Super Admin can, at any time after go-live:

- create, rename, describe, reorder, deactivate designations;
- tick/untick which **permissions** each designation has;
- choose which designations each **temple** uses (`temple_designations`).

Changes apply **immediately** to everyone holding the designation, with no re-login (see §6.4).

---

## 6. RBAC design

### 6.1 Two layers
1. **Permissions** are defined **in code** in `src/common/permissions/permission-catalog.ts` and synced into the `permissions` table on every boot (upsert by `key`; never delete rows, mark removed ones in `description` as deprecated). They are read-only in the UI. New permissions only arrive with new features.
2. **Designations** are defined **in the database** by the Super Admin and map to permissions through `designation_permissions`.

In Phase 1 every catalog permission has `scope = TEMPLE`. `ORGANIZATION` scope exists in the enum for later. Organisation-wide admin actions are protected by `@Roles(UserRole.SUPER_ADMIN)`, not by permissions.

### 6.2 Permission catalog (Phase 1)

| Group | Key | Label |
|---|---|---|
| Temple | `temple.view` | View temple dashboard and settings |
| Temple | `temple.update` | Edit temple profile, timings and images |
| Staff | `staff.view` | View staff list and profiles |
| Staff | `staff.manage` | Add, edit, deactivate staff and assign designations |
| Staff | `shift.manage` | Create and edit shifts |
| Attendance | `attendance.mark_own` | Check in and out with the temple QR |
| Attendance | `attendance.view` | View all staff attendance |
| Attendance | `attendance.manage` | Mark or correct attendance, attendance settings, rotate QR |
| Attendance | `leave.request` | Request leave |
| Attendance | `leave.approve` | Approve or reject leave |
| Inventory | `inventory.view` | View items and stock |
| Inventory | `inventory.manage` | Manage inventory categories and items |
| Inventory | `stock.in` | Record stock in |
| Inventory | `stock.out` | Record stock out (usage, bhojanshala, damaged) |
| Inventory | `stock.adjust` | Record stock adjustments |
| Inventory | `vendor.manage` | Manage vendors |
| Inventory | `purchase.create` | Record purchases |
| Inventory | `purchase.view` | View purchases |
| Assets | `asset.view` | View asset register |
| Assets | `asset.manage` | Add and edit assets |
| Assets | `asset.verify` | Record asset verification |
| Expenses | `expense.create` | Submit expenses |
| Expenses | `expense.view` | View all expenses |
| Expenses | `expense.approve` | Approve or reject expenses |
| Events | `event.view` | View events |
| Events | `event.manage` | Create and edit events |
| Events | `event.registrations.manage` | View and manage event registrations |
| Campaigns | `campaign.view` | View campaigns and their totals |
| Campaigns | `campaign.manage` | Create and edit temple campaigns, temple donation categories |
| Campaigns | `campaign.review` | Approve or reject devotee campaigns; pause or close any campaign |
| Campaigns | `pledge.view` | View pledges including contact details |
| Campaigns | `pledge.manage` | Mark pledges reminded or cancelled |
| Halls | `hall.manage` | Manage halls and slots |
| Halls | `hall.booking.view` | View hall booking requests |
| Halls | `hall.booking.review` | Approve, reject or create hall bookings |
| Community | `volunteer.view` | View volunteers |
| Community | `volunteer.manage` | Add volunteers, approve volunteer applications |
| Community | `devotee.view` | View devotees following the temple |
| Reports | `report.view` | View reports |
| Reports | `report.export` | Export reports to Excel |
| Audit | `audit.view` | View the temple audit log |

### 6.3 Effective permissions (resolution rules)

`PermissionService.getEffective(user, templeId): Set<string>`

| User | Effective permissions for `templeId` |
|---|---|
| `PLATFORM_OWNER` | All (only used on support/read routes) |
| `SUPER_ADMIN` | All catalog permissions for **every temple in their organisation** |
| `TEMPLE_ADMIN` | All catalog permissions **if** they have an active `TempleMember` with `memberType = ADMIN` for this temple; otherwise none |
| `STAFF` | Permissions of the designation on their active `TempleMember` for this temple, **only if** the designation `isActive` **and** is enabled for this temple (`temple_designations`); otherwise none |
| `DEVOTEE` | None (devotee routes use role + ownership checks) |

Also: inactive user, inactive membership, inactive temple or non-`ACTIVE` organisation → none.

### 6.4 Guards, decorators and caching

- `@RequirePermission('expense.approve', ...)` = all listed are required. `@RequireAnyPermission(...)` = at least one.
- Temple-level routes are nested under `/temples/:templeId/...`. `PermissionsGuard` reads `templeId` from route params, checks the temple belongs to the caller's org (404 if not), resolves effective permissions, and returns **403 `PERMISSION_DENIED`** with the missing keys in `message`.
- Routes without `:templeId` in the path (`/attendance/check-in`, `/attendance/check-out`) resolve the temple from the request (the QR payload) in the service and call `PermissionService` directly with the same rules.
- `@Public()` marks unauthenticated routes. `@Roles()` stays for role-only routes.
- **Cache** effective permissions in memory keyed `userId:templeId` with a 60 s TTL. Clear the whole org's cache on the event `rbac.changed` (emit it when designation permissions, designation status, temple designations, or memberships change). This is what makes changes apply immediately.
- **Token revocation:** add `tv` (tokenVersion) to the JWT. `JwtStrategy` loads the user (cache 30 s) and rejects with 401 `TOKEN_REVOKED` if the user is inactive or deleted, `tv` is stale, or the organisation is not `ACTIVE`. Increment `tokenVersion` and revoke refresh tokens on: user deactivate, password reset, org suspend/archive, role change. This fixes the CRM suspend bug.

### 6.5 Starter designation presets (seeded with `isSystem = true`, fully editable)

Base set for every preset: `attendance.mark_own`, `leave.request`.

| Designation | Extra permissions |
|---|---|
| **Mantri** (Secretary) | `temple.view`, `staff.view`, `shift.manage`, `attendance.view`, `attendance.manage`, `leave.approve`, `event.view`, `event.manage`, `event.registrations.manage`, `campaign.view`, `campaign.manage`, `campaign.review`, `pledge.view`, `hall.booking.view`, `hall.booking.review`, `volunteer.view`, `volunteer.manage`, `devotee.view`, `report.view` |
| **Koshadhyaksh** (Treasurer) | `temple.view`, `expense.view`, `expense.approve`, `purchase.view`, `inventory.view`, `asset.view`, `campaign.view`, `pledge.view`, `pledge.manage`, `report.view`, `report.export`, `audit.view` |
| **Munim Saab** | `temple.view`, `expense.create`, `expense.view`, `purchase.create`, `purchase.view`, `vendor.manage`, `stock.in`, `stock.out`, `inventory.view`, `campaign.view`, `pledge.view`, `pledge.manage`, `event.registrations.manage`, `hall.booking.view`, `report.view` |
| **Mukhya Pujari** | `temple.view`, `staff.view`, `attendance.view`, `inventory.view`, `stock.out`, `event.view`, `asset.view` |
| **Pujari** | `inventory.view`, `stock.out` |
| **Bhandari** (store keeper) | `inventory.view`, `inventory.manage`, `stock.in`, `stock.out`, `stock.adjust`, `vendor.manage`, `purchase.create`, `purchase.view`, `asset.view` |
| **Bhojanshala Prabandhak** | `inventory.view`, `stock.out` |
| **Karmachari** (general staff) | base only |

### 6.6 Designation rules
- `PUT /designations/:id/permissions` replaces the whole set; only catalog keys allowed; audit `before` and `after`; emit `rbac.changed`.
- Deactivating a designation that active staff hold → **409 `DESIGNATION_IN_USE`** unless `?reassignTo=<designationId>` is given (then move those members in the same transaction).
- Removing a designation from a temple's enabled list while staff there hold it → **409 `DESIGNATION_IN_USE`** listing those members.
- Designations are never hard-deleted.

---

## 7. Module and folder layout

```
src/
  main.ts, app.module.ts
  prisma/
  common/
    decorators/   current-user, roles, public, require-permission
    guards/       jwt-auth, roles, permissions, throttler config
    filters/      http-exception (adds `code`)
    interceptors/ decimal-serializer
    permissions/  permission-catalog.ts, permission.service.ts, permission-sync.service.ts
    utils/        slug, money, dates (IST), geo (haversine), pagination
    errors/       error-codes.ts, AppException
  modules/
    auth/            login, otp, refresh, logout, me, jwt.strategy
    platform/        organisations (PLATFORM_OWNER)
    organization/    org profile, org users, org donation categories (SUPER_ADMIN)
    rbac/            permissions list, designations
    temples/         temples, temple admins, enabled designations, images
    staff/           temple members (staff), shifts
    attendance/      settings, QR, records, leaves, nightly job
    inventory/       categories, items, stock movements, vendors, purchases
    assets/
    expenses/
    events/
    campaigns/       campaigns, temple donation categories, approval, status jobs, pledges (admin side)
    devotees/        /me profile, follows, my campaigns, my pledges, my bookings, my volunteering
    volunteers/      temple-side volunteers + campaign applications
    halls/           halls, slots, bookings, availability
    public/          all @Public() website endpoints
    files/           upload + download (local or S3 driver)
    notifications/   outbox, providers (email, whatsapp, sms, in-app), worker, /me/notifications
    reports/         dashboards, reports, Excel export
    audit/           AuditService + /audit-logs
```

---

## 8. Database schema (Prisma)

### 8.1 Rules
- Use the schema in §8.3 **as is**. It has been validated with Prisma 5.22. Table and field names are final for Phase 1.
- Every temple-level table has `organizationId` and `templeId`; always filter by both.
- `InventoryItem.currentQuantity`, `Campaign.pledgedAmount` / `pledgeCount` are **denormalised** and may only change inside the same transaction that writes the ledger row (`StockMovement`, `Pledge`).
- `Organization.logoFileId`, `User.avatarFileId`, `Temple.coverImageFileId`, `TempleMember.idProofFileId` are plain ID columns (no Prisma relation) to avoid relation cycles. Validate in the service that the file exists, belongs to the org and has the right `purpose`.
- `DonationCategory` with `templeId = null` is an organisation-wide category. Postgres treats NULLs as distinct in unique indexes, so also check name uniqueness for org-wide categories in the service.
- Fields marked "Phase 2" (`raisedAmount`, `donorCount`, `IN_DONATION`, `FollowSource.DONATION`, `PledgeStatus.FULFILLED`) exist now but are not written in Phase 1.

### 8.2 Raw SQL to add in the initial migration
```sql
-- Only one APPROVED booking per hall + slot + date
CREATE UNIQUE INDEX hall_bookings_approved_unique
  ON hall_bookings ("hallId", "slotId", "bookingDate")
  WHERE status = 'APPROVED';
```

### 8.3 Schema
```prisma
// ============================================================================
// Jain Temple Management Platform — Phase 1 reference schema
// Stack: Prisma 5 + PostgreSQL
// Conventions: PascalCase models, camelCase fields, snake_case tables (@@map),
// UUID ids, soft-delete via isActive / isDeleted where history matters.
// Every temple-level table carries BOTH organizationId and templeId so every
// query can be tenant-scoped without joins.
// ============================================================================

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ────────────────────────────────────────────────────────────────────────────
// ENUMS
// ────────────────────────────────────────────────────────────────────────────

/// Fixed system roles. Staff titles (Pujari, Munim Saab…) are NOT roles —
/// they are Designation rows managed by the Super Admin at runtime.
enum UserRole {
  PLATFORM_OWNER // hidden: the developer team, cross-organization support
  SUPER_ADMIN // the client who owns the system (trust / samaj / federation)
  TEMPLE_ADMIN // head of a temple (Adhyaksh / Pramukh Trustee)
  STAFF // temple staff; permissions come from their Designation
  DEVOTEE // public user; volunteers are devotees with a VolunteerProfile
}

enum OrganizationStatus {
  ACTIVE
  SUSPENDED
  ARCHIVED
}

enum SubscriptionPlan {
  TRIAL
  BASIC
  PRO
  ENTERPRISE
}

enum OtpPurpose {
  LOGIN
  VERIFY_PHONE
}

/// Where a permission applies. TEMPLE permissions are checked against the
/// temple in the request; ORGANIZATION permissions against the whole org.
enum PermissionScope {
  ORGANIZATION
  TEMPLE
}

enum JainSect {
  DIGAMBAR
  SHWETAMBAR
  OTHER
}

enum TempleMemberType {
  ADMIN
  STAFF
}

enum SalaryType {
  MONTHLY
  DAILY
  HONORARY
  NONE
}

enum AttendanceStatus {
  PRESENT
  LATE
  HALF_DAY
  ABSENT
  ON_LEAVE
  HOLIDAY
}

enum AttendanceMethod {
  QR
  MANUAL
}

enum LeaveType {
  CASUAL
  SICK
  EMERGENCY
  OTHER
}

enum LeaveStatus {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
}

enum ItemUnit {
  KG
  GRAM
  LITRE
  MILLILITRE
  PIECE
  PACKET
  BOX
  BUNDLE
  OTHER
}

/// IN_DONATION is used from Phase 2 (in-kind donations) — define it now.
enum StockMovementType {
  IN_PURCHASE
  IN_DONATION
  IN_ADJUSTMENT
  OUT_USAGE
  OUT_BHOJANSHALA
  OUT_DAMAGED
  OUT_ADJUSTMENT
}

enum AssetCategory {
  SILVER
  GOLD
  BRASS_COPPER
  IDOL_ORNAMENT
  FURNITURE
  ELECTRONIC
  VEHICLE
  OTHER
}

enum AssetStatus {
  IN_USE
  IN_STORAGE
  UNDER_REPAIR
  DISPOSED
  MISSING
}

enum VerificationResult {
  FOUND
  DAMAGED
  MISSING
}

enum PaymentMode {
  CASH
  UPI
  BANK_TRANSFER
  CHEQUE
  CARD
  OTHER
}

enum ExpenseStatus {
  PENDING
  APPROVED
  REJECTED
}

enum EventType {
  FESTIVAL
  PUJA
  PRAVACHAN
  SHIBIR
  YATRA
  OTHER
}

enum EventRegistrationStatus {
  REGISTERED
  CANCELLED
  ATTENDED
}

enum CampaignType {
  TEMPLE // created by temple admin / staff with campaign.manage
  PERSONAL // requested by a devotee, needs temple approval
}

enum CampaignOccasion {
  BIRTHDAY
  ANNIVERSARY
  PUNYA_TITHI
  FESTIVAL
  GENERAL
  OTHER
}

/// DRAFT -> (TEMPLE) SCHEDULED/LIVE ; (PERSONAL) PENDING_APPROVAL -> SCHEDULED/LIVE | REJECTED
/// LIVE <-> PAUSED ; LIVE/PAUSED -> CLOSED ; creator may CANCEL before approval.
enum CampaignStatus {
  DRAFT
  PENDING_APPROVAL
  REJECTED
  SCHEDULED
  LIVE
  PAUSED
  CLOSED
  CANCELLED
}

enum PledgeStatus {
  PLEDGED
  REMINDED
  FULFILLED // set in Phase 2 when a payment is linked
  CANCELLED
}

enum VolunteerStatus {
  PENDING
  ACTIVE
  INACTIVE
  REJECTED
}

enum VolunteerApplicationStatus {
  APPLIED
  APPROVED
  REJECTED
  WITHDRAWN
}

enum FollowSource {
  FOLLOWED
  ADDED_BY_TEMPLE
  CAMPAIGN
  BOOKING
  EVENT
  VOLUNTEER
  DONATION // Phase 2
}

enum HallType {
  HALL
  ROOM
  DINING_HALL
  OPEN_AREA
  OTHER
}

enum HallBookingStatus {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
  COMPLETED
}

enum FilePurpose {
  TEMPLE_IMAGE
  CAMPAIGN_IMAGE
  EVENT_IMAGE
  HALL_IMAGE
  ASSET_PHOTO
  EXPENSE_BILL
  PURCHASE_BILL
  ID_PROOF
  AVATAR
  ORG_LOGO
  OTHER
}

enum NotificationChannel {
  EMAIL
  WHATSAPP
  SMS
  IN_APP
}

enum NotificationStatus {
  PENDING
  SENT
  FAILED
}

// ────────────────────────────────────────────────────────────────────────────
// TENANCY, USERS, AUTH
// ────────────────────────────────────────────────────────────────────────────

/// The client that owns the system (trust / samaj / federation).
/// Kept multi-tenant so the platform can be sold to more clients later.
model Organization {
  id                 String             @id @default(uuid())
  name               String
  slug               String             @unique
  legalName          String?
  registrationNumber String?
  panNumber          String?
  eightyGNumber      String? // 80G registration, printed on receipts in Phase 2
  twelveANumber      String?
  contactEmail       String
  contactPhone       String?
  addressLine        String?
  city               String?
  state              String?
  pincode            String?
  logoFileId         String?
  status             OrganizationStatus @default(ACTIVE)
  plan               SubscriptionPlan   @default(TRIAL)
  maxTemples         Int                @default(5)
  maxStaff           Int                @default(100)
  suspendedAt        DateTime?
  suspendedReason    String?
  isDemo             Boolean            @default(false)
  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt

  users              User[]
  temples            Temple[]
  designations       Designation[]
  donationCategories DonationCategory[]
  campaigns          Campaign[]
  pledges            Pledge[]
  hallBookings       HallBooking[]
  files              FileAsset[]
  notifications      Notification[]
  auditLogs          AuditLog[]
  otpCodes           OtpCode[]
  templeMembers      TempleMember[]

  @@map("organizations")
}

model User {
  id             String    @id @default(uuid())
  organizationId String? // null only for PLATFORM_OWNER
  role           UserRole
  email          String? // required for SUPER_ADMIN / TEMPLE_ADMIN / STAFF
  phone          String? // E.164, required for DEVOTEE (OTP login)
  phoneVerified  Boolean   @default(false)
  passwordHash   String? // null for OTP-only users (devotees)
  firstName      String
  lastName       String?
  avatarFileId   String?
  isActive       Boolean   @default(true)
  isDeleted      Boolean   @default(false)
  deletedAt      DateTime?
  /// Incremented on deactivate / suspend / role or permission change.
  /// JWT carries it; JwtStrategy rejects tokens whose version is stale.
  tokenVersion   Int       @default(0)
  lastLoginAt    DateTime?
  createdById    String?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  organization Organization? @relation(fields: [organizationId], references: [id])
  createdBy    User?         @relation("UserCreatedBy", fields: [createdById], references: [id])
  createdUsers User[]        @relation("UserCreatedBy")

  refreshTokens    RefreshToken[]
  templeMembership TempleMember[]
  devoteeProfile   DevoteeProfile?
  volunteerProfile VolunteerProfile?
  follows          TempleFollow[]

  attendanceMarked     AttendanceRecord[] @relation("AttendanceMarkedBy")
  leavesReviewed       LeaveRequest[]     @relation("LeaveReviewedBy")
  stockMovements       StockMovement[]    @relation("StockPerformedBy")
  purchasesCreated     Purchase[]         @relation("PurchaseCreatedBy")
  assetVerifications   AssetVerification[] @relation("AssetVerifiedBy")
  expensesCreated      Expense[]          @relation("ExpenseCreatedBy")
  expensesReviewed     Expense[]          @relation("ExpenseReviewedBy")
  eventsCreated        Event[]            @relation("EventCreatedBy")
  eventRegistrations   EventRegistration[]
  campaignsCreated     Campaign[]         @relation("CampaignCreatedBy")
  campaignsReviewed    Campaign[]         @relation("CampaignReviewedBy")
  campaignStatusEvents CampaignStatusHistory[]
  pledges              Pledge[]
  bookingsRequested    HallBooking[]      @relation("BookingRequestedBy")
  bookingsReviewed     HallBooking[]      @relation("BookingReviewedBy")
  volunteerAdds        TempleVolunteer[]  @relation("VolunteerAddedBy")
  volunteerAppReviews  CampaignVolunteer[] @relation("VolunteerAppReviewedBy")
  filesUploaded        FileAsset[]
  notifications        Notification[]
  auditLogs            AuditLog[]

  @@unique([organizationId, email])
  @@unique([organizationId, phone])
  @@index([organizationId, role])
  @@map("users")
}

model RefreshToken {
  id        String   @id @default(uuid())
  userId    String
  tokenHash String   @unique // SHA-256 of the opaque token (rotation, single-use)
  expiresAt DateTime
  revoked   Boolean  @default(false)
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@map("refresh_tokens")
}

model OtpCode {
  id             String     @id @default(uuid())
  organizationId String
  phone          String
  codeHash       String // SHA-256 of the 6-digit code, never store the code
  purpose        OtpPurpose @default(LOGIN)
  attempts       Int        @default(0)
  expiresAt      DateTime
  consumedAt     DateTime?
  createdAt      DateTime   @default(now())

  organization Organization @relation(fields: [organizationId], references: [id])

  @@index([organizationId, phone, purpose])
  @@map("otp_codes")
}

// ────────────────────────────────────────────────────────────────────────────
// RBAC: PERMISSIONS (code-defined) + DESIGNATIONS (DB-defined by Super Admin)
// ────────────────────────────────────────────────────────────────────────────

/// Seeded/synced from src/common/permissions/permission-catalog.ts on boot.
/// Read-only in the UI: new permissions only arrive with new features.
model Permission {
  id          String          @id @default(uuid())
  key         String          @unique // e.g. "stock.in"
  label       String // "Record stock in"
  group       String // "Inventory"
  description String?
  scope       PermissionScope @default(TEMPLE)
  createdAt   DateTime        @default(now())

  designations DesignationPermission[]

  @@map("permissions")
}

/// Staff titles managed by the Super Admin at runtime:
/// Mukhya Pujari, Pujari, Koshadhyaksh, Munim Saab, Bhandari, Mantri…
model Designation {
  id             String   @id @default(uuid())
  organizationId String
  name           String
  slug           String
  description    String?
  isSystem       Boolean  @default(false) // starter presets; still editable, never hard-deleted
  isActive       Boolean  @default(true)
  sortOrder      Int      @default(0)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization            @relation(fields: [organizationId], references: [id])
  permissions  DesignationPermission[]
  temples      TempleDesignation[]
  members      TempleMember[]

  @@unique([organizationId, slug])
  @@unique([organizationId, name])
  @@map("designations")
}

model DesignationPermission {
  designationId String
  permissionId  String
  grantedAt     DateTime @default(now())

  designation Designation @relation(fields: [designationId], references: [id], onDelete: Cascade)
  permission  Permission  @relation(fields: [permissionId], references: [id], onDelete: Cascade)

  @@id([designationId, permissionId])
  @@map("designation_permissions")
}

// ────────────────────────────────────────────────────────────────────────────
// TEMPLES & MEMBERSHIP
// ────────────────────────────────────────────────────────────────────────────

model Temple {
  id               String   @id @default(uuid())
  organizationId   String
  name             String
  slug             String
  sect             JainSect @default(OTHER)
  mulnayakBhagwan  String?
  description      String?
  trustName        String?
  addressLine      String?
  city             String?
  state            String?
  pincode          String?
  latitude         Float?
  longitude        Float?
  mapUrl           String?
  phone            String?
  email            String?
  /// e.g. [{ "label": "Morning darshan", "from": "05:30", "to": "12:00" }]
  darshanTimings   Json?
  coverImageFileId String?
  isPublished      Boolean  @default(false) // visible on the public website
  /// Devotees may request personal campaigns for this temple (default on)
  allowPersonalCampaigns Boolean @default(true)
  isActive         Boolean  @default(true)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  organization        Organization        @relation(fields: [organizationId], references: [id])
  images              TempleImage[]
  designations        TempleDesignation[]
  members             TempleMember[]
  attendanceSetting   AttendanceSetting?
  shifts              Shift[]
  attendanceRecords   AttendanceRecord[]
  leaveRequests       LeaveRequest[]
  inventoryCategories InventoryCategory[]
  inventoryItems      InventoryItem[]
  vendors             Vendor[]
  purchases           Purchase[]
  stockMovements      StockMovement[]
  assets              Asset[]
  expenseCategories   ExpenseCategory[]
  expenses            Expense[]
  events              Event[]
  donationCategories  DonationCategory[]
  campaigns           Campaign[]
  pledges             Pledge[]
  followers           TempleFollow[]
  volunteers          TempleVolunteer[]
  halls               Hall[]
  hallBookings        HallBooking[]
  files               FileAsset[]
  auditLogs           AuditLog[]

  @@unique([organizationId, slug])
  @@index([organizationId, isPublished])
  @@index([city])
  @@map("temples")
}

model TempleImage {
  id        String   @id @default(uuid())
  templeId  String
  fileId    String
  caption   String?
  sortOrder Int      @default(0)
  createdAt DateTime @default(now())

  temple Temple    @relation(fields: [templeId], references: [id], onDelete: Cascade)
  file   FileAsset @relation(fields: [fileId], references: [id])

  @@map("temple_images")
}

/// Which designations a temple uses (set by the Super Admin).
model TempleDesignation {
  templeId      String
  designationId String
  enabledAt     DateTime @default(now())

  temple      Temple      @relation(fields: [templeId], references: [id], onDelete: Cascade)
  designation Designation @relation(fields: [designationId], references: [id], onDelete: Cascade)

  @@id([templeId, designationId])
  @@map("temple_designations")
}

/// Links a user to a temple as ADMIN (Temple Admin) or STAFF (with a designation).
/// A temple may have more than one ADMIN (e.g. committee) — the API allows it.
model TempleMember {
  id               String           @id @default(uuid())
  organizationId   String
  templeId         String
  userId           String
  memberType       TempleMemberType
  designationId    String? // required when memberType = STAFF
  employeeCode     String?
  joinedOn         DateTime?        @db.Date
  salaryType       SalaryType       @default(NONE)
  salaryAmount     Decimal?         @db.Decimal(12, 2)
  defaultShiftId   String?
  idProofType      String? // "AADHAAR" | "PAN" | "VOTER_ID"… label only
  idProofFileId    String? // file only; do NOT store ID numbers
  emergencyContact String?
  isActive         Boolean          @default(true)
  createdAt        DateTime         @default(now())
  updatedAt        DateTime         @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])
  temple       Temple       @relation(fields: [templeId], references: [id])
  user         User         @relation(fields: [userId], references: [id])
  designation  Designation? @relation(fields: [designationId], references: [id])
  defaultShift Shift?       @relation(fields: [defaultShiftId], references: [id])

  attendanceRecords AttendanceRecord[]
  leaveRequests     LeaveRequest[]
  custodianOf       Asset[]

  @@unique([templeId, userId])
  @@index([organizationId, templeId, memberType])
  @@map("temple_members")
}

// ────────────────────────────────────────────────────────────────────────────
// ATTENDANCE
// ────────────────────────────────────────────────────────────────────────────

model AttendanceSetting {
  templeId          String    @id
  qrToken           String    @unique @default(uuid()) // printed as QR at the temple; rotate to invalidate
  qrRotatedAt       DateTime?
  geoFenceEnabled   Boolean   @default(false)
  geoFenceRadiusM   Int       @default(200)
  lateAfterMinutes  Int       @default(15)
  halfDayAfterHours Float     @default(4)
  updatedAt         DateTime  @updatedAt

  temple Temple @relation(fields: [templeId], references: [id], onDelete: Cascade)

  @@map("attendance_settings")
}

model Shift {
  id        String   @id @default(uuid())
  templeId  String
  name      String // "Morning", "Evening"
  startTime String // "HH:mm" 24h, temple local time (Asia/Kolkata)
  endTime   String
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())

  temple  Temple         @relation(fields: [templeId], references: [id])
  members TempleMember[]

  @@unique([templeId, name])
  @@map("shifts")
}

model AttendanceRecord {
  id             String           @id @default(uuid())
  organizationId String
  templeId       String
  templeMemberId String
  date           DateTime         @db.Date
  checkInAt      DateTime?
  checkOutAt     DateTime?
  method         AttendanceMethod @default(QR)
  checkInLat     Float?
  checkInLng     Float?
  status         AttendanceStatus @default(PRESENT)
  markedById     String? // set for MANUAL entries
  note           String?
  createdAt      DateTime         @default(now())
  updatedAt      DateTime         @updatedAt

  temple   Temple       @relation(fields: [templeId], references: [id])
  member   TempleMember @relation(fields: [templeMemberId], references: [id])
  markedBy User?        @relation("AttendanceMarkedBy", fields: [markedById], references: [id])

  @@unique([templeMemberId, date])
  @@index([templeId, date])
  @@map("attendance_records")
}

model LeaveRequest {
  id             String      @id @default(uuid())
  organizationId String
  templeId       String
  templeMemberId String
  fromDate       DateTime    @db.Date
  toDate         DateTime    @db.Date
  type           LeaveType   @default(CASUAL)
  reason         String?
  status         LeaveStatus @default(PENDING)
  reviewedById   String?
  reviewedAt     DateTime?
  reviewNote     String?
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt

  temple     Temple       @relation(fields: [templeId], references: [id])
  member     TempleMember @relation(fields: [templeMemberId], references: [id])
  reviewedBy User?        @relation("LeaveReviewedBy", fields: [reviewedById], references: [id])

  @@index([templeId, status])
  @@map("leave_requests")
}

// ────────────────────────────────────────────────────────────────────────────
// INVENTORY
// ────────────────────────────────────────────────────────────────────────────

model InventoryCategory {
  id        String   @id @default(uuid())
  templeId  String
  name      String // Pooja Samagri, Bhojanshala Ration, Utensils…
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())

  temple Temple          @relation(fields: [templeId], references: [id])
  items  InventoryItem[]

  @@unique([templeId, name])
  @@map("inventory_categories")
}

model InventoryItem {
  id              String   @id @default(uuid())
  organizationId  String
  templeId        String
  categoryId      String
  name            String // Kesar, Chandan, Ghee, Dhoop…
  sku             String?
  unit            ItemUnit
  /// Denormalised running balance; ONLY changed inside the same transaction
  /// that inserts a StockMovement.
  currentQuantity Decimal  @default(0) @db.Decimal(14, 3)
  reorderLevel    Decimal? @db.Decimal(14, 3)
  isActive        Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  temple         Temple            @relation(fields: [templeId], references: [id])
  category       InventoryCategory @relation(fields: [categoryId], references: [id])
  movements      StockMovement[]
  purchaseItems  PurchaseItem[]

  @@unique([templeId, name])
  @@map("inventory_items")
}

model Vendor {
  id            String   @id @default(uuid())
  templeId      String
  name          String
  contactPerson String?
  phone         String?
  email         String?
  gstNumber     String?
  address       String?
  isActive      Boolean  @default(true)
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  temple    Temple     @relation(fields: [templeId], references: [id])
  purchases Purchase[]

  @@unique([templeId, name])
  @@map("vendors")
}

model Purchase {
  id             String      @id @default(uuid())
  organizationId String
  templeId       String
  vendorId       String?
  purchaseDate   DateTime    @db.Date
  billNumber     String?
  totalAmount    Decimal     @db.Decimal(14, 2)
  paymentMode    PaymentMode @default(CASH)
  billFileId     String?
  notes          String?
  createdById    String
  createdAt      DateTime    @default(now())

  temple    Temple          @relation(fields: [templeId], references: [id])
  vendor    Vendor?         @relation(fields: [vendorId], references: [id])
  billFile  FileAsset?      @relation("PurchaseBill", fields: [billFileId], references: [id])
  createdBy User            @relation("PurchaseCreatedBy", fields: [createdById], references: [id])
  items     PurchaseItem[]
  movements StockMovement[]

  @@index([templeId, purchaseDate])
  @@map("purchases")
}

model PurchaseItem {
  id         String  @id @default(uuid())
  purchaseId String
  itemId     String
  quantity   Decimal @db.Decimal(14, 3)
  unitPrice  Decimal @db.Decimal(14, 2)
  amount     Decimal @db.Decimal(14, 2)

  purchase Purchase      @relation(fields: [purchaseId], references: [id], onDelete: Cascade)
  item     InventoryItem @relation(fields: [itemId], references: [id])

  @@map("purchase_items")
}

/// Append-only ledger. Never update or delete rows; correct with *_ADJUSTMENT.
model StockMovement {
  id             String            @id @default(uuid())
  organizationId String
  templeId       String
  itemId         String
  type           StockMovementType
  quantity       Decimal           @db.Decimal(14, 3) // always positive; direction from type
  balanceAfter   Decimal           @db.Decimal(14, 3)
  purchaseId     String?
  note           String?
  performedById  String
  createdAt      DateTime          @default(now())

  temple      Temple        @relation(fields: [templeId], references: [id])
  item        InventoryItem @relation(fields: [itemId], references: [id])
  purchase    Purchase?     @relation(fields: [purchaseId], references: [id])
  performedBy User          @relation("StockPerformedBy", fields: [performedById], references: [id])

  @@index([templeId, itemId, createdAt])
  @@map("stock_movements")
}

// ────────────────────────────────────────────────────────────────────────────
// ASSETS
// ────────────────────────────────────────────────────────────────────────────

model Asset {
  id                String        @id @default(uuid())
  organizationId    String
  templeId          String
  assetCode         String // printed tag, unique per temple
  name              String
  category          AssetCategory
  description       String?
  weightGrams       Decimal?      @db.Decimal(12, 3)
  estimatedValue    Decimal?      @db.Decimal(14, 2)
  acquiredOn        DateTime?     @db.Date
  acquiredFrom      String? // "Purchase", "Donated by …"
  custodianMemberId String?
  location          String?
  status            AssetStatus   @default(IN_USE)
  isActive          Boolean       @default(true)
  createdAt         DateTime      @default(now())
  updatedAt         DateTime      @updatedAt

  temple        Temple              @relation(fields: [templeId], references: [id])
  custodian     TempleMember?       @relation(fields: [custodianMemberId], references: [id])
  photos        AssetPhoto[]
  verifications AssetVerification[]

  @@unique([templeId, assetCode])
  @@map("assets")
}

model AssetPhoto {
  id        String   @id @default(uuid())
  assetId   String
  fileId    String
  createdAt DateTime @default(now())

  asset Asset     @relation(fields: [assetId], references: [id], onDelete: Cascade)
  file  FileAsset @relation(fields: [fileId], references: [id])

  @@map("asset_photos")
}

model AssetVerification {
  id           String             @id @default(uuid())
  assetId      String
  result       VerificationResult
  note         String?
  verifiedById String
  verifiedAt   DateTime           @default(now())

  asset      Asset @relation(fields: [assetId], references: [id])
  verifiedBy User  @relation("AssetVerifiedBy", fields: [verifiedById], references: [id])

  @@map("asset_verifications")
}

// ────────────────────────────────────────────────────────────────────────────
// EXPENSES
// ────────────────────────────────────────────────────────────────────────────

model ExpenseCategory {
  id        String   @id @default(uuid())
  templeId  String
  name      String // Electricity, Salaries, Maintenance, Pooja Samagri…
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())

  temple   Temple    @relation(fields: [templeId], references: [id])
  expenses Expense[]

  @@unique([templeId, name])
  @@map("expense_categories")
}

model Expense {
  id             String        @id @default(uuid())
  organizationId String
  templeId       String
  categoryId     String
  amount         Decimal       @db.Decimal(14, 2)
  expenseDate    DateTime      @db.Date
  paidTo         String?
  paymentMode    PaymentMode   @default(CASH)
  description    String?
  billFileId     String?
  status         ExpenseStatus @default(PENDING)
  createdById    String
  reviewedById   String?
  reviewedAt     DateTime?
  reviewNote     String?
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  temple     Temple          @relation(fields: [templeId], references: [id])
  category   ExpenseCategory @relation(fields: [categoryId], references: [id])
  billFile   FileAsset?      @relation("ExpenseBill", fields: [billFileId], references: [id])
  createdBy  User            @relation("ExpenseCreatedBy", fields: [createdById], references: [id])
  reviewedBy User?           @relation("ExpenseReviewedBy", fields: [reviewedById], references: [id])

  @@index([templeId, status, expenseDate])
  @@map("expenses")
}

// ────────────────────────────────────────────────────────────────────────────
// EVENTS
// ────────────────────────────────────────────────────────────────────────────

model Event {
  id                  String    @id @default(uuid())
  organizationId      String
  templeId            String
  title               String
  slug                String
  description         String?
  type                EventType @default(FESTIVAL)
  startsAt            DateTime
  endsAt              DateTime?
  venue               String?
  coverImageFileId    String?
  registrationEnabled Boolean   @default(false)
  maxRegistrations    Int?
  isPublished         Boolean   @default(false)
  createdById         String
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  temple        Temple              @relation(fields: [templeId], references: [id])
  coverImage    FileAsset?          @relation("EventCover", fields: [coverImageFileId], references: [id])
  createdBy     User                @relation("EventCreatedBy", fields: [createdById], references: [id])
  registrations EventRegistration[]

  @@unique([templeId, slug])
  @@index([templeId, startsAt])
  @@map("events")
}

model EventRegistration {
  id          String                  @id @default(uuid())
  eventId     String
  userId      String? // set when a logged-in devotee registers
  name        String
  phone       String
  attendees   Int                     @default(1)
  asVolunteer Boolean                 @default(false)
  status      EventRegistrationStatus @default(REGISTERED)
  createdAt   DateTime                @default(now())

  event Event @relation(fields: [eventId], references: [id], onDelete: Cascade)
  user  User? @relation(fields: [userId], references: [id])

  @@unique([eventId, phone])
  @@map("event_registrations")
}

// ────────────────────────────────────────────────────────────────────────────
// CAMPAIGNS & PLEDGES  (donation payments arrive in Phase 2)
// ────────────────────────────────────────────────────────────────────────────

/// templeId null = organisation-wide default category (Jirnoddhar, Jeev Daya…)
model DonationCategory {
  id             String   @id @default(uuid())
  organizationId String
  templeId       String?
  name           String
  description    String?
  isActive       Boolean  @default(true)
  sortOrder      Int      @default(0)
  createdAt      DateTime @default(now())

  organization Organization @relation(fields: [organizationId], references: [id])
  temple       Temple?      @relation(fields: [templeId], references: [id])
  campaigns    Campaign[]

  @@unique([organizationId, templeId, name])
  @@map("donation_categories")
}

model Campaign {
  id               String            @id @default(uuid())
  organizationId   String
  templeId         String
  type             CampaignType
  occasion         CampaignOccasion  @default(GENERAL)
  title            String
  slug             String
  story            String
  categoryId       String?
  goalAmount       Decimal?          @db.Decimal(14, 2)
  /// e.g. [501, 1100, 2100, 5100]
  suggestedAmounts Json?
  startDate        DateTime          @db.Date
  endDate          DateTime?         @db.Date
  coverImageFileId String?
  status           CampaignStatus    @default(DRAFT)
  allowAnonymous   Boolean           @default(true)
  showDonorWall    Boolean           @default(true)
  isFeatured       Boolean           @default(false)
  createdById      String
  reviewedById     String?
  reviewedAt       DateTime?
  rejectionReason  String?
  /// Denormalised totals, updated in the same transaction as the pledge / donation.
  pledgedAmount    Decimal           @default(0) @db.Decimal(14, 2)
  pledgeCount      Int               @default(0)
  raisedAmount     Decimal           @default(0) @db.Decimal(14, 2) // Phase 2
  donorCount       Int               @default(0) // Phase 2
  createdAt        DateTime          @default(now())
  updatedAt        DateTime          @updatedAt

  organization  Organization            @relation(fields: [organizationId], references: [id])
  temple        Temple                  @relation(fields: [templeId], references: [id])
  category      DonationCategory?       @relation(fields: [categoryId], references: [id])
  coverImage    FileAsset?              @relation("CampaignCover", fields: [coverImageFileId], references: [id])
  createdBy     User                    @relation("CampaignCreatedBy", fields: [createdById], references: [id])
  reviewedBy    User?                   @relation("CampaignReviewedBy", fields: [reviewedById], references: [id])
  images        CampaignImage[]
  statusHistory CampaignStatusHistory[]
  pledges       Pledge[]
  volunteers    CampaignVolunteer[]
  hallBookings  HallBooking[]

  @@unique([templeId, slug])
  @@index([organizationId, status])
  @@index([templeId, type, status])
  @@index([createdById])
  @@map("campaigns")
}

model CampaignImage {
  id         String @id @default(uuid())
  campaignId String
  fileId     String
  sortOrder  Int    @default(0)

  campaign Campaign  @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  file     FileAsset @relation(fields: [fileId], references: [id])

  @@map("campaign_images")
}

/// Timeline of a campaign (submitted, approved, rejected, paused…).
model CampaignStatusHistory {
  id          String          @id @default(uuid())
  campaignId  String
  fromStatus  CampaignStatus?
  toStatus    CampaignStatus
  note        String?
  changedById String?
  createdAt   DateTime        @default(now())

  campaign  Campaign @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  changedBy User?    @relation(fields: [changedById], references: [id])

  @@index([campaignId, createdAt])
  @@map("campaign_status_history")
}

/// Phase 1 "Pledge support": intent to give. Phase 2 links a payment and sets FULFILLED.
model Pledge {
  id             String       @id @default(uuid())
  organizationId String
  templeId       String
  campaignId     String
  userId         String? // logged-in devotee, else guest
  name           String
  phone          String
  email          String?
  amount         Decimal      @db.Decimal(14, 2)
  message        String?
  isAnonymous    Boolean      @default(false)
  status         PledgeStatus @default(PLEDGED)
  remindedAt     DateTime?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id])
  temple       Temple       @relation(fields: [templeId], references: [id])
  campaign     Campaign     @relation(fields: [campaignId], references: [id])
  user         User?        @relation(fields: [userId], references: [id])

  @@index([campaignId, status])
  @@index([phone])
  @@map("pledges")
}

// ────────────────────────────────────────────────────────────────────────────
// DEVOTEES & VOLUNTEERS
// ────────────────────────────────────────────────────────────────────────────

model DevoteeProfile {
  userId             String    @id
  city               String?
  addressLine        String?
  dateOfBirth        DateTime? @db.Date
  anniversaryDate    DateTime? @db.Date
  preferredLanguage  String?   @default("hi")
  whatsappOptIn      Boolean   @default(false)
  emailOptIn         Boolean   @default(false)
  termsAcceptedAt    DateTime? // consent captured at signup (DPDP)
  createdAt          DateTime  @default(now())
  updatedAt          DateTime  @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("devotee_profiles")
}

/// "My Temples" for a devotee.
model TempleFollow {
  userId    String
  templeId  String
  source    FollowSource @default(FOLLOWED)
  createdAt DateTime     @default(now())

  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  temple Temple @relation(fields: [templeId], references: [id], onDelete: Cascade)

  @@id([userId, templeId])
  @@index([templeId])
  @@map("temple_follows")
}

/// A devotee who has opted in to volunteer (seva).
model VolunteerProfile {
  userId       String   @id
  skills       String[] // "Crowd management", "Cooking", "Photography"…
  availability String? // free text: "Weekends", "Evenings"
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  user         User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  temples      TempleVolunteer[]
  applications CampaignVolunteer[]

  @@map("volunteer_profiles")
}

/// Volunteer registered with a temple (self-applied or added by the temple).
model TempleVolunteer {
  id                 String          @id @default(uuid())
  templeId           String
  volunteerProfileId String
  status             VolunteerStatus @default(PENDING)
  addedById          String? // set when the temple added them
  joinedAt           DateTime?
  createdAt          DateTime        @default(now())
  updatedAt          DateTime        @updatedAt

  temple    Temple           @relation(fields: [templeId], references: [id])
  volunteer VolunteerProfile @relation(fields: [volunteerProfileId], references: [userId])
  addedBy   User?            @relation("VolunteerAddedBy", fields: [addedById], references: [id])

  @@unique([templeId, volunteerProfileId])
  @@map("temple_volunteers")
}

/// Volunteer signs up to help with a campaign.
model CampaignVolunteer {
  id                 String                     @id @default(uuid())
  campaignId         String
  volunteerProfileId String
  roleNote           String?
  status             VolunteerApplicationStatus @default(APPLIED)
  reviewedById       String?
  reviewedAt         DateTime?
  createdAt          DateTime                   @default(now())

  campaign   Campaign         @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  volunteer  VolunteerProfile @relation(fields: [volunteerProfileId], references: [userId])
  reviewedBy User?            @relation("VolunteerAppReviewedBy", fields: [reviewedById], references: [id])

  @@unique([campaignId, volunteerProfileId])
  @@map("campaign_volunteers")
}

// ────────────────────────────────────────────────────────────────────────────
// HALLS & BOOKING REQUESTS  (payment for bookings arrives in Phase 2)
// ────────────────────────────────────────────────────────────────────────────

model Hall {
  id                String   @id @default(uuid())
  templeId          String
  name              String
  type              HallType @default(HALL)
  capacity          Int?
  description       String?
  amenities         String[]
  suggestedDonation Decimal? @db.Decimal(14, 2)
  coverImageFileId  String?
  isBookable        Boolean  @default(true)
  isActive          Boolean  @default(true)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  temple     Temple        @relation(fields: [templeId], references: [id])
  coverImage FileAsset?    @relation("HallCover", fields: [coverImageFileId], references: [id])
  slots      HallSlot[]
  bookings   HallBooking[]

  @@unique([templeId, name])
  @@map("halls")
}

/// Bookable slots per hall: Morning 08:00–13:00, Evening 16:00–21:00, Full day…
model HallSlot {
  id        String  @id @default(uuid())
  hallId    String
  name      String
  startTime String // "HH:mm"
  endTime   String
  isActive  Boolean @default(true)

  hall     Hall          @relation(fields: [hallId], references: [id], onDelete: Cascade)
  bookings HallBooking[]

  @@unique([hallId, name])
  @@map("hall_slots")
}

/// Conflict rule: at most ONE APPROVED booking per (hallId, slotId, bookingDate).
/// Enforced in the service inside a transaction AND by a partial unique index
/// added in a raw SQL migration:
///   CREATE UNIQUE INDEX hall_bookings_approved_unique
///   ON hall_bookings ("hallId", "slotId", "bookingDate") WHERE status = 'APPROVED';
model HallBooking {
  id                    String            @id @default(uuid())
  organizationId        String
  templeId              String
  hallId                String
  slotId                String
  bookingDate           DateTime          @db.Date
  occasion              CampaignOccasion  @default(OTHER)
  purpose               String?
  guestCount            Int?
  requestedById         String
  contactName           String
  contactPhone          String
  offeredDonationAmount Decimal?          @db.Decimal(14, 2)
  linkedCampaignId      String? // optional personal campaign for the same occasion
  status                HallBookingStatus @default(PENDING)
  reviewedById          String?
  reviewedAt            DateTime?
  reviewNote            String?
  createdAt             DateTime          @default(now())
  updatedAt             DateTime          @updatedAt

  organization   Organization @relation(fields: [organizationId], references: [id])
  temple         Temple       @relation(fields: [templeId], references: [id])
  hall           Hall         @relation(fields: [hallId], references: [id])
  slot           HallSlot     @relation(fields: [slotId], references: [id])
  requestedBy    User         @relation("BookingRequestedBy", fields: [requestedById], references: [id])
  reviewedBy     User?        @relation("BookingReviewedBy", fields: [reviewedById], references: [id])
  linkedCampaign Campaign?    @relation(fields: [linkedCampaignId], references: [id])

  @@index([hallId, bookingDate, status])
  @@index([templeId, status])
  @@index([requestedById])
  @@map("hall_bookings")
}

// ────────────────────────────────────────────────────────────────────────────
// FILES, NOTIFICATIONS, AUDIT
// ────────────────────────────────────────────────────────────────────────────

model FileAsset {
  id             String      @id @default(uuid())
  organizationId String
  templeId       String?
  uploadedById   String
  purpose        FilePurpose
  storageKey     String      @unique // path in local disk / S3 bucket
  url            String
  mimeType       String
  sizeBytes      Int
  isPublic       Boolean     @default(false) // public = temple/campaign/event/hall images
  createdAt      DateTime    @default(now())

  organization Organization @relation(fields: [organizationId], references: [id])
  temple       Temple?      @relation(fields: [templeId], references: [id])
  uploadedBy   User         @relation(fields: [uploadedById], references: [id])

  templeImages   TempleImage[]
  assetPhotos    AssetPhoto[]
  campaignImages CampaignImage[]
  campaignCovers Campaign[]      @relation("CampaignCover")
  eventCovers    Event[]         @relation("EventCover")
  hallCovers     Hall[]          @relation("HallCover")
  expenseBills   Expense[]       @relation("ExpenseBill")
  purchaseBills  Purchase[]      @relation("PurchaseBill")

  @@index([organizationId, purpose])
  @@map("file_assets")
}

/// Outbox: services insert rows; a scheduled worker sends them.
model Notification {
  id             String              @id @default(uuid())
  organizationId String
  userId         String? // recipient user (also drives IN_APP inbox)
  channel        NotificationChannel
  templateKey    String // "campaign.approved", "booking.rejected"…
  toAddress      String? // email / phone for EMAIL, WHATSAPP, SMS
  title          String?
  body           String?
  payload        Json?
  status         NotificationStatus  @default(PENDING)
  attempts       Int                 @default(0)
  lastError      String?
  sentAt         DateTime?
  readAt         DateTime?
  createdAt      DateTime            @default(now())

  organization Organization @relation(fields: [organizationId], references: [id])
  user         User?        @relation(fields: [userId], references: [id])

  @@index([status, createdAt])
  @@index([userId, channel, readAt])
  @@map("notifications")
}

/// Single audit trail (replaces the CRM's UserAuditLog + OrganizationAuditLog).
model AuditLog {
  id             String   @id @default(uuid())
  organizationId String?
  templeId       String?
  actorId        String?
  action         String // "designation.permissions.updated", "campaign.approved"…
  entityType     String // "Designation", "Campaign"…
  entityId       String?
  before         Json?
  after          Json?
  ip             String?
  createdAt      DateTime @default(now())

  organization Organization? @relation(fields: [organizationId], references: [id])
  temple       Temple?       @relation(fields: [templeId], references: [id])
  actor        User?         @relation(fields: [actorId], references: [id])

  @@index([organizationId, createdAt])
  @@index([entityType, entityId])
  @@map("audit_logs")
}
```

---

## 9. Authentication

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/auth/login` | Public | Body `{ email, password, orgSlug? }`. If the email exists in more than one org and no `orgSlug` → 400 `ORG_REQUIRED`. Inactive user, wrong password → 401 `INVALID_CREDENTIALS` (same message). Updates `lastLoginAt`. |
| POST | `/auth/otp/request` | Public, throttled | Body `{ orgSlug, phone }` (E.164). 6-digit code, SHA-256 hashed, expires in 5 min. Limits: 3 per phone per 10 min, 10 per IP per hour. Sends via SMS/WhatsApp provider. If `OTP_DEV_MODE=true` also returns `devCode` in the response. |
| POST | `/auth/otp/verify` | Public, throttled | Body `{ orgSlug, phone, code, firstName?, lastName?, acceptTerms? }`. Max 5 attempts → 429 `OTP_TOO_MANY_ATTEMPTS`. If no user exists for the phone → create `DEVOTEE` (requires `firstName` and `acceptTerms: true`, sets `termsAcceptedAt`). If the phone belongs to an existing STAFF / TEMPLE_ADMIN / DEVOTEE → log them in. Sets `phoneVerified`. Returns the same shape as login. |
| POST | `/auth/refresh` | Public | Same as CRM (rotation). Also checks `isActive` and org status. |
| POST | `/auth/logout` | Public | Same as CRM. |
| POST | `/auth/change-password` | Any logged-in user with a password | `{ currentPassword, newPassword }` (min 8). Increments `tokenVersion`, revokes refresh tokens, returns new tokens. |
| GET | `/auth/me` | Any logged-in user | `{ user, organization: { id, name, slug }, memberships: [{ templeId, templeName, templeSlug, memberType, designation: { id, name } \| null, permissions: string[] }], isVolunteer, followingCount }`. The frontend builds menus from `permissions`. |

JWT access payload: `{ sub, role, organizationId, tv }`.

---

## 10. API reference (Phase 1)

Conventions: all paths are relative to the API root. "Perm" = `@RequirePermission` on the temple in the path. All list endpoints accept `page`, `pageSize` and return the paginated shape. All write endpoints are audited unless noted.

### 10.1 Platform (PLATFORM_OWNER)
| Method | Path | Notes |
|---|---|---|
| POST | `/platform/organizations` | Create org + first SUPER_ADMIN (`{ name, contactEmail, contactPhone?, plan?, maxTemples?, maxStaff?, superAdmin: { email, password, firstName, lastName?, phone? } }`). Slug auto-generated. |
| GET | `/platform/organizations` | Filters `status`, `plan`, `search`. |
| GET / PATCH | `/platform/organizations/:id` | |
| PATCH | `/platform/organizations/:id/suspend` | `{ reason }`. Bumps `tokenVersion` of all org users and revokes refresh tokens. |
| PATCH | `/platform/organizations/:id/reactivate` | `{ reason? }`. Does **not** reactivate individually deactivated users. |
| DELETE | `/platform/organizations/:id` | Archive. Demo org → 403. |

### 10.2 Organisation (SUPER_ADMIN)
| Method | Path | Notes |
|---|---|---|
| GET / PATCH | `/org` | Profile: legal name, registration no., PAN, 80G no., 12A no., address, logo. |
| GET | `/org/users` | Filters `role`, `isActive`, `q`. |
| POST | `/org/super-admins` | Add another SUPER_ADMIN. |
| PATCH | `/org/users/:id/deactivate` · `/reactivate` | Not self. Deactivate bumps `tokenVersion`. |
| POST | `/org/users/:id/reset-password` | Sets a temporary password, bumps `tokenVersion`, notifies the user. |
| GET / POST | `/org/donation-categories` | Org-wide categories. |
| PATCH | `/org/donation-categories/:id` | |
| GET | `/org/dashboard` | See §10.16. |

### 10.3 RBAC (SUPER_ADMIN; `GET /permissions` also open to TEMPLE_ADMIN)
| Method | Path | Notes |
|---|---|---|
| GET | `/permissions` | Catalog grouped by `group`. |
| GET / POST | `/designations` | List includes `memberCount` and `templeCount`. Create `{ name, description?, permissionKeys?: string[] }`. |
| GET / PATCH | `/designations/:id` | Rename, describe, `sortOrder`. |
| PUT | `/designations/:id/permissions` | `{ permissionKeys: string[] }`. Replaces the set. |
| PATCH | `/designations/:id/deactivate` | `?reassignTo=` (see §6.6). |
| PATCH | `/designations/:id/reactivate` | |

### 10.4 Temples
| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/temples` | SUPER_ADMIN | Enforce `maxTemples` → 403 `PLAN_LIMIT_REACHED`. Also creates `AttendanceSetting`, enables all active designations, seeds default inventory and expense categories (§13). |
| GET | `/temples` | SUPER_ADMIN: all; others: temples where they are members | Filters `city`, `sect`, `isActive`, `q`. |
| GET | `/temples/:templeId` | Perm `temple.view` | |
| PATCH | `/temples/:templeId` | Perm `temple.update` | Slug change only by SUPER_ADMIN. |
| PATCH | `/temples/:templeId/publish` · `/unpublish` | SUPER_ADMIN or Perm `temple.update` | |
| PATCH | `/temples/:templeId/deactivate` · `/reactivate` | SUPER_ADMIN | |
| POST / DELETE | `/temples/:templeId/images` · `/images/:imageId` | Perm `temple.update` | `{ fileId, caption?, sortOrder? }` |
| GET | `/temples/:templeId/admins` | Perm `temple.view` | |
| POST | `/temples/:templeId/admins` | SUPER_ADMIN | `{ email, firstName, lastName?, phone?, password }` creates a TEMPLE_ADMIN user, or `{ userId }` attaches an existing TEMPLE_ADMIN of the org. Creates `TempleMember(ADMIN)`. |
| DELETE | `/temples/:templeId/admins/:userId` | SUPER_ADMIN | Deactivates the membership. Cannot remove the last active admin → 409 `LAST_TEMPLE_ADMIN`. |
| GET / PUT | `/temples/:templeId/designations` | SUPER_ADMIN (GET also `staff.manage`) | PUT `{ designationIds: string[] }` replaces the enabled set (§6.6). |
| GET | `/temples/:templeId/dashboard` | Perm `temple.view` | See §10.16. |

### 10.5 Staff and shifts
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/staff` | `staff.view` | Filters `designationId`, `isActive`, `q`. |
| POST | `/temples/:templeId/staff` | `staff.manage` | `{ firstName, lastName?, email?, phone?, password?, designationId, employeeCode?, joinedOn?, salaryType?, salaryAmount?, defaultShiftId?, emergencyContact?, idProofType?, idProofFileId? }`. At least one of email/phone; password required if email given without phone. Designation must be active and enabled → 400 `DESIGNATION_NOT_ENABLED`. Enforce `maxStaff`. If a STAFF user with the same phone exists in the org, attach a new membership instead of creating a user. Notifies the staff member with login instructions. |
| GET / PATCH | `/temples/:templeId/staff/:memberId` | `staff.view` / `staff.manage` | PATCH can change designation (emit `rbac.changed`). `salaryAmount` only visible to `staff.manage`. |
| PATCH | `/temples/:templeId/staff/:memberId/deactivate` · `/reactivate` | `staff.manage` | Deactivate membership; if the user has no other active membership, deactivate the user and bump `tokenVersion`. |
| GET / POST | `/temples/:templeId/shifts` | `staff.view` / `shift.manage` | `{ name, startTime "HH:mm", endTime "HH:mm" }` |
| PATCH | `/temples/:templeId/shifts/:shiftId` | `shift.manage` | |

### 10.6 Attendance and leave
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET / PATCH | `/temples/:templeId/attendance/settings` | `attendance.manage` | Geo-fence on/off, radius, late minutes, half-day hours. Geo-fence needs temple lat/lng. |
| POST | `/temples/:templeId/attendance/qr/rotate` | `attendance.manage` | New `qrToken`. Old printed QR stops working. |
| GET | `/temples/:templeId/attendance/qr` | `attendance.manage` | `{ payload: "JTA:<templeId>:<qrToken>" }`, `?format=png` returns a PNG (`qrcode`) for printing. |
| POST | `/attendance/check-in` | `attendance.mark_own` on the temple in the QR | `{ qrPayload, latitude?, longitude? }`. Parse temple from payload. Rules §11.1. |
| POST | `/attendance/check-out` | same | `{ qrPayload, latitude?, longitude? }` |
| GET | `/attendance/me` | any member | `?month=YYYY-MM`, across the user's temples. |
| GET | `/temples/:templeId/attendance` | `attendance.view` | `?date=` or `?from=&to=`, `memberId`, `status`. |
| POST | `/temples/:templeId/attendance/manual` | `attendance.manage` | `{ templeMemberId, date, status, checkInAt?, checkOutAt?, note }`. Upsert, `method = MANUAL`, `markedById`. `note` required. |
| GET | `/temples/:templeId/attendance/monthly-sheet` | `attendance.view` (+ `report.export` for `?format=xlsx`) | Members × days matrix with codes P / L / HD / A / OL / H and totals. |
| POST | `/temples/:templeId/leaves` | `leave.request` | For self. `{ fromDate, toDate, type, reason? }`. No overlap with own PENDING/APPROVED → 409 `LEAVE_OVERLAP`. |
| GET | `/temples/:templeId/leaves` | `leave.approve` (all) or own | Filters `status`, `memberId`. |
| PATCH | `/temples/:templeId/leaves/:leaveId/approve` · `/reject` | `leave.approve` | Not own → 403 `SELF_APPROVAL_NOT_ALLOWED`. Reject needs `reviewNote`. Approve writes `ON_LEAVE` records. |
| PATCH | `/temples/:templeId/leaves/:leaveId/cancel` | own | Only PENDING, or APPROVED with `fromDate` in the future. |

### 10.7 Inventory
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET / POST / PATCH | `/temples/:templeId/inventory/categories[/:id]` | `inventory.view` / `inventory.manage` | |
| GET | `/temples/:templeId/inventory/items` | `inventory.view` | Filters `categoryId`, `lowStock=true`, `q`, `isActive`. |
| POST / PATCH | `/temples/:templeId/inventory/items[/:itemId]` | `inventory.manage` | `currentQuantity` is never writable here. Opening stock = an `IN_ADJUSTMENT` movement. |
| GET | `/temples/:templeId/inventory/items/:itemId/movements` | `inventory.view` | Ledger, newest first. |
| POST | `/temples/:templeId/inventory/movements` | by type (§11.2) | `{ itemId, type, quantity, note? }` |
| GET | `/temples/:templeId/inventory/movements` | `inventory.view` | Filters `type`, `itemId`, `from`, `to`. |
| GET / POST / PATCH | `/temples/:templeId/vendors[/:vendorId]` | `purchase.view` / `vendor.manage` | |
| POST | `/temples/:templeId/purchases` | `purchase.create` | `{ vendorId?, purchaseDate, billNumber?, paymentMode, billFileId?, notes?, items: [{ itemId, quantity, unitPrice }] }`. Server computes `amount` and `totalAmount`. One transaction: purchase + lines + `IN_PURCHASE` movements. |
| GET | `/temples/:templeId/purchases[/:purchaseId]` | `purchase.view` | |

### 10.8 Assets
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/assets[/:assetId]` | `asset.view` | Filters `category`, `status`, `custodianMemberId`, `q`. |
| POST / PATCH | `/temples/:templeId/assets[/:assetId]` | `asset.manage` | `assetCode` auto `AST-0001` per temple if omitted. `estimatedValue` only visible with `asset.manage` or `report.view`. |
| POST / DELETE | `/temples/:templeId/assets/:assetId/photos[/:photoId]` | `asset.manage` | |
| POST | `/temples/:templeId/assets/:assetId/verifications` | `asset.verify` | `{ result, note? }`. `MISSING` → asset status `MISSING`; `DAMAGED` → `UNDER_REPAIR`. |
| GET | `/temples/:templeId/assets/:assetId/verifications` | `asset.view` | |

### 10.9 Expenses
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET / POST / PATCH | `/temples/:templeId/expense-categories[/:id]` | `expense.view` / `temple.update` | |
| POST | `/temples/:templeId/expenses` | `expense.create` | Status `PENDING`. |
| GET | `/temples/:templeId/expenses` | `expense.view` (all) or own | Filters `status`, `categoryId`, `from`, `to`. |
| GET / PATCH / DELETE | `/temples/:templeId/expenses/:expenseId` | own while `PENDING` | |
| PATCH | `/temples/:templeId/expenses/:expenseId/approve` · `/reject` | `expense.approve` | Not own → 403 `SELF_APPROVAL_NOT_ALLOWED`. Reject needs `reviewNote`. Approved and rejected are immutable. |

### 10.10 Events
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/events[/:eventId]` | `event.view` | |
| POST / PATCH | `/temples/:templeId/events[/:eventId]` | `event.manage` | Slug from title, unique per temple. |
| PATCH | `/temples/:templeId/events/:eventId/publish` · `/unpublish` | `event.manage` | |
| GET | `/temples/:templeId/events/:eventId/registrations` | `event.registrations.manage` | Includes `asVolunteer`. |
| PATCH | `/temples/:templeId/events/:eventId/registrations/:regId` | `event.registrations.manage` | `{ status }` |

### 10.11 Campaigns, donation categories, pledges (temple side)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/donation-categories` | `campaign.view` | Org-wide + temple-specific. |
| POST / PATCH | `/temples/:templeId/donation-categories[/:id]` | `campaign.manage` | Temple-specific only. |
| GET | `/temples/:templeId/campaigns` | `campaign.view` | Filters `type`, `status`, `occasion`, `q`. Includes `pledgedAmount`, `pledgeCount`, `goalAmount`, creator. |
| GET | `/temples/:templeId/campaign-requests` | `campaign.review` | Shortcut: `type = PERSONAL`, `status = PENDING_APPROVAL`, oldest first. |
| POST | `/temples/:templeId/campaigns` | `campaign.manage` | Temple campaign, created as `DRAFT`. Body in §11.4. |
| GET | `/temples/:templeId/campaigns/:campaignId` | `campaign.view` | Includes images, status history, volunteer count. |
| PATCH | `/temples/:templeId/campaigns/:campaignId` | `campaign.manage` (TEMPLE) or `campaign.review` (PERSONAL) | Edit rules §11.4. |
| PATCH | `/temples/:templeId/campaigns/:campaignId/status` | see §11.4 | `{ action: "PUBLISH" \| "PAUSE" \| "RESUME" \| "CLOSE", note? }` |
| POST | `/temples/:templeId/campaigns/:campaignId/approve` | `campaign.review` | `{ note? }`. Only `PENDING_APPROVAL` personal campaigns. |
| POST | `/temples/:templeId/campaigns/:campaignId/reject` | `campaign.review` | `{ reason }` required. |
| POST / DELETE | `/temples/:templeId/campaigns/:campaignId/images[/:imageId]` | `campaign.manage` | |
| GET | `/temples/:templeId/campaigns/:campaignId/pledges` | `pledge.view` | Full contact details. |
| PATCH | `/temples/:templeId/pledges/:pledgeId` | `pledge.manage` | `{ status: "REMINDED" \| "CANCELLED", note? }`. Cancelling updates campaign totals in the same transaction. |
| GET | `/temples/:templeId/campaigns/:campaignId/volunteers` | `volunteer.view` | |
| PATCH | `/temples/:templeId/campaigns/:campaignId/volunteers/:applicationId` | `volunteer.manage` | `{ status: "APPROVED" \| "REJECTED" }` |

### 10.12 Halls and bookings (temple side)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET / POST / PATCH | `/temples/:templeId/halls[/:hallId]` | `hall.booking.view` / `hall.manage` | |
| GET / POST / PATCH | `/temples/:templeId/halls/:hallId/slots[/:slotId]` | `hall.booking.view` / `hall.manage` | |
| GET | `/temples/:templeId/halls/:hallId/availability` | `hall.booking.view` | `?month=YYYY-MM` → per date per slot: `AVAILABLE` / `BOOKED`, plus `pendingCount`. |
| GET | `/temples/:templeId/hall-bookings` | `hall.booking.view` | Filters `status`, `hallId`, `from`, `to`. Each PENDING row has `hasConflict`. |
| POST | `/temples/:templeId/hall-bookings` | `hall.booking.review` | Direct booking by the temple (walk-in): created as `APPROVED`. |
| PATCH | `/temples/:templeId/hall-bookings/:bookingId/approve` | `hall.booking.review` | §11.6 |
| PATCH | `/temples/:templeId/hall-bookings/:bookingId/reject` | `hall.booking.review` | `{ reason }` required. |
| PATCH | `/temples/:templeId/hall-bookings/:bookingId/cancel` | `hall.booking.review` | `{ reason }` |

### 10.13 Volunteers and devotees (temple side)
| Method | Path | Perm | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/volunteers` | `volunteer.view` | Filters `status`, `skill`, `q`. |
| POST | `/temples/:templeId/volunteers` | `volunteer.manage` | `{ phone, firstName, lastName?, skills?, availability? }`. Find or create a DEVOTEE by phone (unverified), create `VolunteerProfile` if missing, `TempleVolunteer` `ACTIVE` with `addedById`, follow with source `ADDED_BY_TEMPLE`, notify. |
| PATCH | `/temples/:templeId/volunteers/:id` | `volunteer.manage` | `{ status }` (approve a PENDING self-application, deactivate, reject). |
| GET | `/temples/:templeId/devotees` | `devotee.view` | Followers with `source`, follow date, pledge count and pledged total for this temple, phone. Filter `q`, `source`. |

### 10.14 Devotee self-service (`/me`, any role except PLATFORM_OWNER)
| Method | Path | Notes |
|---|---|---|
| GET / PATCH | `/me/profile` | Name, city, address, DOB, anniversary, language, opt-ins. |
| GET | `/me/temples` | "My Temples": followed temples with source, my live campaigns there, my pending bookings there. |
| POST / DELETE | `/me/temples/:templeId/follow` | Only published temples of the same org. |
| POST | `/me/campaigns` | Personal campaign request (§11.4). |
| GET | `/me/campaigns` | Mine, any status. |
| GET | `/me/campaigns/:id` | Mine: totals, status history, pledges **without phone/email** (anonymous ones shown as "Anonymous"), approved volunteer names. |
| PATCH | `/me/campaigns/:id` | Edit rules §11.4. |
| POST | `/me/campaigns/:id/cancel` | Only while `PENDING_APPROVAL` or `REJECTED`. |
| GET | `/me/pledges` | |
| POST | `/me/pledges/:id/cancel` | Only `PLEDGED` / `REMINDED`. Updates totals. |
| POST | `/me/hall-bookings` | §11.6 |
| GET | `/me/hall-bookings` | |
| POST | `/me/hall-bookings/:id/cancel` | `PENDING`, or `APPROVED` with date in the future. |
| GET / PUT | `/me/volunteer` | Create or update my `VolunteerProfile` `{ skills, availability }`. |
| POST | `/me/volunteer/temples/:templeId` | Apply to volunteer at a temple → `TempleVolunteer` `PENDING`. |
| POST | `/me/volunteer/campaigns/:campaignId` | Apply to help a LIVE/SCHEDULED campaign `{ roleNote? }` → `APPLIED`. Requires a VolunteerProfile. |
| POST | `/me/volunteer/campaigns/:campaignId/withdraw` | |
| GET | `/me/event-registrations` | |
| GET | `/me/notifications` | IN_APP inbox, filter `unread=true`. |
| PATCH | `/me/notifications/:id/read` · `/me/notifications/read-all` | |

### 10.15 Public website (`@Public()`, throttled)
Organisation is identified by slug in the path. Only `isPublished` and active temples, only `LIVE` / `SCHEDULED` / `CLOSED` campaigns, only published events. Never return phone numbers, emails or internal IDs of users.

| Method | Path | Notes |
|---|---|---|
| GET | `/public/:orgSlug` | Org name, logo, city. |
| GET | `/public/:orgSlug/temples` | Filters `city`, `sect`, `q`. Card data. |
| GET | `/public/:orgSlug/temples/:templeSlug` | Profile, images, darshan timings, map, live campaigns (top 5), upcoming events, bookable halls, `allowPersonalCampaigns`. |
| GET | `/public/:orgSlug/temples/:templeSlug/campaigns` | `?status=LIVE\|CLOSED`, `?type`. |
| GET | `/public/:orgSlug/temples/:templeSlug/campaigns/:campaignSlug` | Story, images, goal, `pledgedAmount`, `pledgeCount`, progress %, days left, creator display name for PERSONAL ("Started by Rahul J."), donor wall (§11.5), `share: { url, whatsappUrl, ogTitle, ogDescription, ogImage }`. |
| POST | `/public/:orgSlug/temples/:templeSlug/campaigns/:campaignSlug/pledges` | Optional auth. `{ name, phone, email?, amount, message?, isAnonymous? }` (§11.5). |
| GET | `/public/:orgSlug/temples/:templeSlug/events[/:eventSlug]` | |
| POST | `/public/:orgSlug/temples/:templeSlug/events/:eventSlug/registrations` | Optional auth. `{ name, phone, attendees, asVolunteer? }`. Respect `maxRegistrations` → 409 `EVENT_FULL`. Duplicate phone → 409. |
| GET | `/public/:orgSlug/temples/:templeSlug/halls` | Bookable halls with slots and `suggestedDonation`. |
| GET | `/public/:orgSlug/temples/:templeSlug/halls/:hallId/availability` | `?month=YYYY-MM` → `AVAILABLE` / `BOOKED` only (no pending counts). |

### 10.16 Dashboards, reports, audit, files
| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/temples/:templeId/dashboard` | `temple.view` | Today's attendance (present / late / absent / on leave), pending counts (leaves, expenses, campaign requests, hall bookings, volunteer applications), low-stock items count, live campaigns with pledged totals, upcoming events (7 days). Only sections the caller has permission for. |
| GET | `/org/dashboard` | SUPER_ADMIN | Per temple: staff count, today attendance %, pending approvals, low stock, live campaigns, pledged total. Plus org totals. |
| GET | `/temples/:templeId/reports/attendance` | `report.view` | `?month`. `?format=xlsx` needs `report.export`. |
| GET | `/temples/:templeId/reports/stock` | `report.view` | Current stock and value of last purchase price; `?format=xlsx`. |
| GET | `/temples/:templeId/reports/stock-movements` | `report.view` | `?from&to&type`; `?format=xlsx`. |
| GET | `/temples/:templeId/reports/expenses` | `report.view` | `?from&to&groupBy=category\|month`; approved only by default; `?format=xlsx`. |
| GET | `/temples/:templeId/reports/campaigns` | `report.view` | Per campaign: goal, pledged, pledge count, status; `?format=xlsx`. |
| GET | `/temples/:templeId/reports/hall-bookings` | `report.view` | `?from&to`; by hall and status; `?format=xlsx`. |
| GET | `/org/reports/:report` | SUPER_ADMIN | Same reports across all temples with a `templeId` column. |
| GET | `/audit-logs` | SUPER_ADMIN (org) | Filters `templeId`, `actorId`, `entityType`, `action`, `from`, `to`. |
| GET | `/temples/:templeId/audit-logs` | `audit.view` | |
| POST | `/files` | Any logged-in user except PLATFORM_OWNER | Multipart `file`, `purpose`, `templeId?`. Max 5 MB; JPEG/PNG/WebP/PDF only (PDF only for bills and ID proofs). Images marked `isPublic` for TEMPLE/CAMPAIGN/EVENT/HALL/ORG_LOGO purposes. A devotee may upload only `CAMPAIGN_IMAGE` and `AVATAR`. |
| GET | `/files/:fileId/download` | Owner, SUPER_ADMIN, or the temple permission matching the purpose (bills → `expense.view`/`purchase.view`, ID proofs → `staff.manage`) | Private files only. S3 driver returns a 5-minute signed URL redirect. |

---

## 11. Business rules and workflows

### 11.1 Attendance
- Check-in: parse `JTA:<templeId>:<qrToken>`. Token must equal the temple's `AttendanceSetting.qrToken` → else 400 `INVALID_QR`. The caller must be an active member of that temple with `attendance.mark_own`.
- If geo-fence is on: latitude/longitude are required and must be within `geoFenceRadiusM` of the temple (haversine) → else 403 `OUT_OF_RANGE` (include the distance in metres in the message).
- `date` = today in IST. One record per member per day → second check-in 409 `ALREADY_CHECKED_IN`.
- Status `LATE` if check-in is later than the member's `defaultShift.startTime` + `lateAfterMinutes`; else `PRESENT`. No shift → `PRESENT`.
- Check-out requires a check-in today → else 409 `NOT_CHECKED_IN`. If worked hours < `halfDayAfterHours` → `HALF_DAY`.
- Approving leave creates `ON_LEAVE` records for each date (skip dates that already have a record). Cancelling an approved leave removes future `ON_LEAVE` records.
- **Nightly job 23:55 IST:** for each active member with a `defaultShift` and no record for today and no approved leave → create `ABSENT`.
- Manual entries always need a `note` and are audited.

### 11.2 Inventory
- Permission by movement type: `IN_PURCHASE` only via purchases; `IN_ADJUSTMENT`, `OUT_ADJUSTMENT` → `stock.adjust`; `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED` → `stock.out`; `IN_DONATION` → 400 (reserved for Phase 2). Adjustments require `note`.
- Every movement runs in a transaction that locks the item row (`SELECT ... FOR UPDATE` via `$queryRaw`, or a conditional `updateMany` with `currentQuantity >= qty` for outs), updates `currentQuantity`, and writes `balanceAfter`. Outs that would go negative → 409 `INSUFFICIENT_STOCK`.
- Movements are append-only: no update or delete endpoints.
- Low stock = `reorderLevel` set and `currentQuantity <= reorderLevel`. **Daily job 08:00 IST** sends one digest per temple to users with `inventory.manage` if any item is low.

### 11.3 Expenses
- Create → `PENDING`; creator may edit or delete only while `PENDING`. Approve/reject by `expense.approve`, never own. Approved and rejected are final. Notify approvers on submit, creator on decision.

### 11.4 Campaigns
**Create body** (temple and personal): `{ title (5–120), story (50–5000), occasion, categoryId?, goalAmount?, suggestedAmounts?: number[] (max 6), startDate, endDate?, coverImageFileId?, allowAnonymous?, showDonorWall? }`. Personal adds `templeId`. `startDate` ≥ today (IST); `endDate` ≥ `startDate` and ≤ `startDate` + 365 days; `goalAmount` ≤ 10,00,00,000.

**State machine** (reject any other move with 409 `INVALID_STATUS_TRANSITION`; write a `CampaignStatusHistory` row for every change):

| Type | From | Action | To | Who |
|---|---|---|---|---|
| TEMPLE | `DRAFT` | PUBLISH | `SCHEDULED` if `startDate` > today, else `LIVE` | `campaign.manage` |
| PERSONAL | (create) | — | `PENDING_APPROVAL` | the devotee |
| PERSONAL | `PENDING_APPROVAL` | approve | `SCHEDULED` / `LIVE` (as above) | `campaign.review` |
| PERSONAL | `PENDING_APPROVAL` | reject | `REJECTED` | `campaign.review` |
| PERSONAL | `REJECTED` | devotee edits | `PENDING_APPROVAL` (resubmitted) | the devotee |
| PERSONAL | `PENDING_APPROVAL`, `REJECTED` | cancel | `CANCELLED` | the devotee |
| both | `LIVE` | PAUSE | `PAUSED` | `campaign.manage` (TEMPLE) / `campaign.review` (any) |
| both | `PAUSED` | RESUME | `LIVE` | same |
| both | `SCHEDULED`, `LIVE`, `PAUSED` | CLOSE | `CLOSED` | same |
| both | `SCHEDULED` | daily job 00:05 IST when `startDate` ≤ today | `LIVE` | system |
| both | `LIVE`, `PAUSED` | daily job when `endDate` < today | `CLOSED` | system |

**Personal campaign rules**
- Temple must be published, active and `allowPersonalCampaigns = true` → else 403 `PERSONAL_CAMPAIGNS_DISABLED`.
- A devotee may have at most **3** `PENDING_APPROVAL` requests per temple → 429 `TOO_MANY_PENDING_REQUESTS`.
- `acceptTerms: true` is required on create (content rules: no commercial promotion, no political content, money goes to the temple trust).
- Creating a personal campaign auto-follows the temple (source `CAMPAIGN`).
- Reviewers may edit any field while `PENDING_APPROVAL` before approving; the edit is audited with `before`/`after`.
- After approval the devotee may edit only `story`, images and `coverImageFileId`; goal, dates, category and title are locked (400 `FIELD_LOCKED`).
- **Money note:** in Phase 2 all money for personal campaigns goes to the temple trust's account, never to the devotee. Do not add payout fields.

**Who sees totals:** temple users with `campaign.view` (totals) and `pledge.view` (full pledge list with contacts); the devotee who created a personal campaign (totals + pledge list without phone/email, anonymous shown as "Anonymous"); the public (totals + donor wall).

**Notifications:** submitted → users with `campaign.review` at that temple; approved / rejected / paused / closed → creator; new pledge on a personal campaign → creator (IN_APP).

### 11.5 Pledges ("Pledge support", no payment in Phase 1)
- Only `LIVE` campaigns → else 409 `CAMPAIGN_NOT_LIVE`. `amount` 1 to 1,00,00,000. If `isAnonymous` and the campaign has `allowAnonymous = false` → 400.
- Throttle: 5 per hour per IP; same phone + same campaign within 10 minutes → 409 `DUPLICATE_PLEDGE`.
- If the caller is logged in, set `userId` and auto-follow the temple (source `CAMPAIGN`).
- Insert the pledge and increment `pledgedAmount` and `pledgeCount` in one transaction. Cancel decrements them.
- Notify the pledger (WhatsApp/SMS): thank-you message saying online payment will open soon.
- **Donor wall:** only if `showDonorWall`; latest 50 non-cancelled pledges: display name (`"Anonymous"` if anonymous), amount, message, relative time.

### 11.6 Hall bookings
- Devotee request `{ hallId, slotId, bookingDate, occasion, purpose?, guestCount?, contactName?, contactPhone?, offeredDonationAmount?, linkedCampaignId? }`. Defaults contact fields from the profile.
- `bookingDate` between tomorrow and 365 days ahead (IST). Hall must be active and bookable, slot active and belonging to the hall. `guestCount` ≤ hall `capacity` if set.
- If an `APPROVED` booking exists for the same hall + slot + date → 409 `HALL_SLOT_TAKEN`. Several `PENDING` requests for the same slot are allowed; one devotee may have only one `PENDING` per hall + slot + date.
- `linkedCampaignId` must be the devotee's own campaign at the same temple.
- **Approve:** in one transaction re-check for an `APPROVED` booking (the partial unique index is the final guard; map its violation to 409 `HALL_SLOT_TAKEN`), set `APPROVED`, then set every other `PENDING` request for that hall + slot + date to `REJECTED` with note "Slot already booked" and notify those devotees.
- Requesting a booking auto-follows the temple (source `BOOKING`).
- **Daily job 00:10 IST:** `APPROVED` bookings with `bookingDate` < today → `COMPLETED`.
- Notifications: new request → users with `hall.booking.review`; approved / rejected / cancelled → requester.

### 11.7 Volunteers
- Self path: `PUT /me/volunteer` → `POST /me/volunteer/temples/:templeId` (`PENDING`) → temple approves (`ACTIVE`, sets `joinedAt`).
- Temple path: `POST /temples/:templeId/volunteers` creates everything as `ACTIVE`.
- Campaign help: application `APPLIED` → approved/rejected by `volunteer.manage`. Approving a volunteer who is not yet an active temple volunteer also creates/activates their `TempleVolunteer`.
- Event registration with `asVolunteer: true` requires a VolunteerProfile when the caller is logged in.

### 11.8 Temples and staff
- New temple: create `AttendanceSetting`, enable all active designations, seed default inventory categories (Pooja Samagri, Bhojanshala Ration, Cleaning, Utensils, Other) and expense categories (Electricity, Water, Salaries, Maintenance, Pooja Samagri, Bhojanshala, Events, Other).
- A temple must keep at least one active ADMIN member.
- Changing a staff member's designation or deactivating a membership emits `rbac.changed`.

### 11.9 Organisation limits and status
- `maxTemples` and `maxStaff` (active staff memberships across the org) → 403 `PLAN_LIMIT_REACHED`.
- Suspended or archived org: all logins and refreshes fail with 403 `ORG_SUSPENDED`; existing tokens die via `tokenVersion` and the `JwtStrategy` org status check.

### 11.10 Notifications (outbox)
- `NotificationsService.enqueue({ templateKey, organizationId, recipients: [{ userId?, channel, toAddress? }], data })` inserts rows. IN_APP rows are stored as `SENT` immediately.
- Worker (`@nestjs/schedule`, every minute): sends up to 100 `PENDING` rows, max 3 attempts, then `FAILED` with `lastError`.
- Providers behind interfaces: `EmailProvider` (nodemailer SMTP), `WhatsAppProvider` (Meta WhatsApp Cloud API template messages), `SmsProvider` (MSG91). If a provider's env is missing → log the message and mark `SENT` (dev mode).
- Templates live in `notifications/templates.ts` as `{ key, title, body }` with `{{placeholders}}`, in English and Hindi (`preferredLanguage`).
- Template keys: `auth.otp`, `staff.account_created`, `user.password_reset`, `leave.requested`, `leave.approved`, `leave.rejected`, `expense.submitted`, `expense.approved`, `expense.rejected`, `stock.low_digest`, `campaign.request_submitted`, `campaign.approved`, `campaign.rejected`, `campaign.paused`, `campaign.closed`, `pledge.thank_you`, `pledge.received` (to personal campaign creator), `booking.requested`, `booking.approved`, `booking.rejected`, `booking.cancelled`, `volunteer.added`, `volunteer.approved`, `volunteer.rejected`, `volunteer.campaign_approved`.

### 11.11 Slugs
Generated with `slugify` from name/title, lower case, unique within scope (org for temples, temple for campaigns/events) with numeric suffixes. Never accepted from devotees.

### 11.12 Audit log
Write `AuditLog { action, entityType, entityId, before, after, actorId, organizationId, templeId, ip }` for: organisation create/update/suspend/reactivate/archive; user create/deactivate/reactivate/reset-password; designation create/update/permissions change/deactivate; temple create/update/publish/designations change/admin add/remove; staff create/update/designation change/deactivate; attendance manual entries and settings/QR rotation; leave decisions; stock adjustments; purchases; asset create/update/verification; expense decisions; campaign create/edit/approve/reject/status change; pledge status changes by staff; hall booking decisions and direct bookings; volunteer status changes. Action names are `entity.verb` in snake case, e.g. `designation.permissions_updated`.

---

## 12. Cross-cutting requirements

### 12.1 Security
- bcrypt cost 10+ for passwords; password min 8 characters.
- `@nestjs/throttler`: global 100 req/min per IP; stricter limits on `/auth/*`, `/public/*` writes, pledges (see above).
- Helmet-style headers if already present in the CRM; otherwise add `helmet` and log it in `DECISIONS.md`.
- Never log OTP codes, passwords or tokens (except `devCode` in dev mode responses).
- Phone numbers stored and compared in E.164 (`+91XXXXXXXXXX`); normalise Indian 10-digit input.

### 12.2 Errors
Keep the CRM envelope and add `code`:
```json
{ "statusCode": 409, "error": "Conflict", "code": "HALL_SLOT_TAKEN", "message": "This hall is already booked for the selected slot and date", "path": "/me/hall-bookings", "timestamp": "2026-11-10T09:30:00.000Z" }
```
Validation errors use `code: "VALIDATION_FAILED"` with `message` as an array. Define all codes in `common/errors/error-codes.ts`: `VALIDATION_FAILED, ORG_REQUIRED, INVALID_CREDENTIALS, ORG_SUSPENDED, TOKEN_REVOKED, OTP_INVALID, OTP_EXPIRED, OTP_TOO_MANY_ATTEMPTS, PERMISSION_DENIED, NOT_FOUND, PLAN_LIMIT_REACHED, DESIGNATION_NOT_ENABLED, DESIGNATION_IN_USE, LAST_TEMPLE_ADMIN, SELF_APPROVAL_NOT_ALLOWED, LEAVE_OVERLAP, INVALID_QR, OUT_OF_RANGE, ALREADY_CHECKED_IN, NOT_CHECKED_IN, INSUFFICIENT_STOCK, INVALID_STATUS_TRANSITION, FIELD_LOCKED, PERSONAL_CAMPAIGNS_DISABLED, TOO_MANY_PENDING_REQUESTS, CAMPAIGN_NOT_LIVE, DUPLICATE_PLEDGE, HALL_SLOT_TAKEN, EVENT_FULL, FILE_TOO_LARGE, FILE_TYPE_NOT_ALLOWED`.

### 12.3 Files
`StorageService` with two drivers chosen by `STORAGE_DRIVER`: `local` (writes to `UPLOAD_DIR`, serves public files at `/uploads/...` via `ServeStaticModule` or Express static) and `s3` (any S3-compatible: AWS S3, Cloudflare R2). Storage key: `org/<orgId>/<purpose>/<yyyy>/<mm>/<uuid>.<ext>`.

### 12.4 Scheduled jobs (all in IST)
| Time | Job |
|---|---|
| Every minute | Notification worker |
| 00:05 | Campaign status: SCHEDULED → LIVE, expired LIVE/PAUSED → CLOSED |
| 00:10 | Hall bookings: past APPROVED → COMPLETED |
| 08:00 | Low-stock digest |
| 23:55 | Mark ABSENT |
| 03:00 | Delete expired OTP codes and refresh tokens older than 30 days |

Jobs must be idempotent and safe if the app restarts mid-run.

### 12.5 Swagger
Tag per module; bearer auth configured; every DTO documented with examples matching `docs/API.md`.

### 12.6 `.env.example`
```
DATABASE_URL=postgresql://jain_temple:jain_temple@localhost:5432/jain_temple?schema=public
PORT=3000
APP_TIMEZONE=Asia/Kolkata
JWT_ACCESS_SECRET=change-me
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
PUBLIC_WEB_BASE_URL=http://localhost:5173
OTP_DEV_MODE=true
STORAGE_DRIVER=local
UPLOAD_DIR=./uploads
S3_BUCKET=
S3_REGION=
S3_ENDPOINT=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM="Temple Platform <no-reply@example.com>"
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
SMS_PROVIDER=log
MSG91_AUTH_KEY=
MSG91_SENDER_ID=
MSG91_OTP_TEMPLATE_ID=
```
`PUBLIC_WEB_BASE_URL` builds share links: `${PUBLIC_WEB_BASE_URL}/${orgSlug}/temples/${templeSlug}/campaigns/${campaignSlug}`.

---

## 13. Seed (`npm run prisma:seed`, idempotent)

| What | Data |
|---|---|
| Permissions | Synced from the catalog. |
| Platform owner | `owner@platform.local` / `Owner@12345` |
| Organisation | "Shri Jain Shwetambar Trust (Demo)", slug `demo-jain-trust`, `isDemo: true`, plan `PRO`, `maxTemples: 10`, `maxStaff: 200` |
| Super Admin | `superadmin@demojaintrust.org` / `SuperAdmin@123` |
| Designations | The 8 presets from §6.5 with their permissions, `isSystem: true` |
| Donation categories (org) | Sadharan (General), Jirnoddhar (Renovation), Bhojanshala, Jeev Daya, Pooja and Abhishek, Sadhu-Sadhvi Vaiyavacch |
| Temple 1 | "Shri Parshwanath Jain Mandir", Indore, `SHWETAMBAR`, published, lat/lng set, darshan timings, admin `admin.parshwanath@demojaintrust.org` / `TempleAdmin@123` |
| Temple 2 | "Shri Adinath Digambar Jain Mandir", Indore, `DIGAMBAR`, published, admin `admin.adinath@demojaintrust.org` / `TempleAdmin@123` |
| Shifts (both) | Morning 05:30–12:30, Evening 16:00–21:00 |
| Staff (Temple 1) | Munim Saab `munim@demojaintrust.org` / `Staff@1234`; Mukhya Pujari phone `+919900000001` (OTP); Pujari `+919900000002`; Bhandari `bhandari@demojaintrust.org` / `Staff@1234`; Koshadhyaksh `kosh@demojaintrust.org` / `Staff@1234` |
| Inventory (Temple 1) | Kesar (GRAM, reorder 50), Chandan (GRAM), Ghee (LITRE, reorder 10), Dhoop (PACKET), Chawal (KG, reorder 25) with opening stock via `IN_ADJUSTMENT` |
| Vendor + purchase | One vendor and one purchase with 2 lines |
| Assets | Silver chhatra, brass deepak set, with verification |
| Halls (Temple 1) | "Community Hall" (capacity 200, slots Morning 08:00–13:00, Evening 16:00–21:00, Full Day 08:00–21:00, suggested donation 5100); "Bhojanshala Dining Hall" (capacity 120, Lunch, Dinner) |
| Event | "Paryushan Mahaparva" next year, registration enabled |
| Devotee | `+919999900001` "Rahul Jain", follows Temple 1, VolunteerProfile with skills |
| Campaigns | Temple campaign "Jirnoddhar of Shikhar" LIVE with goal 11,00,000 and 3 pledges (one anonymous); personal campaign "Rahul's birthday for Jeev Daya" `PENDING_APPROVAL` |
| Hall booking | Rahul: Community Hall, Evening slot, 30 days ahead, `PENDING` |

Print all credentials at the end of seeding and list them in the README.

---

## 14. Tests (Jest; e2e with supertest against a test database from docker-compose)

**Unit:** permission resolution (every row of §6.3, including disabled designation and inactive membership); campaign state machine (every allowed and a sample of rejected transitions); attendance status calculation (late, half-day); stock movement maths and negative guard; slug uniqueness; Decimal serializer.

**E2E (minimum):**
1. Login (password) and OTP signup → `/auth/me` returns memberships and permissions.
2. Super Admin removes `stock.out` from "Pujari" → the seeded Pujari's next `POST /inventory/movements` (OUT_USAGE) gets 403 **without logging in again**; re-add → 201.
3. Designation not enabled for a temple cannot be assigned (400) and deactivating a designation in use returns 409.
4. Staff of Temple 1 calling Temple 2 routes → 404.
5. Expense: creator cannot approve own (403); Koshadhyaksh approves (200).
6. Personal campaign: devotee creates → reviewer approves → public page shows it → pledge increments totals → creator sees pledge without phone.
7. Hall booking: two devotees request the same slot → admin approves one → the other is auto-rejected → a third request gets 409 `HALL_SLOT_TAKEN`.
8. Purchase creates stock movements and updates quantities; OUT beyond stock → 409.
9. Attendance: QR check-in, second check-in 409, geo-fence out of range 403.
10. Suspend org → existing access token gets 401 `TOKEN_REVOKED` on the next call.
11. Unknown field in any body → 400 `VALIDATION_FAILED`.

---

## 15. Documentation deliverables

- **`docs/API.md`** in the same style as the CRM's API reference: summary, quick start with seeded credentials, conventions (auth, error envelope with codes, validation, pagination, Decimal strings, IST dates), enum reference, then **every endpoint** with access rule, request DTO fields, a demo request JSON, a 200/201 response JSON, and its error codes. End with a "screen → endpoints" table for the frontend (Super Admin panel, Temple Admin panel, Staff app screens, Devotee pages, Public website).
- **`docs/RBAC.md`**: roles, permission catalog, presets, resolution rules, how to add a new permission in a future feature (add to catalog → guard the route → it appears in the Super Admin panel).
- **`docs/DECISIONS.md`**: every choice you made that this document did not fix.
- **README**: setup with docker-compose, migrate, seed, run, test; credentials table.

---

## 16. Out of scope for Phase 1 (do not build)

Razorpay or any payment gateway, donations and receipts, 80G receipts, Form 10BD/10BE, refunds, recurring donations, QR payment codes, in-kind donation entries (`IN_DONATION`), donor CRM beyond the follower list, paid hall bookings, boli, Jain calendar, sadhu-sadhvi updates, mobile apps, multi-language content fields, live darshan, AI assistant, Tally export, public API keys, organisation-wide campaigns spanning several temples (Super Admin can create campaigns in any temple instead).

Leave clean seams for Phase 2: pledges will link to payments, campaigns already have `raisedAmount` and `donorCount`, `StockMovementType.IN_DONATION` exists, the Razorpay webhook will reuse the per-tenant token + secret idea from the deleted `platform_IntegrationModule` (with **mandatory** signature checks).

---

## 17. Definition of done

- [ ] All real-estate code, enums, DTOs and docs are gone; no route mentions leads, projects or managers.
- [ ] `prisma migrate reset` + seed works from scratch; the partial unique index exists.
- [ ] Every endpoint in §9 and §10 exists, is documented in Swagger and `docs/API.md`, and enforces the access rule listed.
- [ ] No response anywhere contains `passwordHash`, `tokenVersion`, OTP hashes or refresh token hashes (add an e2e check that scans responses for these keys).
- [ ] Designation and permission changes from the Super Admin apply without re-login (e2e test 2).
- [ ] Suspending an org or deactivating a user kills existing access tokens (e2e test 10).
- [ ] All lists are paginated; all money is returned as 2-decimal strings; all dates follow IST rules.
- [ ] All scheduled jobs exist and are idempotent.
- [ ] `npm run build`, `npm run lint` and `npm test` pass.
- [ ] `docs/API.md`, `docs/RBAC.md`, `docs/DECISIONS.md` and README are complete.
