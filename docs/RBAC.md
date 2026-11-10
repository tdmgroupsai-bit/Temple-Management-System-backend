# Roles, permissions and designations (RBAC)

How access control works in the Jain Temple Management Platform, Phase 1. For the endpoints
themselves see [API.md](API.md).

## The short version

- A user has one of five fixed **roles**.
- What staff may do at a temple is decided by **permissions** (for example `expense.approve`).
  Permissions are defined in code and never change at runtime.
- The Super Admin groups permissions into **designations** (staff titles such as Pujari or Munim
  Saab), chooses which designations each temple uses, and can change all of this at any time.
- Changes apply on the staff member's next request. Nobody has to log in again.

## Roles

| Role | Who | Login | What they can reach |
|---|---|---|---|
| `PLATFORM_OWNER` | The developer team (hidden from clients) | Email + password | `/platform/*`; read-only (GET) access to temple routes for support |
| `SUPER_ADMIN` | The client who owns the system (trust, samaj, federation) | Email + password | Everything in their organisation: `/org/*`, `/designations`, every temple |
| `TEMPLE_ADMIN` | Head of a temple (Adhyaksh, Pramukh Trustee) | Email + password, or phone code | Every permission at the temples where they are an admin |
| `STAFF` | Temple staff | Email + password, or phone code | The permissions of their designation at their temple |
| `DEVOTEE` | Public user (shraddhalu) | Phone code | Their own data under `/me/*`, plus the public website |

Notes:

- A volunteer is not a role. A devotee becomes a volunteer by creating a volunteer profile
  (`PUT /me/volunteer`) or when a temple adds them.
- Everyone except the platform owner can also use the devotee features under `/me/*` (follow temples,
  personal campaigns, pledges, hall bookings, volunteering).
- One person has one account per organisation, keyed by phone. Adding a devotee as staff turns that
  account into a `STAFF` account.

Who can create whom:

| Creator | Can create |
|---|---|
| `PLATFORM_OWNER` | An organisation and its first `SUPER_ADMIN` |
| `SUPER_ADMIN` | Other `SUPER_ADMIN`s, temples, `TEMPLE_ADMIN`s, designations |
| `TEMPLE_ADMIN`, or staff with `staff.manage` | `STAFF` for their temple, with a designation enabled for that temple |
| Anyone | Their own `DEVOTEE` account, by phone code |
| Staff with `volunteer.manage` | A `DEVOTEE` account for a volunteer they add by phone |

## Two layers

1. **Permissions** live in code: `src/common/permissions/permission-catalog.ts`. On every boot they
   are synced into the `permissions` table (upsert by key). Rows are never deleted; a key removed
   from the catalog is marked deprecated in its description and hidden from `GET /permissions`.
2. **Designations** live in the database (`designations`, `designation_permissions`) and are managed
   by the Super Admin through `/designations`. Which designations a temple uses is stored in
   `temple_designations` (`PUT /temples/:templeId/designations`).

Every Phase 1 permission has `TEMPLE` scope: it is always checked against one temple. Organisation
actions (`/org/*`, `/designations`, creating temples) are protected by the `SUPER_ADMIN` role instead.

## Permission catalog

| Group | Key | Meaning |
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
| Inventory | `stock.in` | Record stock in (not used by any Phase 1 route; kept for Phase 2 in-kind donations) |
| Inventory | `stock.out` | Record stock out (usage, bhojanshala, damaged) |
| Inventory | `stock.adjust` | Record stock adjustments |
| Inventory | `vendor.manage` | Manage vendors |
| Inventory | `purchase.create` | Record purchases |
| Inventory | `purchase.view` | View purchases and vendors |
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
| Halls | `hall.booking.view` | View halls, availability and booking requests |
| Halls | `hall.booking.review` | Approve, reject or create hall bookings |
| Community | `volunteer.view` | View volunteers |
| Community | `volunteer.manage` | Add volunteers, approve volunteer applications |
| Community | `devotee.view` | View devotees following the temple |
| Reports | `report.view` | View reports |
| Reports | `report.export` | Export reports to Excel |
| Audit | `audit.view` | View the temple audit log |

## Where each permission is used

Routes guarded by `@RequirePermission` / `@RequireAnyPermission` (`…` stands for `/temples/:templeId`; “any of” means the route accepts one of several permissions):

| Permission | Routes |
|---|---|
| `temple.view` | `GET …`, `GET …/admins`, `GET …/dashboard` |
| `temple.update` | `PATCH …`, `PATCH …/publish`, `PATCH …/unpublish`, `POST …/images`, `DELETE …/images/:imageId`, `POST …/expense-categories`, `PATCH …/expense-categories/:id` |
| `staff.view` | `GET …/staff`, `GET …/staff/:memberId`, `GET …/shifts` |
| `staff.manage` | `GET …/designations`, `POST …/staff`, `PATCH …/staff/:memberId`, `PATCH …/staff/:memberId/deactivate`, `PATCH …/staff/:memberId/reactivate` |
| `shift.manage` | `POST …/shifts`, `PATCH …/shifts/:shiftId` |
| `attendance.mark_own` | (checked inside a service, see below) |
| `attendance.view` | `GET …/attendance`, `GET …/attendance/monthly-sheet` |
| `attendance.manage` | `GET …/attendance/settings`, `PATCH …/attendance/settings`, `POST …/attendance/qr/rotate`, `GET …/attendance/qr`, `POST …/attendance/manual` |
| `leave.request` | `POST …/leaves`, `GET …/leaves` (any of), `PATCH …/leaves/:leaveId/cancel` (any of) |
| `leave.approve` | `GET …/leaves` (any of), `PATCH …/leaves/:leaveId/approve`, `PATCH …/leaves/:leaveId/reject`, `PATCH …/leaves/:leaveId/cancel` (any of) |
| `inventory.view` | `GET …/inventory/categories`, `GET …/inventory/items`, `GET …/inventory/items/:itemId/movements`, `GET …/inventory/movements` |
| `inventory.manage` | `POST …/inventory/categories`, `PATCH …/inventory/categories/:id`, `POST …/inventory/items`, `PATCH …/inventory/items/:itemId` |
| `stock.in` | (no Phase 1 route; reserved for Phase 2 in-kind donations) |
| `stock.out` | `POST …/inventory/movements` (any of) |
| `stock.adjust` | `POST …/inventory/movements` (any of) |
| `vendor.manage` | `POST …/vendors`, `PATCH …/vendors/:vendorId` |
| `purchase.create` | `POST …/purchases` |
| `purchase.view` | `GET …/vendors`, `GET …/vendors/:vendorId`, `GET …/purchases`, `GET …/purchases/:purchaseId` |
| `asset.view` | `GET …/assets`, `GET …/assets/:assetId`, `GET …/assets/:assetId/verifications` |
| `asset.manage` | `POST …/assets`, `PATCH …/assets/:assetId`, `POST …/assets/:assetId/photos`, `DELETE …/assets/:assetId/photos/:photoId` |
| `asset.verify` | `POST …/assets/:assetId/verifications` |
| `expense.create` | `POST …/expenses`, `GET …/expenses` (any of), `GET …/expenses/:expenseId` (any of), `PATCH …/expenses/:expenseId`, `DELETE …/expenses/:expenseId` |
| `expense.view` | `GET …/expense-categories`, `GET …/expenses` (any of), `GET …/expenses/:expenseId` (any of) |
| `expense.approve` | `PATCH …/expenses/:expenseId/approve`, `PATCH …/expenses/:expenseId/reject` |
| `event.view` | `GET …/events`, `GET …/events/:eventId` |
| `event.manage` | `POST …/events`, `PATCH …/events/:eventId`, `PATCH …/events/:eventId/publish`, `PATCH …/events/:eventId/unpublish` |
| `event.registrations.manage` | `GET …/events/:eventId/registrations`, `PATCH …/events/:eventId/registrations/:regId` |
| `campaign.view` | `GET …/donation-categories`, `GET …/campaigns`, `GET …/campaigns/:campaignId` |
| `campaign.manage` | `POST …/donation-categories`, `PATCH …/donation-categories/:id`, `POST …/campaigns`, `PATCH …/campaigns/:campaignId` (any of), `PATCH …/campaigns/:campaignId/status` (any of), `POST …/campaigns/:campaignId/images`, `DELETE …/campaigns/:campaignId/images/:imageId` |
| `campaign.review` | `GET …/campaign-requests`, `PATCH …/campaigns/:campaignId` (any of), `PATCH …/campaigns/:campaignId/status` (any of), `POST …/campaigns/:campaignId/approve`, `POST …/campaigns/:campaignId/reject` |
| `pledge.view` | `GET …/campaigns/:campaignId/pledges` |
| `pledge.manage` | `PATCH …/pledges/:pledgeId` |
| `hall.manage` | `POST …/halls`, `PATCH …/halls/:hallId`, `POST …/halls/:hallId/slots`, `PATCH …/halls/:hallId/slots/:slotId` |
| `hall.booking.view` | `GET …/halls`, `GET …/halls/:hallId`, `GET …/halls/:hallId/slots`, `GET …/halls/:hallId/availability`, `GET …/hall-bookings` |
| `hall.booking.review` | `POST …/hall-bookings`, `PATCH …/hall-bookings/:bookingId/approve`, `PATCH …/hall-bookings/:bookingId/reject`, `PATCH …/hall-bookings/:bookingId/cancel` |
| `volunteer.view` | `GET …/volunteers`, `GET …/campaigns/:campaignId/volunteers` |
| `volunteer.manage` | `POST …/volunteers`, `PATCH …/volunteers/:id`, `PATCH …/campaigns/:campaignId/volunteers/:applicationId` |
| `devotee.view` | `GET …/devotees` |
| `report.view` | `GET …/reports/attendance`, `GET …/reports/stock`, `GET …/reports/stock-movements`, `GET …/reports/expenses`, `GET …/reports/campaigns`, `GET …/reports/hall-bookings` |
| `report.export` | (checked inside a service, see below) |
| `audit.view` | `GET …/audit-logs` |

Checks made inside a service (not by the route decorator):

| Permission | Check |
|---|---|
| `attendance.mark_own` | `POST /attendance/check-in` and `/check-out`, at the temple named in the QR |
| `stock.out` | `POST …/inventory/movements` with `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED` |
| `stock.adjust` | `POST …/inventory/movements` with `IN_ADJUSTMENT`, `OUT_ADJUSTMENT` |
| `report.export` | Any `?format=xlsx` (reports and the attendance monthly sheet) |
| `staff.manage` | Seeing `salaryAmount` on staff; downloading ID proof files |
| `asset.manage` or `report.view` | Seeing `estimatedValue` on assets |
| `leave.approve` | Seeing everyone's leaves (otherwise only your own) |
| `expense.view` | Seeing everyone's expenses (otherwise only your own); downloading expense bills |
| `purchase.view` | Downloading purchase bills |
| `asset.view` | Downloading asset photos |
| `campaign.manage` / `campaign.review` | Which campaigns you may edit, publish, pause, resume or close (see API.md) |
| Dashboard sections | `attendance.view`, `leave.approve`, `expense.approve`, `campaign.review`, `hall.booking.view`, `volunteer.view`, `inventory.view`, `campaign.view`, `event.view` |

## Starter designations

Created for every new organisation with `isSystem = true`. They are ordinary designations: the Super
Admin can rename them, change their permissions or deactivate them. Every preset includes
`attendance.mark_own` and `leave.request`.

| Designation | Extra permissions |
|---|---|
| **Mantri** (Secretary) | `temple.view`, `staff.view`, `shift.manage`, `attendance.view`, `attendance.manage`, `leave.approve`, `event.view`, `event.manage`, `event.registrations.manage`, `campaign.view`, `campaign.manage`, `campaign.review`, `pledge.view`, `hall.booking.view`, `hall.booking.review`, `volunteer.view`, `volunteer.manage`, `devotee.view`, `report.view` |
| **Koshadhyaksh** (Treasurer) | `temple.view`, `expense.view`, `expense.approve`, `purchase.view`, `inventory.view`, `asset.view`, `campaign.view`, `pledge.view`, `pledge.manage`, `report.view`, `report.export`, `audit.view` |
| **Munim Saab** | `temple.view`, `expense.create`, `expense.view`, `purchase.create`, `purchase.view`, `vendor.manage`, `stock.in`, `stock.out`, `inventory.view`, `campaign.view`, `pledge.view`, `pledge.manage`, `event.registrations.manage`, `hall.booking.view`, `report.view` |
| **Mukhya Pujari** | `temple.view`, `staff.view`, `attendance.view`, `inventory.view`, `stock.out`, `event.view`, `asset.view` |
| **Pujari** | `inventory.view`, `stock.out` |
| **Bhandari** (store keeper) | `inventory.view`, `inventory.manage`, `stock.in`, `stock.out`, `stock.adjust`, `vendor.manage`, `purchase.create`, `purchase.view`, `asset.view` |
| **Bhojanshala Prabandhak** | `inventory.view`, `stock.out` |
| **Karmachari** (general staff) | none |

The presets are defined next to the catalog (`DESIGNATION_PRESETS`). Every organisation gets them
when it is created (`POST /platform/organizations`), and the seed creates them for the demo
organisation.

## How effective permissions are resolved

`PermissionService.getEffective(user, templeId)` returns the set of permission keys a user holds at
one temple:

| User | Effective permissions at the temple |
|---|---|
| `PLATFORM_OWNER` | All (and the guard allows only GET requests) |
| `SUPER_ADMIN` | All, for every temple of their organisation |
| `TEMPLE_ADMIN` | All, if they have an active membership of type `ADMIN` at this temple; otherwise none |
| `STAFF` | The permissions of the designation on their active membership at this temple, only if the designation is active **and** enabled for this temple; otherwise none |
| `DEVOTEE` | None (devotee routes use the role and ownership checks) |

In every case the result is empty when the user is inactive or deleted, the membership is inactive,
the temple is inactive, the temple belongs to another organisation, or the organisation is not
`ACTIVE`.

## Guards and decorators

Four global guards run in this order: rate limit → access token → role → temple permission.

| Decorator | Effect |
|---|---|
| `@Public()` | No access token needed |
| `@OptionalAuth()` | With `@Public()`: reads the caller when a token is sent |
| `@Roles(UserRole.SUPER_ADMIN, …)` | The caller's role must be one of these |
| `@RequirePermission('a', 'b')` | The caller must hold **all** of these at the temple in `:templeId` |
| `@RequireAnyPermission('a', 'b')` | The caller must hold **at least one** |

For a route under `/temples/:templeId/...` the permission guard:

1. loads the temple; another organisation's temple → **404** (so its ID is never confirmed);
2. resolves the caller's effective permissions there; none at all → **404** (staff of one temple
   cannot probe the others);
3. checks the requirement; missing keys → **403 `PERMISSION_DENIED`**, with the keys in `message`;
4. puts the temple and the permission set on the request (`@CurrentTemple()`).

Routes without `:templeId` (`/attendance/check-in`, `/attendance/check-out`) find the temple from the
QR payload in the service and call `PermissionService` with the same rules.

## Why changes apply immediately

- Effective permissions are cached in memory for 60 seconds per `userId:templeId`.
- Whenever designation permissions, a designation's status, a temple's enabled designations, a
  membership or a temple's status changes, the service emits `rbac.changed` and the whole
  organisation's cache is dropped. The next request re-reads the database.
- `GET /auth/me` always returns the current permissions, so the frontend can refresh its menus.

The cache is per process. Phase 1 runs as a single instance (the scheduled jobs also assume this).

## Ending sessions (`tokenVersion`)

The access token carries `tv`, the user's `tokenVersion`. On every request the JWT strategy loads the
user (cached for 30 seconds, and the cache is cleared on every change below) and answers
`401 TOKEN_REVOKED` when the user is inactive or deleted, `tv` is stale, or the organisation is not
`ACTIVE`. `tokenVersion` is increased and the refresh tokens are revoked when:

- a user is deactivated (`/org/users/:id/deactivate`, or a staff member's last membership is
  deactivated);
- a password is reset by an admin or changed by the user;
- the organisation is suspended or archived;
- the user's role changes (a devotee becomes staff).

## Rules for designations

- `PUT /designations/:id/permissions` replaces the whole set. Only catalog keys are accepted. The
  change is audited with before and after.
- A designation that active staff hold cannot be deactivated (`409 DESIGNATION_IN_USE`) unless
  `?reassignTo=<designationId>` moves them, in the same transaction, to another active designation
  that is enabled at every temple involved.
- A designation cannot be removed from a temple's enabled list while staff of that temple hold it
  (`409 DESIGNATION_IN_USE`, listing them).
- Staff can only be given a designation that is active and enabled for their temple
  (`400 DESIGNATION_NOT_ENABLED`).
- Designations are never deleted.
- A new temple enables every designation that is active at that moment. A designation created later
  must be enabled for each temple that should use it.

## Adding a permission for a new feature

1. **Add it to the catalog** in `src/common/permissions/permission-catalog.ts`:

   ```ts
   { group: 'Boli', key: 'boli.manage', label: 'Create and close boli sessions' },
   ```

   The `PermissionKey` type picks it up, so the decorators accept the new key and reject typos at
   compile time.

2. **Guard the route** (it must be under `/temples/:templeId/...`):

   ```ts
   @Post('boli')
   @RequirePermission('boli.manage')
   create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateBoliDto) {
     return this.boli.create(actor, ctx, dto);
   }
   ```

   Inside a service, use `ctx.permissions.has('boli.manage')` for finer checks.

3. **Deploy.** On boot the key is synced into the `permissions` table and appears in
   `GET /permissions`, so the Super Admin panel shows it as a new tick-box for every designation.
   Super Admins and Temple Admins hold it at once; staff get it when the Super Admin ticks it.

4. Optionally add it to a preset in `DESIGNATION_PRESETS` (this affects newly seeded data only) and
   list it in this file.

To retire a permission, remove it from the catalog: the row stays (marked deprecated), it disappears
from `GET /permissions`, and no route checks it any more.
