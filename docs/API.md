# Jain Temple Management API: Phase 1 reference

Backend for the Jain Temple Management Platform (`jain-temple-backend`). It covers organisations,
temples, users, designations and permissions, temple operations (staff, attendance, inventory,
assets, expenses, events), campaigns and pledges (no payments yet), devotees and volunteers, hall
booking requests, the public website, notifications, reports and the audit log.

- **196 endpoints**, JSON over HTTP. All paths below are relative to the API root
  (`http://localhost:3000` in development).
- Interactive docs (Swagger): `/api/docs`.
- Roles, permissions and designations are explained in [RBAC.md](RBAC.md).
- Not in Phase 1: payments, receipts, 80G, boli, mobile apps (see the build spec §16).

## Quick start

```bash
npm install
cp .env.example .env            # set JWT_ACCESS_SECRET
docker compose up -d            # Postgres 16
npm run prisma:deploy           # apply migrations
npm run prisma:seed             # demo data (safe to run again)
npm run start:dev               # http://localhost:3000
```

Seeded logins (organisation slug `demo-jain-trust`):

| Who | Login | Password |
|---|---|---|
| Platform owner | `owner@platform.local` | `Owner@12345` |
| Super Admin | `superadmin@demojaintrust.org` | `SuperAdmin@123` |
| Temple Admin, Shri Parshwanath Jain Mandir | `admin.parshwanath@demojaintrust.org` | `TempleAdmin@123` |
| Temple Admin, Shri Adinath Digambar Jain Mandir | `admin.adinath@demojaintrust.org` | `TempleAdmin@123` |
| Staff: Munim Saab | `munim@demojaintrust.org` | `Staff@1234` |
| Staff: Bhandari | `bhandari@demojaintrust.org` | `Staff@1234` |
| Staff: Koshadhyaksh | `kosh@demojaintrust.org` | `Staff@1234` |
| Staff: Mukhya Pujari | phone `+919900000001` | one-time code |
| Staff: Pujari | phone `+919900000002` | one-time code |
| Devotee: Rahul Jain | phone `+919999900001` | one-time code |

Log in with a password:

```bash
curl -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" \
  -d '{"email":"superadmin@demojaintrust.org","password":"SuperAdmin@123"}'
```

Log in with a phone code (with `OTP_DEV_MODE=true` the code comes back as `devCode`):

```bash
curl -X POST http://localhost:3000/auth/otp/request -H "Content-Type: application/json" \
  -d '{"orgSlug":"demo-jain-trust","phone":"+919999900001"}'
curl -X POST http://localhost:3000/auth/otp/verify -H "Content-Type: application/json" \
  -d '{"orgSlug":"demo-jain-trust","phone":"+919999900001","code":"<devCode>"}'
```

Then send the access token on every call: `Authorization: Bearer <accessToken>`. Call `GET /auth/me`
first: it returns the user's temples and the permissions they hold at each one.

## Conventions

### Authentication

- **Access token:** a JWT valid for 15 minutes, payload `{ sub, role, organizationId, tv }`. Send it as
  `Authorization: Bearer <token>`.
- **Refresh token:** an opaque string valid for 7 days, single use. `POST /auth/refresh` returns a new
  pair and the old refresh token stops working.
- **Sessions can be ended by the server.** After a user is deactivated, their password is changed or
  reset, their role changes, or their organisation is suspended or archived, every existing token
  answers `401 TOKEN_REVOKED` on the very next call. Send the user back to the login screen.
- **Password login** is for Super Admins, Temple Admins and staff with an email. **Phone code login**
  is for devotees, and for staff and Temple Admins whose account has a phone.

### Roles and permissions

There are five fixed roles: `PLATFORM_OWNER`, `SUPER_ADMIN`, `TEMPLE_ADMIN`, `STAFF`, `DEVOTEE`.
Routes under `/temples/:templeId/...` are protected by **permissions** (for example `expense.approve`)
that a user holds at that temple:

- a Super Admin holds every permission at every temple of the organisation;
- a Temple Admin holds every permission at the temples where they are an admin;
- staff hold the permissions of their designation at that temple, which the Super Admin can change
  at any time. Changes apply on the next request, with no new login.

Build menus from `GET /auth/me` → `memberships[].permissions`. A temple outside your organisation, or
one where you hold no permission at all, answers `404 NOT_FOUND`. A temple you can reach, where you
lack the permission for that route, answers `403 PERMISSION_DENIED` with the missing keys in `message`.

### Errors

Every error has the same shape:

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "code": "HALL_SLOT_TAKEN",
  "message": "This hall is already booked for the selected slot and date",
  "path": "/me/hall-bookings",
  "timestamp": "2026-11-10T09:30:00.000Z"
}
```

Use `code` in the frontend, not `message`. For validation errors `code` is `VALIDATION_FAILED` and
`message` is an array of strings.

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400 | A body or query field is missing, malformed or not allowed. `message` is an array. |
| `ORG_REQUIRED` | 400 | The login email exists in more than one organisation; send `orgSlug`. |
| `OTP_INVALID` | 400 | Wrong, used or unknown login code. |
| `OTP_EXPIRED` | 400 | The login code is older than 5 minutes. |
| `DESIGNATION_NOT_ENABLED` | 400 | The designation is inactive or not enabled for this temple. |
| `INVALID_QR` | 400 | The attendance QR is malformed, rotated or from another organisation. |
| `FIELD_LOCKED` | 400 | The field cannot change after a personal campaign was approved. |
| `BAD_REQUEST` | 400 | Another rule refused the request; read `message`. |
| `INVALID_CREDENTIALS` | 401 | Wrong email or password, or an inactive account (same message for both). |
| `TOKEN_REVOKED` | 401 | The session was ended by the server; log in again. |
| `UNAUTHORIZED` | 401 | Missing, malformed or expired token. |
| `ORG_SUSPENDED` | 403 | The organisation is suspended or archived. |
| `PERMISSION_DENIED` | 403 | Your role or permissions do not allow this. |
| `PLAN_LIMIT_REACHED` | 403 | The organisation reached `maxTemples` or `maxStaff`. |
| `SELF_APPROVAL_NOT_ALLOWED` | 403 | You cannot approve or reject your own leave or expense. |
| `OUT_OF_RANGE` | 403 | Check-in from outside the temple's geo-fence; `message` gives the distance. |
| `PERSONAL_CAMPAIGNS_DISABLED` | 403 | The temple does not accept personal campaigns. |
| `NOT_FOUND` | 404 | No such record in your scope (also used for other organisations' records). |
| `DESIGNATION_IN_USE` | 409 | Active staff still hold the designation. |
| `LAST_TEMPLE_ADMIN` | 409 | A temple must keep one active admin. |
| `LEAVE_OVERLAP` | 409 | The dates overlap one of your pending or approved leaves. |
| `ALREADY_CHECKED_IN` | 409 | There is already an attendance record for you today. |
| `NOT_CHECKED_IN` | 409 | Check-out without a check-in today. |
| `INSUFFICIENT_STOCK` | 409 | The stock-out is larger than the stock in hand. |
| `INVALID_STATUS_TRANSITION` | 409 | The record's current status does not allow this action. |
| `CAMPAIGN_NOT_LIVE` | 409 | Pledges are accepted only while a campaign is `LIVE`. |
| `DUPLICATE_PLEDGE` | 409 | The same phone pledged to this campaign in the last 10 minutes. |
| `HALL_SLOT_TAKEN` | 409 | An approved booking exists for that hall, slot and date. |
| `EVENT_FULL` | 409 | The event reached `maxRegistrations`. |
| `CONFLICT` | 409 | Another conflict (a duplicate name, email or phone, for example); read `message`. |
| `FILE_TOO_LARGE` | 413 | The upload is larger than 5 MB. |
| `FILE_TYPE_NOT_ALLOWED` | 415 | Not a JPEG, PNG or WebP (PDF is allowed only for bills and ID proofs). |
| `OTP_TOO_MANY_ATTEMPTS` | 429 | Five wrong tries for one code; request a new one. |
| `TOO_MANY_PENDING_REQUESTS` | 429 | A devotee has 3 campaign requests waiting at this temple. |
| `TOO_MANY_REQUESTS` | 429 | A rate limit was hit; retry later. |
| `INTERNAL_ERROR` | 500 | Unexpected server error. |

### Validation

Bodies and query strings are validated strictly. A field that is not listed for the endpoint is
rejected with `400 VALIDATION_FAILED` (`"property status should not exist"`), so send only the
documented fields.

### Pagination

Every list endpoint accepts `?page=1&pageSize=25` (`pageSize` up to 100) and returns:

```json
{ "items": [], "total": 0, "page": 1, "pageSize": 25 }
```

Dashboards, reports, the attendance monthly sheet and hall availability return one object, not a list.

### Money, quantities, dates, phones

- **Money** is returned as a string with 2 decimals (`"1100.00"`). **Quantities** are strings with up
  to 3 decimals (`"12.5"`). In requests send plain JSON numbers (`1100`, `12.5`).
- **Timestamps** are ISO 8601 in UTC (`"2026-11-10T09:30:00.000Z"`).
- **Date-only fields** (`bookingDate`, `startDate`, `expenseDate`, attendance `date`…) are `"YYYY-MM-DD"`
  and always mean the calendar day in India (`Asia/Kolkata`). "Today", "tomorrow" and month filters
  (`"YYYY-MM"`) follow Indian time too.
- **Times of day** (`startTime`, `endTime`) are `"HH:mm"`, 24-hour, temple local time.
- **Phones** are stored as E.164 (`+919876543210`). Indian 10-digit numbers are accepted and
  normalised.

### Files

Upload with `POST /files` (multipart), then put the returned `id` into the field that needs it
(`coverImageFileId`, `billFileId`, `fileId`…). Temple, campaign, event and hall images and the
organisation logo are public: their `url` can be used in an `<img>` tag (with local storage it is a
path such as `/uploads/...` on the API origin). Bills, ID proofs and asset photos are private and are
read through `GET /files/:fileId/download`.

### Rate limits

| Scope | Limit |
|---|---|
| Every route | 100 requests per minute per IP |
| `/auth/*` except `GET /auth/me` | 20 per minute per IP |
| `POST /auth/otp/request` | 10 per hour per IP, and 3 codes per phone per 10 minutes |
| Public pledges | 5 per hour per IP |
| Public event registrations | 10 per minute per IP |

Over the limit: `429 TOO_MANY_REQUESTS`.

### About the examples

The example requests and responses below are real exchanges recorded from the automated tests
running on the seeded demo data. Lists are cut to their first element or two, long strings (tokens)
are shortened with `…`, and IDs in example URLs are shortened.

## Enum reference

| Enum | Values |
|---|---|
| `UserRole` | `PLATFORM_OWNER`, `SUPER_ADMIN`, `TEMPLE_ADMIN`, `STAFF`, `DEVOTEE` |
| `OrganizationStatus` | `ACTIVE`, `SUSPENDED`, `ARCHIVED` |
| `SubscriptionPlan` | `TRIAL`, `BASIC`, `PRO`, `ENTERPRISE` |
| `OtpPurpose` | `LOGIN`, `VERIFY_PHONE` |
| `PermissionScope` | `ORGANIZATION`, `TEMPLE` |
| `JainSect` | `DIGAMBAR`, `SHWETAMBAR`, `OTHER` |
| `TempleMemberType` | `ADMIN`, `STAFF` |
| `SalaryType` | `MONTHLY`, `DAILY`, `HONORARY`, `NONE` |
| `AttendanceStatus` | `PRESENT`, `LATE`, `HALF_DAY`, `ABSENT`, `ON_LEAVE`, `HOLIDAY` |
| `AttendanceMethod` | `QR`, `MANUAL` |
| `LeaveType` | `CASUAL`, `SICK`, `EMERGENCY`, `OTHER` |
| `LeaveStatus` | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED` |
| `ItemUnit` | `KG`, `GRAM`, `LITRE`, `MILLILITRE`, `PIECE`, `PACKET`, `BOX`, `BUNDLE`, `OTHER` |
| `StockMovementType` | `IN_PURCHASE`, `IN_DONATION`, `IN_ADJUSTMENT`, `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED`, `OUT_ADJUSTMENT` |
| `AssetCategory` | `SILVER`, `GOLD`, `BRASS_COPPER`, `IDOL_ORNAMENT`, `FURNITURE`, `ELECTRONIC`, `VEHICLE`, `OTHER` |
| `AssetStatus` | `IN_USE`, `IN_STORAGE`, `UNDER_REPAIR`, `DISPOSED`, `MISSING` |
| `VerificationResult` | `FOUND`, `DAMAGED`, `MISSING` |
| `PaymentMode` | `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `CARD`, `OTHER` |
| `ExpenseStatus` | `PENDING`, `APPROVED`, `REJECTED` |
| `EventType` | `FESTIVAL`, `PUJA`, `PRAVACHAN`, `SHIBIR`, `YATRA`, `OTHER` |
| `EventRegistrationStatus` | `REGISTERED`, `CANCELLED`, `ATTENDED` |
| `CampaignType` | `TEMPLE`, `PERSONAL` |
| `CampaignOccasion` | `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` |
| `CampaignStatus` | `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, `CANCELLED` |
| `PledgeStatus` | `PLEDGED`, `REMINDED`, `FULFILLED`, `CANCELLED` |
| `VolunteerStatus` | `PENDING`, `ACTIVE`, `INACTIVE`, `REJECTED` |
| `VolunteerApplicationStatus` | `APPLIED`, `APPROVED`, `REJECTED`, `WITHDRAWN` |
| `FollowSource` | `FOLLOWED`, `ADDED_BY_TEMPLE`, `CAMPAIGN`, `BOOKING`, `EVENT`, `VOLUNTEER`, `DONATION` |
| `HallType` | `HALL`, `ROOM`, `DINING_HALL`, `OPEN_AREA`, `OTHER` |
| `HallBookingStatus` | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `COMPLETED` |
| `FilePurpose` | `TEMPLE_IMAGE`, `CAMPAIGN_IMAGE`, `EVENT_IMAGE`, `HALL_IMAGE`, `ASSET_PHOTO`, `EXPENSE_BILL`, `PURCHASE_BILL`, `ID_PROOF`, `AVATAR`, `ORG_LOGO`, `OTHER` |
| `NotificationChannel` | `EMAIL`, `WHATSAPP`, `SMS`, `IN_APP` |
| `NotificationStatus` | `PENDING`, `SENT`, `FAILED` |

## Endpoints

- [Authentication](#authentication) (7)
- [Platform (PLATFORM_OWNER)](#platform-platformowner) (7)
- [Organisation (SUPER_ADMIN)](#organisation-superadmin) (10)
- [RBAC: permissions and designations](#rbac-permissions-and-designations) (8)
- [Temples](#temples) (15)
- [Staff and shifts](#staff-and-shifts) (9)
- [Attendance and leave](#attendance-and-leave) (15)
- [Inventory, vendors and purchases](#inventory-vendors-and-purchases) (16)
- [Assets](#assets) (8)
- [Expenses](#expenses) (10)
- [Events (temple side)](#events-temple-side) (8)
- [Campaigns, donation categories and pledges (temple side)](#campaigns-donation-categories-and-pledges-temple-side) (15)
- [Halls and bookings (temple side)](#halls-and-bookings-temple-side) (13)
- [Volunteers and devotees (temple side)](#volunteers-and-devotees-temple-side) (6)
- [Devotee self-service (/me)](#devotee-self-service-me) (24)
- [Public website](#public-website) (11)
- [Dashboards and reports](#dashboards-and-reports) (9)
- [Audit log](#audit-log) (2)
- [Files](#files) (2)
- [Health](#health) (1)

---

## Authentication

| Method | Path | Summary |
|---|---|---|
| POST | `/auth/login` | Log in with email and password (orgSlug needed if the email is in several orgs) |
| POST | `/auth/otp/request` | Send a 6-digit login code to a phone (3 per phone per 10 min, 10 per IP per hour) |
| POST | `/auth/otp/verify` | Verify a phone code: logs in, or signs up a new devotee (firstName + acceptTerms) |
| POST | `/auth/refresh` | Rotate a refresh token for a new token pair |
| POST | `/auth/logout` | Revoke a refresh token |
| POST | `/auth/change-password` | Change my password; ends my other sessions and returns new tokens |
| GET | `/auth/me` | Me: user, organisation, temple memberships with permissions, volunteer flag |

### POST `/auth/login`

Log in with email and password (orgSlug needed if the email is in several orgs)

**Access:** Public.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `email` | string | yes | e.g. `superadmin@demojaintrust.org` |
| `password` | string | yes | e.g. `SuperAdmin@123` |
| `orgSlug` | string | no | Required only when the same email exists in more than one organisation. e.g. `demo-jain-trust` |

**Example request:** `POST /auth/login`

```json
{
  "email": "admin.parshwanath@demojaintrust.org",
  "password": "TempleAdmin@123"
}
```

**Response 200**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0NWU0ZDZiMi0…",
  "refreshToken": "NDVlNGQ2YjItMjA2OS00N2M0LWI4NjYtMzkzOTE1ZjQ0YmQy.cdf9d7cd4be…",
  "expiresIn": "15m",
  "user": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "role": "TEMPLE_ADMIN",
    "email": "admin.parshwanath@demojaintrust.org",
    "phone": null,
    "phoneVerified": false,
    "firstName": "Ashok",
    "lastName": "Jain",
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": "2026-11-10T05:36:49.974Z",
    "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
    "createdAt": "2026-11-10T05:36:18.103Z",
    "updatedAt": "2026-11-10T05:36:49.977Z"
  }
}
```

**Errors**

- `400 ORG_REQUIRED`: The email exists in more than one organisation; send `orgSlug`.
- `400 VALIDATION_FAILED`: e.g. "property extra should not exist"
- `401 INVALID_CREDENTIALS`: Wrong email or password, or an inactive account.
- `403 ORG_SUSPENDED`: The organisation is suspended or archived.

### POST `/auth/otp/request`

Send a 6-digit login code to a phone (3 per phone per 10 min, 10 per IP per hour)

**Access:** Public.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `orgSlug` | string | yes | e.g. `demo-jain-trust` |
| `phone` | string | yes | E.164; Indian 10-digit numbers are accepted. e.g. `+919999900001` |

**Example request:** `POST /auth/otp/request`

```json
{
  "orgSlug": "demo-jain-trust",
  "phone": "9888988887"
}
```

**Response 200**

```json
{
  "sent": true,
  "expiresInSeconds": 300,
  "devCode": "341533"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `403 ORG_SUSPENDED`: The organisation is suspended or archived.
- `404 NOT_FOUND`: Unknown organisation slug.
- `429 TOO_MANY_REQUESTS`: More than 3 codes for this phone in 10 minutes, or 10 requests from this IP in an hour.

### POST `/auth/otp/verify`

Verify a phone code: logs in, or signs up a new devotee (firstName + acceptTerms)

If the phone has no account yet, a `DEVOTEE` account is created; this needs `firstName` and `acceptTerms: true`. When they are missing the call fails with `VALIDATION_FAILED` and the code stays valid, so the app can ask for the name and call again.

**Access:** Public.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `orgSlug` | string | yes | e.g. `demo-jain-trust` |
| `phone` | string | yes | E.164; Indian 10-digit numbers are accepted. e.g. `+919999900001` |
| `code` | string | yes | e.g. `482913` |
| `firstName` | string | no | Required when the phone has no account yet. e.g. `Rahul` |
| `lastName` | string | no | e.g. `Jain` |
| `acceptTerms` | boolean | no | Must be true when creating a new account. e.g. `true` |

**Example request:** `POST /auth/otp/verify`

```json
{
  "orgSlug": "demo-jain-trust",
  "phone": "+919900000001",
  "code": "340155"
}
```

**Response 200**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIzMGQzZWY3MC0…",
  "refreshToken": "MzBkM2VmNzAtN2I0ZS00YmY1LWE5MmYtYTJjM2U1NTI4Y2Jk.d6d71247580…",
  "expiresIn": "15m",
  "user": {
    "id": "30d3ef70-7b4e-4bf5-a92f-a2c3e5528cbd",
    "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "role": "STAFF",
    "email": null,
    "phone": "+919900000001",
    "phoneVerified": true,
    "firstName": "Suresh",
    "lastName": "Sharma",
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": "2026-11-10T05:36:53.300Z",
    "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
    "createdAt": "2026-11-10T05:36:18.508Z",
    "updatedAt": "2026-11-10T05:36:53.303Z"
  }
}
```

**Errors**

- `400 OTP_EXPIRED`: The code is older than 5 minutes.
- `400 OTP_INVALID`: Wrong, used or unknown code.
- `400 VALIDATION_FAILED`: e.g. "firstName and acceptTerms: true are required to create an account"
- `401 INVALID_CREDENTIALS`: The account is inactive, or its role may not log in with a phone code.
- `429 OTP_TOO_MANY_ATTEMPTS`: Five wrong tries; request a new code.

### POST `/auth/refresh`

Rotate a refresh token for a new token pair.

**Access:** Public.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `refreshToken` | string | yes | The opaque refresh token issued at login |

**Example request:** `POST /auth/refresh`

```json
{
  "refreshToken": "ZjBiOTVhN2MtMDc1OS00MjZhLWI2NmUtZWU1ZmE0NDI5YTMy.416020865ff…"
}
```

**Response 200**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmMGI5NWE3Yy0…",
  "refreshToken": "ZjBiOTVhN2MtMDc1OS00MjZhLWI2NmUtZWU1ZmE0NDI5YTMy.9d4eb4fb326…",
  "expiresIn": "15m"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 TOKEN_REVOKED`: The account is no longer active.
- `401 UNAUTHORIZED`: Unknown, already used or expired refresh token.
- `403 ORG_SUSPENDED`: The organisation is suspended or archived.

### POST `/auth/logout`

Revoke a refresh token.

**Access:** Public.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `refreshToken` | string | yes | The opaque refresh token issued at login |

**Example request:** `POST /auth/logout`

```json
{
  "refreshToken": "NGZmNGFkMGQtYTE4Ny00NTFiLTgxNmUtYTI0MjA4ZTJlNTIy.de35b56a8e0…"
}
```

**Response 200**

```json
{
  "success": true
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.

### POST `/auth/change-password`

Change my password; ends my other sessions and returns new tokens.

**Access:** Any logged-in user who has a password.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `currentPassword` | string | yes | e.g. `TempleAdmin@123` |
| `newPassword` | string | yes | e.g. `NewSecret@2026`. min 8 chars |

**Example request:** `POST /auth/change-password`

```json
{
  "currentPassword": "SuperAdmin@123",
  "newPassword": "SuperAdmin@123"
}
```

**Response 200**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJjYTc4YmRmZS0…",
  "refreshToken": "Y2E3OGJkZmUtNGI2Ny00MzNjLWJiYzAtYWJmZGIzZjdjYTBj.58b7c6e4983…",
  "expiresIn": "15m"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 INVALID_CREDENTIALS`: Wrong current password, or the account has no password.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).

### GET `/auth/me`

Me: user, organisation, temple memberships with permissions, volunteer flag.

**Access:** Any logged-in user.

**Example request:** `GET /auth/me`

**Response 200**

```json
{
  "user": {
    "id": "a081883e-b984-4d64-9df2-c1f71e6114fb",
    "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "role": "TEMPLE_ADMIN",
    "email": "ta990400@demojaintrust.org",
    "phone": null,
    "phoneVerified": false,
    "firstName": "Ashok",
    "lastName": null,
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": "2026-11-10T05:36:31.063Z",
    "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
    "createdAt": "2026-11-10T05:36:30.849Z",
    "updatedAt": "2026-11-10T05:36:31.066Z"
  },
  "organization": {
    "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "name": "Shri Jain Shwetambar Trust (Demo)",
    "slug": "demo-jain-trust"
  },
  "memberships": [
    {
      "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
      "templeName": "Smoke Mandir 990400",
      "templeSlug": "smoke-mandir-990400",
      "memberType": "ADMIN",
      "designation": null,
      "permissions": [
        "asset.manage",
        "asset.verify",
        "asset.view"
      ]
    }
  ],
  "isVolunteer": false,
  "followingCount": 0
}
```

**Errors**

- `401 TOKEN_REVOKED`: e.g. "This session has ended; please log in again"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).

---

## Platform (PLATFORM_OWNER)

Organisations are created and managed by the platform owner (the developer team).

| Method | Path | Summary |
|---|---|---|
| POST | `/platform/organizations` | Create an organisation and its first Super Admin (slug auto-generated) |
| GET | `/platform/organizations` | List organisations (filters: status, plan, search) |
| GET | `/platform/organizations/{id}` | Get one organisation |
| PATCH | `/platform/organizations/{id}` | Update an organisation |
| PATCH | `/platform/organizations/{id}/suspend` | Suspend: ends every session in the organisation |
| PATCH | `/platform/organizations/{id}/reactivate` | Reactivate a suspended organisation (individually deactivated users stay deactivated) |
| DELETE | `/platform/organizations/{id}` | Archive an organisation (the demo organisation cannot be archived) |

### POST `/platform/organizations`

Create an organisation and its first Super Admin (slug auto-generated)

**Access:** Role `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Shri Jain Shwetambar Trust` |
| `contactEmail` | string | yes | e.g. `office@jaintrust.org` |
| `contactPhone` | string | no | e.g. `+919800000000` |
| `plan` | enum: `TRIAL`, `BASIC`, `PRO`, `ENTERPRISE` | no |  |
| `maxTemples` | number | no | e.g. `5` |
| `maxStaff` | number | no | e.g. `100` |
| `superAdmin` | object | yes |  |
| `superAdmin.email` | string | yes | e.g. `superadmin@demojaintrust.org` |
| `superAdmin.password` | string | yes | e.g. `SuperAdmin@123`. min 8 chars |
| `superAdmin.firstName` | string | yes | e.g. `Mahendra` |
| `superAdmin.lastName` | string | no | e.g. `Jain` |
| `superAdmin.phone` | string | no | e.g. `+919800000000` |

**Example request:** `POST /platform/organizations`

```json
{
  "name": "Coverage Trust",
  "contactEmail": "office@coveragetrust.org",
  "superAdmin": {
    "email": "sa@coveragetrust.org",
    "password": "SuperAdmin@123",
    "firstName": "Coverage"
  }
}
```

**Response 201**

```json
{
  "id": "f606f717-997f-4443-9ce7-d0a3a986a474",
  "name": "Coverage Trust",
  "slug": "coverage-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@coveragetrust.org",
  "contactPhone": null,
  "addressLine": null,
  "city": null,
  "state": null,
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "TRIAL",
  "maxTemples": 5,
  "maxStaff": 100,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": false,
  "createdAt": "2026-11-10T05:37:01.118Z",
  "updatedAt": "2026-11-10T05:37:01.118Z",
  "superAdmin": {
    "id": "4372a1f6-4216-4886-a32d-b0d53ca064d8",
    "organizationId": "f606f717-997f-4443-9ce7-d0a3a986a474",
    "role": "SUPER_ADMIN",
    "email": "sa@coveragetrust.org",
    "phone": null,
    "phoneVerified": false,
    "firstName": "Coverage",
    "lastName": null,
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": null,
    "createdById": "6532ac8e-5acb-4137-a873-5191aaf9f26e",
    "createdAt": "2026-11-10T05:37:01.123Z",
    "updatedAt": "2026-11-10T05:37:01.123Z"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/platform/organizations`

List organisations (filters: status, plan, search)

**Access:** Role `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `ACTIVE`, `SUSPENDED`, `ARCHIVED` |  |
| `plan` | enum: `TRIAL`, `BASIC`, `PRO`, `ENTERPRISE` |  |
| `search` | string | e.g. `jain` |

**Example request:** `GET /platform/organizations?search=demo`

**Response 200**

```json
{
  "items": [
    {
      "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "name": "Shri Jain Shwetambar Trust (Demo)",
      "slug": "demo-jain-trust",
      "legalName": null,
      "registrationNumber": null,
      "panNumber": null,
      "eightyGNumber": null,
      "twelveANumber": null,
      "contactEmail": "office@demojaintrust.org",
      "contactPhone": "+917312345678",
      "addressLine": null,
      "city": "Indore",
      "state": "Madhya Pradesh",
      "pincode": null,
      "logoFileId": null,
      "status": "ACTIVE",
      "plan": "PRO",
      "maxTemples": 10,
      "maxStaff": 200,
      "suspendedAt": null,
      "suspendedReason": null,
      "isDemo": true,
      "createdAt": "2026-11-10T05:36:17.534Z",
      "updatedAt": "2026-11-10T05:36:17.534Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "This action requires one of: PLATFORM_OWNER"

### GET `/platform/organizations/{id}`

Get one organisation.

**Access:** Role `PLATFORM_OWNER`.

**Example request:** `GET /platform/organizations/f606f717…`

**Response 200**

```json
{
  "id": "f606f717-997f-4443-9ce7-d0a3a986a474",
  "name": "Coverage Trust",
  "slug": "coverage-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@coveragetrust.org",
  "contactPhone": null,
  "addressLine": null,
  "city": null,
  "state": null,
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "TRIAL",
  "maxTemples": 5,
  "maxStaff": 100,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": false,
  "createdAt": "2026-11-10T05:37:01.118Z",
  "updatedAt": "2026-11-10T05:37:01.118Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/platform/organizations/{id}`

Update an organisation.

**Access:** Role `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Shri Jain Shwetambar Trust` |
| `contactEmail` | string | no | e.g. `office@jaintrust.org` |
| `contactPhone` | string | no | e.g. `+919800000000` |
| `plan` | enum: `TRIAL`, `BASIC`, `PRO`, `ENTERPRISE` | no |  |
| `maxTemples` | number | no | e.g. `10` |
| `maxStaff` | number | no | e.g. `200` |

**Example request:** `PATCH /platform/organizations/7a928aa9…`

```json
{
  "maxTemples": 10
}
```

**Response 200**

```json
{
  "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@demojaintrust.org",
  "contactPhone": "+917312345678",
  "addressLine": null,
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "PRO",
  "maxTemples": 10,
  "maxStaff": 200,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": true,
  "createdAt": "2026-11-10T05:36:17.534Z",
  "updatedAt": "2026-11-10T05:36:32.181Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/platform/organizations/{id}/suspend`

Suspend: ends every session in the organisation.

**Access:** Role `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | string | yes | e.g. `Subscription unpaid for 30 days` |

**Example request:** `PATCH /platform/organizations/7a928aa9…/suspend`

```json
{
  "reason": "smoke test"
}
```

**Response 200**

```json
{
  "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@demojaintrust.org",
  "contactPhone": "+917312345678",
  "addressLine": null,
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": null,
  "logoFileId": null,
  "status": "SUSPENDED",
  "plan": "PRO",
  "maxTemples": 10,
  "maxStaff": 200,
  "suspendedAt": "2026-11-10T05:36:29.592Z",
  "suspendedReason": "smoke test",
  "isDemo": true,
  "createdAt": "2026-11-10T05:36:17.534Z",
  "updatedAt": "2026-11-10T05:36:29.595Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 CONFLICT`: Only an active organisation can be suspended.

### PATCH `/platform/organizations/{id}/reactivate`

Reactivate a suspended organisation (individually deactivated users stay deactivated)

**Access:** Role `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | string | no | e.g. `Payment received` |

**Example request:** `PATCH /platform/organizations/7a928aa9…/reactivate`

```json
{}
```

**Response 200**

```json
{
  "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@demojaintrust.org",
  "contactPhone": "+917312345678",
  "addressLine": null,
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "PRO",
  "maxTemples": 10,
  "maxStaff": 200,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": true,
  "createdAt": "2026-11-10T05:36:17.534Z",
  "updatedAt": "2026-11-10T05:36:29.794Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 CONFLICT`: Only a suspended organisation can be reactivated.

### DELETE `/platform/organizations/{id}`

Archive an organisation (the demo organisation cannot be archived)

**Access:** Role `PLATFORM_OWNER`.

**Example request:** `DELETE /platform/organizations/f606f717…`

**Response 200**

```json
{
  "id": "f606f717-997f-4443-9ce7-d0a3a986a474",
  "name": "Coverage Trust",
  "slug": "coverage-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@coveragetrust.org",
  "contactPhone": null,
  "addressLine": null,
  "city": null,
  "state": null,
  "pincode": null,
  "logoFileId": null,
  "status": "ARCHIVED",
  "plan": "TRIAL",
  "maxTemples": 5,
  "maxStaff": 100,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": false,
  "createdAt": "2026-11-10T05:37:01.118Z",
  "updatedAt": "2026-11-10T05:37:01.160Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: The demo organisation cannot be archived.
- `404 NOT_FOUND`: No such record in your scope.
- `409 CONFLICT`: Already archived.

---

## Organisation (SUPER_ADMIN)

The Super Admin’s own organisation. The organisation always comes from the token.

| Method | Path | Summary |
|---|---|---|
| GET | `/org` | My organisation profile |
| PATCH | `/org` | Update the profile: legal name, registration, PAN, 80G, 12A, address, logo |
| GET | `/org/users` | Users of my organisation (filters: role, isActive, q) |
| POST | `/org/super-admins` | Add another Super Admin |
| PATCH | `/org/users/{id}/deactivate` | Deactivate a user (not yourself); ends their sessions |
| PATCH | `/org/users/{id}/reactivate` | Reactivate a user |
| POST | `/org/users/{id}/reset-password` | Set a temporary password (returned once), end sessions, notify the user |
| GET | `/org/donation-categories` | Organisation-wide donation categories |
| POST | `/org/donation-categories` | Add an organisation-wide donation category |
| PATCH | `/org/donation-categories/{id}` | Edit an organisation-wide donation category |

### GET `/org`

My organisation profile.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `GET /org`

**Response 200**

```json
{
  "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "legalName": null,
  "registrationNumber": null,
  "panNumber": null,
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@demojaintrust.org",
  "contactPhone": "+917312345678",
  "addressLine": null,
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "PRO",
  "maxTemples": 10,
  "maxStaff": 200,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": true,
  "createdAt": "2026-11-10T05:36:17.534Z",
  "updatedAt": "2026-11-10T05:36:29.794Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### PATCH `/org`

Update the profile: legal name, registration, PAN, 80G, 12A, address, logo.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Shri Jain Shwetambar Trust` |
| `legalName` | string | no | e.g. `Shri Jain Shwetambar Murtipujak Trust` |
| `registrationNumber` | string | no | e.g. `E/1234/Indore` |
| `panNumber` | string | no | e.g. `AAATS1234K` |
| `eightyGNumber` | string | no | e.g. `AAATS1234KF20214` |
| `twelveANumber` | string | no | e.g. `AAATS1234KE20214` |
| `contactEmail` | string | no | e.g. `office@demojaintrust.org` |
| `contactPhone` | string | no | e.g. `+917312345678` |
| `addressLine` | string | no | e.g. `12, Jawahar Marg` |
| `city` | string | no | e.g. `Indore` |
| `state` | string | no | e.g. `Madhya Pradesh` |
| `pincode` | string | no | e.g. `452002` |
| `logoFileId` | uuid | no | An uploaded ORG_LOGO file |

**Example request:** `PATCH /org`

```json
{
  "legalName": "Shri Jain Shwetambar Murtipujak Trust",
  "panNumber": "AAATS1234K"
}
```

**Response 200**

```json
{
  "id": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "legalName": "Shri Jain Shwetambar Murtipujak Trust",
  "registrationNumber": null,
  "panNumber": "AAATS1234K",
  "eightyGNumber": null,
  "twelveANumber": null,
  "contactEmail": "office@demojaintrust.org",
  "contactPhone": "+917312345678",
  "addressLine": null,
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": null,
  "logoFileId": null,
  "status": "ACTIVE",
  "plan": "PRO",
  "maxTemples": 10,
  "maxStaff": 200,
  "suspendedAt": null,
  "suspendedReason": null,
  "isDemo": true,
  "createdAt": "2026-11-10T05:36:17.534Z",
  "updatedAt": "2026-11-10T05:37:01.213Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/org/users`

Users of my organisation (filters: role, isActive, q)

**Access:** Role `SUPER_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `role` | enum: `PLATFORM_OWNER`, `SUPER_ADMIN`, `TEMPLE_ADMIN`, `STAFF`, `DEVOTEE` |  |
| `isActive` | boolean | e.g. `true` |
| `q` | string | Search name, email or phone. e.g. `jain` |

**Example request:** `GET /org/users?role=STAFF`

**Response 200**

```json
{
  "items": [
    {
      "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "role": "STAFF",
      "email": "bhandari@demojaintrust.org",
      "phone": null,
      "phoneVerified": false,
      "firstName": "Dinesh",
      "lastName": "Jain",
      "avatarFileId": null,
      "isActive": true,
      "isDeleted": false,
      "deletedAt": null,
      "lastLoginAt": null,
      "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
      "createdAt": "2026-11-10T05:36:18.700Z",
      "updatedAt": "2026-11-10T05:36:29.601Z"
    }
  ],
  "total": 6,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/org/super-admins`

Add another Super Admin.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `email` | string | yes | e.g. `trustee2@demojaintrust.org` |
| `password` | string | yes | e.g. `Trustee@2026`. min 8 chars |
| `firstName` | string | yes | e.g. `Sanjay` |
| `lastName` | string | no | e.g. `Shah` |
| `phone` | string | no | e.g. `+919800000010` |

**Example request:** `POST /org/super-admins`

```json
{
  "email": "trustee2@demojaintrust.org",
  "password": "Trustee@2026",
  "firstName": "Sanjay",
  "lastName": "Shah"
}
```

**Response 201**

```json
{
  "id": "73ca0094-0d74-46ae-99f5-924afa01e160",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "role": "SUPER_ADMIN",
  "email": "trustee2@demojaintrust.org",
  "phone": null,
  "phoneVerified": false,
  "firstName": "Sanjay",
  "lastName": "Shah",
  "avatarFileId": null,
  "isActive": true,
  "isDeleted": false,
  "deletedAt": null,
  "lastLoginAt": null,
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:37:01.385Z",
  "updatedAt": "2026-11-10T05:37:01.385Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### PATCH `/org/users/{id}/deactivate`

Deactivate a user (not yourself); ends their sessions.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `PATCH /org/users/30d3ef70…/deactivate`

**Response 200**

```json
{
  "id": "30d3ef70-7b4e-4bf5-a92f-a2c3e5528cbd",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "role": "STAFF",
  "email": null,
  "phone": "+919900000001",
  "phoneVerified": true,
  "firstName": "Suresh",
  "lastName": "Sharma",
  "avatarFileId": null,
  "isActive": false,
  "isDeleted": false,
  "deletedAt": null,
  "lastLoginAt": "2026-11-10T05:36:54.321Z",
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:18.508Z",
  "updatedAt": "2026-11-10T05:36:54.376Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You cannot deactivate yourself.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/org/users/{id}/reactivate`

Reactivate a user.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `PATCH /org/users/30d3ef70…/reactivate`

**Response 200**

```json
{
  "id": "30d3ef70-7b4e-4bf5-a92f-a2c3e5528cbd",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "role": "STAFF",
  "email": null,
  "phone": "+919900000001",
  "phoneVerified": true,
  "firstName": "Suresh",
  "lastName": "Sharma",
  "avatarFileId": null,
  "isActive": true,
  "isDeleted": false,
  "deletedAt": null,
  "lastLoginAt": "2026-11-10T05:36:54.321Z",
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:18.508Z",
  "updatedAt": "2026-11-10T05:36:54.415Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### POST `/org/users/{id}/reset-password`

Set a temporary password (returned once), end sessions, notify the user.

The temporary password is returned once in this response; hand it to the user. The notification they receive does not contain it.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `POST /org/users/a081883e…/reset-password`

**Response 201**

```json
{
  "temporaryPassword": "ah5n-nWZz-9k72"
}
```

**Errors**

- `400 BAD_REQUEST`: e.g. "This account logs in with a phone code and has no password"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/org/donation-categories`

Organisation-wide donation categories.

**Access:** Role `SUPER_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /org/donation-categories`

**Response 200**

```json
{
  "items": [
    {
      "id": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": null,
      "name": "Jeev Daya 999595",
      "description": null,
      "isActive": true,
      "sortOrder": 0,
      "createdAt": "2026-11-10T05:36:40.064Z",
      "scope": "ORGANIZATION"
    }
  ],
  "total": 7,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/org/donation-categories`

Add an organisation-wide donation category.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Jeev Daya` |
| `description` | string | no | e.g. `Care for animals and birds` |
| `sortOrder` | number | no | e.g. `4` |

**Example request:** `POST /org/donation-categories`

```json
{
  "name": "Jeev Daya 999595"
}
```

**Response 201**

```json
{
  "id": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": null,
  "name": "Jeev Daya 999595",
  "description": null,
  "isActive": true,
  "sortOrder": 0,
  "createdAt": "2026-11-10T05:36:40.064Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `409 CONFLICT`: e.g. "A donation category with this name already exists"

### PATCH `/org/donation-categories/{id}`

Edit an organisation-wide donation category.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Jeev Daya` |
| `description` | string | no | e.g. `Care for animals and birds` |
| `sortOrder` | number | no | e.g. `4` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /org/donation-categories/e7e0c65d…`

```json
{
  "description": "General temple fund"
}
```

**Response 200**

```json
{
  "id": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": null,
  "name": "Jeev Daya 999595",
  "description": "General temple fund",
  "isActive": true,
  "sortOrder": 0,
  "createdAt": "2026-11-10T05:36:40.064Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

---

## RBAC: permissions and designations

See [RBAC.md](RBAC.md) for the model.

| Method | Path | Summary |
|---|---|---|
| GET | `/permissions` | Permission catalog grouped by group (read-only; deprecated keys excluded) |
| GET | `/designations` | Designations with memberCount and templeCount |
| POST | `/designations` | Create a designation |
| GET | `/designations/{id}` | Get one designation with its permission keys |
| PATCH | `/designations/{id}` | Rename, describe or reorder a designation |
| PUT | `/designations/{id}/permissions` | Replace the permission set; applies immediately to everyone holding it |
| PATCH | `/designations/{id}/deactivate` | Deactivate; 409 DESIGNATION_IN_USE while held unless ?reassignTo= |
| PATCH | `/designations/{id}/reactivate` | Reactivate a designation |

### GET `/permissions`

Permission catalog grouped by group (read-only; deprecated keys excluded)

**Access:** Role `SUPER_ADMIN` or `TEMPLE_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /permissions`

**Response 200**

```json
{
  "items": [
    {
      "group": "Assets",
      "permissions": [
        {
          "key": "asset.manage",
          "label": "Add and edit assets",
          "group": "Assets",
          "description": null,
          "scope": "TEMPLE"
        },
        {
          "key": "asset.verify",
          "label": "Record asset verification",
          "group": "Assets",
          "description": null,
          "scope": "TEMPLE"
        },
        {
          "key": "asset.view",
          "label": "View asset register",
          "group": "Assets",
          "description": null,
          "scope": "TEMPLE"
        }
      ]
    }
  ],
  "total": 12,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/designations`

Designations with memberCount and templeCount.

**Access:** Role `SUPER_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |
| `q` | string | e.g. `pujari` |

**Example request:** `GET /designations?q=pujari`

**Response 200**

```json
{
  "items": [
    {
      "id": "7152ec6d-e0d3-4aed-91da-e31be320c3ca",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "name": "Mukhya Pujari",
      "slug": "mukhya-pujari",
      "description": "Head priest",
      "isSystem": true,
      "isActive": true,
      "sortOrder": 4,
      "createdAt": "2026-11-10T05:36:17.782Z",
      "updatedAt": "2026-11-10T05:36:17.782Z",
      "permissionKeys": [
        "asset.view",
        "attendance.mark_own",
        "attendance.view"
      ],
      "memberCount": 1,
      "templeCount": 7
    }
  ],
  "total": 4,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/designations`

Create a designation.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Sevak` |
| `description` | string | no | e.g. `Helps with daily seva` |
| `permissionKeys` | string[] | no |  |

**Example request:** `POST /designations`

```json
{
  "name": "Munim 992474",
  "permissionKeys": [
    "attendance.mark_own",
    "leave.request",
    "expense.create"
  ]
}
```

**Response 201**

```json
{
  "id": "061f77de-349e-44ee-94c5-c9d561457e12",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Munim 992474",
  "slug": "munim-992474",
  "description": null,
  "isSystem": false,
  "isActive": true,
  "sortOrder": 12,
  "createdAt": "2026-11-10T05:36:32.525Z",
  "updatedAt": "2026-11-10T05:36:32.525Z",
  "permissionKeys": [
    "attendance.mark_own",
    "expense.create",
    "expense.view"
  ],
  "memberCount": 0,
  "templeCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "Unknown permission keys: nope.key"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `409 CONFLICT`: e.g. "A designation with this name already exists"

### GET `/designations/{id}`

Get one designation with its permission keys.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `GET /designations/f2e7111c…`

**Response 200**

```json
{
  "id": "f2e7111c-3630-48a0-9b73-2ec216cac2e0",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Coverage Sevak",
  "slug": "coverage-sevak",
  "description": null,
  "isSystem": false,
  "isActive": true,
  "sortOrder": 16,
  "createdAt": "2026-11-10T05:37:01.548Z",
  "updatedAt": "2026-11-10T05:37:01.548Z",
  "permissionKeys": [
    "leave.request"
  ],
  "memberCount": 0,
  "templeCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/designations/{id}`

Rename, describe or reorder a designation.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Sevak` |
| `description` | string | no | e.g. `Helps with daily seva` |
| `sortOrder` | number | no | e.g. `3` |

**Example request:** `PATCH /designations/f2e7111c…`

```json
{
  "description": "Helps with seva",
  "sortOrder": 20
}
```

**Response 200**

```json
{
  "id": "f2e7111c-3630-48a0-9b73-2ec216cac2e0",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Coverage Sevak",
  "slug": "coverage-sevak",
  "description": "Helps with seva",
  "isSystem": false,
  "isActive": true,
  "sortOrder": 20,
  "createdAt": "2026-11-10T05:37:01.548Z",
  "updatedAt": "2026-11-10T05:37:01.600Z",
  "permissionKeys": [
    "leave.request"
  ],
  "memberCount": 0,
  "templeCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PUT `/designations/{id}/permissions`

Replace the permission set; applies immediately to everyone holding it.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `permissionKeys` | string[] | yes |  |

**Example request:** `PUT /designations/cd2d774c…/permissions`

```json
{
  "permissionKeys": [
    "attendance.mark_own",
    "leave.request",
    "inventory.view"
  ]
}
```

**Response 200**

```json
{
  "id": "cd2d774c-3138-4652-869f-aec173763cc0",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Pujari 990400",
  "slug": "pujari-990400",
  "description": null,
  "isSystem": false,
  "isActive": true,
  "sortOrder": 9,
  "createdAt": "2026-11-10T05:36:30.455Z",
  "updatedAt": "2026-11-10T05:36:30.455Z",
  "permissionKeys": [
    "attendance.mark_own",
    "inventory.view",
    "leave.request"
  ],
  "memberCount": 1,
  "templeCount": 2
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/designations/{id}/deactivate`

Deactivate; 409 DESIGNATION_IN_USE while held unless ?reassignTo=.

**Access:** Role `SUPER_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `reassignTo` | uuid | Move active staff holding it to this designation |

**Example request:** `PATCH /designations/f2e7111c…/deactivate`

**Response 200**

```json
{
  "id": "f2e7111c-3630-48a0-9b73-2ec216cac2e0",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Coverage Sevak",
  "slug": "coverage-sevak",
  "description": "Helps with seva",
  "isSystem": false,
  "isActive": false,
  "sortOrder": 20,
  "createdAt": "2026-11-10T05:37:01.548Z",
  "updatedAt": "2026-11-10T05:37:01.634Z",
  "permissionKeys": [
    "leave.request"
  ],
  "memberCount": 0,
  "templeCount": 0
}
```

**Errors**

- `400 DESIGNATION_NOT_ENABLED`: `reassignTo` is not enabled at every temple where the designation is held.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 DESIGNATION_IN_USE`: Active staff hold it; pass `?reassignTo=<designationId>`.

### PATCH `/designations/{id}/reactivate`

Reactivate a designation.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `PATCH /designations/f2e7111c…/reactivate`

**Response 200**

```json
{
  "id": "f2e7111c-3630-48a0-9b73-2ec216cac2e0",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Coverage Sevak",
  "slug": "coverage-sevak",
  "description": "Helps with seva",
  "isSystem": false,
  "isActive": true,
  "sortOrder": 20,
  "createdAt": "2026-11-10T05:37:01.548Z",
  "updatedAt": "2026-11-10T05:37:01.664Z",
  "permissionKeys": [
    "leave.request"
  ],
  "memberCount": 0,
  "templeCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

---

## Temples

| Method | Path | Summary |
|---|---|---|
| POST | `/temples` | Create a temple (plan limit; adds attendance settings, designations, default categories) |
| GET | `/temples` | Super Admin: all temples; others: temples where they are members |
| GET | `/temples/{templeId}` | Temple profile and settings |
| PATCH | `/temples/{templeId}` | Edit the temple profile (slug only by Super Admin) |
| PATCH | `/temples/{templeId}/publish` | Show the temple on the public website |
| PATCH | `/temples/{templeId}/unpublish` | Hide the temple from the public website |
| PATCH | `/temples/{templeId}/deactivate` | Deactivate a temple (its staff lose access) |
| PATCH | `/temples/{templeId}/reactivate` | Reactivate a temple (plan limit applies) |
| POST | `/temples/{templeId}/images` | Add a gallery image (an uploaded TEMPLE_IMAGE file) |
| DELETE | `/temples/{templeId}/images/{imageId}` | Remove a gallery image |
| GET | `/temples/{templeId}/admins` | Active admins of the temple |
| POST | `/temples/{templeId}/admins` | Create a TEMPLE_ADMIN (email, firstName, password…) or attach one ({ userId }) |
| DELETE | `/temples/{templeId}/admins/{userId}` | Deactivate an admin membership (409 LAST_TEMPLE_ADMIN for the last one) |
| GET | `/temples/{templeId}/designations` | Designations enabled for this temple (Super Admin, or staff.manage) |
| PUT | `/temples/{templeId}/designations` | Replace the enabled set (409 DESIGNATION_IN_USE when dropping a held one) |

### POST `/temples`

Create a temple (plan limit; adds attendance settings, designations, default categories)

Also creates the attendance settings (with a QR token), enables every active designation for the temple, and adds the default inventory and expense categories.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Shri Parshwanath Jain Mandir` |
| `slug` | string | no | Super Admin only; generated from the name if omitted. e.g. `parshwanath-indore` |
| `sect` | enum: `DIGAMBAR`, `SHWETAMBAR`, `OTHER` | no | e.g. `SHWETAMBAR` |
| `mulnayakBhagwan` | string | no | e.g. `Bhagwan Parshwanath` |
| `description` | string | no | e.g. `A 150-year-old Shwetambar temple in the heart of Indore.` |
| `trustName` | string | no | e.g. `Shri Parshwanath Jain Shwetambar Trust` |
| `addressLine` | string | no | e.g. `Itwaria Bazar` |
| `city` | string | no | e.g. `Indore` |
| `state` | string | no | e.g. `Madhya Pradesh` |
| `pincode` | string | no | e.g. `452002` |
| `latitude` | number | no | e.g. `22.7196` |
| `longitude` | number | no | e.g. `75.8577` |
| `mapUrl` | string | no | e.g. `https://maps.google.com/?q=22.7196,75.8577` |
| `phone` | string | no | e.g. `+917312345678` |
| `email` | string | no | e.g. `parshwanath@demojaintrust.org` |
| `darshanTimings` | object[] | no |  |
| `darshanTimings[].label` | string | yes | e.g. `Morning darshan` |
| `darshanTimings[].from` | string | yes | e.g. `05:30` |
| `darshanTimings[].to` | string | yes | e.g. `12:00` |
| `coverImageFileId` | uuid | no | An uploaded TEMPLE_IMAGE file |
| `allowPersonalCampaigns` | boolean | no | e.g. `true` |

**Example request:** `POST /temples`

```json
{
  "name": "Smoke Mandir 990400",
  "city": "Indore",
  "sect": "SHWETAMBAR",
  "latitude": 22.7196,
  "longitude": 75.8577,
  "darshanTimings": [
    {
      "label": "Morning",
      "from": "05:30",
      "to": "12:00"
    }
  ]
}
```

**Response 201**

```json
{
  "id": "c1a8ea46-8798-4520-9061-bc637d213779",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Smoke Mandir 990400",
  "slug": "smoke-mandir-990400",
  "sect": "SHWETAMBAR",
  "mulnayakBhagwan": null,
  "description": null,
  "trustName": null,
  "addressLine": null,
  "city": "Indore",
  "state": null,
  "pincode": null,
  "latitude": 22.7196,
  "longitude": 75.8577,
  "mapUrl": null,
  "phone": null,
  "email": null,
  "darshanTimings": [
    {
      "to": "12:00",
      "from": "05:30",
      "label": "Morning"
    }
  ],
  "coverImageFileId": null,
  "isPublished": false,
  "allowPersonalCampaigns": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:30.517Z",
  "updatedAt": "2026-11-10T05:36:30.517Z",
  "images": []
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `403 PLAN_LIMIT_REACHED`: The organisation reached `maxTemples`.
- `409 CONFLICT`: The slug is already used.

### GET `/temples`

Super Admin: all temples; others: temples where they are members.

**Access:** Any logged-in user except `PLATFORM_OWNER`. A Super Admin sees every temple; others see the temples where they are members.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `city` | string | e.g. `Indore` |
| `sect` | enum: `DIGAMBAR`, `SHWETAMBAR`, `OTHER` |  |
| `isActive` | boolean | e.g. `true` |
| `q` | string | e.g. `parshwanath` |

**Example request:** `GET /temples?pageSize=100`

**Response 200**

```json
{
  "items": [
    {
      "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "name": "Community Mandir 999595",
      "slug": "community-mandir-999595",
      "sect": "OTHER",
      "mulnayakBhagwan": null,
      "description": null,
      "trustName": null,
      "addressLine": null,
      "city": "Indore",
      "state": null,
      "pincode": null,
      "latitude": null,
      "longitude": null,
      "mapUrl": null,
      "phone": null,
      "email": null,
      "darshanTimings": null,
      "coverImageFileId": null,
      "isPublished": true,
      "allowPersonalCampaigns": true,
      "isActive": true,
      "createdAt": "2026-11-10T05:36:39.616Z",
      "updatedAt": "2026-11-10T05:36:41.814Z",
      "images": []
    }
  ],
  "total": 7,
  "page": 1,
  "pageSize": 100
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/temples/{templeId}`

Temple profile and settings.

**Access:** Permission `temple.view` at the temple in the path.

**Example request:** `GET /temples/962a972c…`

**Response 200**

```json
{
  "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Parshwanath Jain Mandir",
  "slug": "shri-parshwanath-jain-mandir",
  "sect": "SHWETAMBAR",
  "mulnayakBhagwan": "Bhagwan Parshwanath",
  "description": "A historic Shwetambar temple in the heart of Indore with a carved marble shikhar.",
  "trustName": "Shri Jain Shwetambar Trust",
  "addressLine": "Itwaria Bazar",
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": "452002",
  "latitude": 22.7196,
  "longitude": 75.8577,
  "mapUrl": "https://maps.google.com/?q=22.7196,75.8577",
  "phone": "+917312345601",
  "email": null,
  "darshanTimings": [
    {
      "to": "12:00",
      "from": "05:30",
      "label": "Morning darshan"
    },
    {
      "to": "21:00",
      "from": "16:00",
      "label": "Evening darshan"
    }
  ],
  "coverImageFileId": null,
  "isPublished": true,
  "allowPersonalCampaigns": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:17.917Z",
  "updatedAt": "2026-11-10T05:36:17.917Z",
  "images": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: e.g. "Temple not found"

### PATCH `/temples/{templeId}`

Edit the temple profile (slug only by Super Admin)

**Access:** Permission `temple.update`. Changing `slug` is allowed only for `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Shri Parshwanath Jain Mandir` |
| `slug` | string | no | Super Admin only; generated from the name if omitted. e.g. `parshwanath-indore` |
| `sect` | enum: `DIGAMBAR`, `SHWETAMBAR`, `OTHER` | no | e.g. `SHWETAMBAR` |
| `mulnayakBhagwan` | string | no | e.g. `Bhagwan Parshwanath` |
| `description` | string | no | e.g. `A 150-year-old Shwetambar temple in the heart of Indore.` |
| `trustName` | string | no | e.g. `Shri Parshwanath Jain Shwetambar Trust` |
| `addressLine` | string | no | e.g. `Itwaria Bazar` |
| `city` | string | no | e.g. `Indore` |
| `state` | string | no | e.g. `Madhya Pradesh` |
| `pincode` | string | no | e.g. `452002` |
| `latitude` | number | no | e.g. `22.7196` |
| `longitude` | number | no | e.g. `75.8577` |
| `mapUrl` | string | no | e.g. `https://maps.google.com/?q=22.7196,75.8577` |
| `phone` | string | no | e.g. `+917312345678` |
| `email` | string | no | e.g. `parshwanath@demojaintrust.org` |
| `darshanTimings` | object[] | no |  |
| `darshanTimings[].label` | string | yes | e.g. `Morning darshan` |
| `darshanTimings[].from` | string | yes | e.g. `05:30` |
| `darshanTimings[].to` | string | yes | e.g. `12:00` |
| `coverImageFileId` | uuid | no | An uploaded TEMPLE_IMAGE file |
| `allowPersonalCampaigns` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/78cd352a…`

```json
{
  "allowPersonalCampaigns": false
}
```

**Response 200**

```json
{
  "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Community Mandir 999595",
  "slug": "community-mandir-999595",
  "sect": "OTHER",
  "mulnayakBhagwan": null,
  "description": null,
  "trustName": null,
  "addressLine": null,
  "city": "Indore",
  "state": null,
  "pincode": null,
  "latitude": null,
  "longitude": null,
  "mapUrl": null,
  "phone": null,
  "email": null,
  "darshanTimings": null,
  "coverImageFileId": null,
  "isPublished": true,
  "allowPersonalCampaigns": false,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:39.616Z",
  "updatedAt": "2026-11-10T05:36:41.774Z",
  "images": []
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 TOKEN_REVOKED`: e.g. "This session has ended; please log in again"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/publish`

Show the temple on the public website.

**Access:** Permission `temple.update` at the temple in the path.

**Example request:** `PATCH /temples/962a972c…/publish`

**Response 200**

```json
{
  "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Parshwanath Jain Mandir",
  "slug": "shri-parshwanath-jain-mandir",
  "sect": "SHWETAMBAR",
  "mulnayakBhagwan": "Bhagwan Parshwanath",
  "description": "A historic Shwetambar temple in the heart of Indore with a carved marble shikhar.",
  "trustName": "Shri Jain Shwetambar Trust",
  "addressLine": "Itwaria Bazar",
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": "452002",
  "latitude": 22.7196,
  "longitude": 75.8577,
  "mapUrl": "https://maps.google.com/?q=22.7196,75.8577",
  "phone": "+917312345601",
  "email": null,
  "darshanTimings": [
    {
      "to": "12:00",
      "from": "05:30",
      "label": "Morning darshan"
    },
    {
      "to": "21:00",
      "from": "16:00",
      "label": "Evening darshan"
    }
  ],
  "coverImageFileId": null,
  "isPublished": true,
  "allowPersonalCampaigns": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:17.917Z",
  "updatedAt": "2026-11-10T05:37:01.835Z",
  "images": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/unpublish`

Hide the temple from the public website.

**Access:** Permission `temple.update` at the temple in the path.

**Example request:** `PATCH /temples/962a972c…/unpublish`

**Response 200**

```json
{
  "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Shri Parshwanath Jain Mandir",
  "slug": "shri-parshwanath-jain-mandir",
  "sect": "SHWETAMBAR",
  "mulnayakBhagwan": "Bhagwan Parshwanath",
  "description": "A historic Shwetambar temple in the heart of Indore with a carved marble shikhar.",
  "trustName": "Shri Jain Shwetambar Trust",
  "addressLine": "Itwaria Bazar",
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": "452002",
  "latitude": 22.7196,
  "longitude": 75.8577,
  "mapUrl": "https://maps.google.com/?q=22.7196,75.8577",
  "phone": "+917312345601",
  "email": null,
  "darshanTimings": [
    {
      "to": "12:00",
      "from": "05:30",
      "label": "Morning darshan"
    },
    {
      "to": "21:00",
      "from": "16:00",
      "label": "Evening darshan"
    }
  ],
  "coverImageFileId": null,
  "isPublished": false,
  "allowPersonalCampaigns": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:17.917Z",
  "updatedAt": "2026-11-10T05:37:01.792Z",
  "images": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/deactivate`

Deactivate a temple (its staff lose access)

**Access:** Role `SUPER_ADMIN`.

**Example request:** `PATCH /temples/1418746e…/deactivate`

**Response 200**

```json
{
  "id": "1418746e-b34b-4390-80e6-6de6a057c58e",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Second Mandir 990400",
  "slug": "second-mandir-990400",
  "sect": "OTHER",
  "mulnayakBhagwan": null,
  "description": null,
  "trustName": null,
  "addressLine": null,
  "city": null,
  "state": null,
  "pincode": null,
  "latitude": null,
  "longitude": null,
  "mapUrl": null,
  "phone": null,
  "email": null,
  "darshanTimings": null,
  "coverImageFileId": null,
  "isPublished": false,
  "allowPersonalCampaigns": true,
  "isActive": false,
  "createdAt": "2026-11-10T05:36:30.595Z",
  "updatedAt": "2026-11-10T05:36:32.209Z",
  "images": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/reactivate`

Reactivate a temple (plan limit applies)

**Access:** Role `SUPER_ADMIN`.

**Example request:** `PATCH /temples/1418746e…/reactivate`

**Response 200**

```json
{
  "id": "1418746e-b34b-4390-80e6-6de6a057c58e",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "name": "Second Mandir 990400",
  "slug": "second-mandir-990400",
  "sect": "OTHER",
  "mulnayakBhagwan": null,
  "description": null,
  "trustName": null,
  "addressLine": null,
  "city": null,
  "state": null,
  "pincode": null,
  "latitude": null,
  "longitude": null,
  "mapUrl": null,
  "phone": null,
  "email": null,
  "darshanTimings": null,
  "coverImageFileId": null,
  "isPublished": false,
  "allowPersonalCampaigns": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:30.595Z",
  "updatedAt": "2026-11-10T05:36:32.240Z",
  "images": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `403 PLAN_LIMIT_REACHED`: The organisation reached `maxTemples`.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/images`

Add a gallery image (an uploaded TEMPLE_IMAGE file)

**Access:** Permission `temple.update` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `fileId` | uuid | yes | An uploaded TEMPLE_IMAGE file |
| `caption` | string | no | e.g. `Main shikhar at sunrise` |
| `sortOrder` | number | no | e.g. `0` |

**Example request:** `POST /temples/962a972c…/images`

```json
{
  "fileId": "349199cc-58d2-4a8b-b4b7-3187b3e06abb",
  "caption": "Shikhar at sunrise"
}
```

**Response 201**

```json
{
  "id": "41f0787f-c1dd-4552-9966-01a8c098bbbf",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "fileId": "349199cc-58d2-4a8b-b4b7-3187b3e06abb",
  "caption": "Shikhar at sunrise",
  "sortOrder": 0,
  "createdAt": "2026-11-10T05:37:01.892Z",
  "file": {
    "id": "349199cc-58d2-4a8b-b4b7-3187b3e06abb",
    "url": "/uploads/org/7a928aa9-22bc-4121-a69d-dbb1b442c45c/temple_image/2026/11/349199cc-58d2-4a8b-b4b7-3187b3e06abb.png"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### DELETE `/temples/{templeId}/images/{imageId}`

Remove a gallery image.

**Access:** Permission `temple.update` at the temple in the path.

**Example request:** `DELETE /temples/962a972c…/images/41f0787f…`

**Response 200**

```json
{
  "deleted": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/admins`

Active admins of the temple.

**Access:** Permission `temple.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/962a972c…/admins`

**Response 200**

```json
{
  "items": [
    {
      "id": "5dde51b6-a119-44f8-9dd4-f5f5c63ae547",
      "userId": "45e4d6b2-2069-47c4-b866-393915f44bd2",
      "isActive": true,
      "createdAt": "2026-11-10T05:36:18.127Z",
      "user": {
        "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
        "role": "TEMPLE_ADMIN",
        "firstName": "Ashok",
        "lastName": "Jain",
        "email": "admin.parshwanath@demojaintrust.org",
        "phone": null,
        "isActive": true,
        "lastLoginAt": "2026-11-10T05:37:00.203Z"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/admins`

Create a TEMPLE_ADMIN (email, firstName, password…) or attach one ({ userId })

Send either `userId` (an existing `TEMPLE_ADMIN` of the organisation) or `email`, `firstName` and `password` for a new account.

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `userId` | uuid | no | An existing TEMPLE_ADMIN of the organisation |
| `email` | string | no | e.g. `admin.parshwanath@demojaintrust.org` |
| `firstName` | string | no | e.g. `Ashok` |
| `lastName` | string | no | e.g. `Mehta` |
| `phone` | string | no | e.g. `+919800000020` |
| `password` | string | no | e.g. `TempleAdmin@123`. min 8 chars |

**Example request:** `POST /temples/962a972c…/admins`

```json
{
  "email": "admin2.parshwanath@demojaintrust.org",
  "firstName": "Nirmal",
  "password": "TempleAdmin@123"
}
```

**Response 201**

```json
{
  "id": "5e1a8fd7-3797-483c-839a-a30850a6e1db",
  "userId": "4de76d3c-ada2-4fdb-98a5-1d1ef2f6e3e7",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.207Z",
  "user": {
    "id": "4de76d3c-ada2-4fdb-98a5-1d1ef2f6e3e7",
    "role": "TEMPLE_ADMIN",
    "firstName": "Nirmal",
    "lastName": null,
    "email": "admin2.parshwanath@demojaintrust.org",
    "phone": null,
    "isActive": true,
    "lastLoginAt": null
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### DELETE `/temples/{templeId}/admins/{userId}`

Deactivate an admin membership (409 LAST_TEMPLE_ADMIN for the last one)

**Access:** Role `SUPER_ADMIN`.

**Example request:** `DELETE /temples/962a972c…/admins/4de76d3c…`

**Response 200**

```json
{
  "removed": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 LAST_TEMPLE_ADMIN`: A temple must keep one active admin.

### GET `/temples/{templeId}/designations`

Designations enabled for this temple (Super Admin, or staff.manage)

**Access:** Permission `staff.manage` (a Super Admin always holds it).

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/c1a8ea46…/designations`

**Response 200**

```json
{
  "items": [
    {
      "id": "cb74c7dc-8fc6-48db-9182-2e86dcbda954",
      "name": "Mantri",
      "slug": "mantri",
      "description": "Secretary",
      "isActive": true,
      "sortOrder": 1,
      "enabledAt": "2026-11-10T05:36:30.517Z"
    }
  ],
  "total": 9,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PUT `/temples/{templeId}/designations`

Replace the enabled set (409 DESIGNATION_IN_USE when dropping a held one)

**Access:** Role `SUPER_ADMIN`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `designationIds` | uuid[] | yes |  |

**Example request:** `PUT /temples/962a972c…/designations`

```json
{
  "designationIds": [
    "cb74c7dc-8fc6-48db-9182-2e86dcbda954",
    "0cc3ded0-975e-40df-9b3e-c9bfe9d45b9e",
    "5a73e739-3478-4f2b-960c-58814caeba33"
  ]
}
```

**Response 200**

```json
{
  "items": [
    {
      "id": "cb74c7dc-8fc6-48db-9182-2e86dcbda954",
      "name": "Mantri",
      "slug": "mantri",
      "description": "Secretary",
      "isActive": true,
      "sortOrder": 1,
      "enabledAt": "2026-11-10T05:36:17.917Z"
    }
  ],
  "total": 9,
  "page": 1,
  "pageSize": 100
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 DESIGNATION_IN_USE`: Active staff of this temple hold a designation you removed; `message` lists them.

---

## Staff and shifts

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/staff` | Staff of the temple (filters: designationId, isActive, q); salary only with staff.manage |
| POST | `/temples/{templeId}/staff` | Add staff (designation must be enabled here; plan limit; notifies them) |
| GET | `/temples/{templeId}/staff/{memberId}` | One staff member (salary only with staff.manage) |
| PATCH | `/temples/{templeId}/staff/{memberId}` | Edit staff; a designation change applies immediately |
| PATCH | `/temples/{templeId}/staff/{memberId}/deactivate` | Deactivate the membership (and the user when it was their last one) |
| PATCH | `/temples/{templeId}/staff/{memberId}/reactivate` | Reactivate a staff membership and its user |
| GET | `/temples/{templeId}/shifts` | Shifts of the temple |
| POST | `/temples/{templeId}/shifts` | Create a shift (name unique per temple, HH:mm times) |
| PATCH | `/temples/{templeId}/shifts/{shiftId}` | Edit or deactivate a shift |

### GET `/temples/{templeId}/staff`

Staff of the temple (filters: designationId, isActive, q); salary only with staff.manage.

**Access:** Permission `staff.view`. `salaryAmount` is included only for callers with `staff.manage`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `designationId` | uuid |  |
| `isActive` | boolean | e.g. `true` |
| `q` | string | Name, email, phone or employee code. e.g. `mahesh` |

**Example request:** `GET /temples/962a972c…/staff?q=munim`

**Response 200**

```json
{
  "items": [
    {
      "id": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "userId": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
      "memberType": "STAFF",
      "employeeCode": "EMP-001",
      "joinedOn": "2024-04-01",
      "salaryType": "MONTHLY",
      "salaryAmount": "15000.00",
      "idProofType": null,
      "idProofFileId": null,
      "emergencyContact": null,
      "isActive": true,
      "createdAt": "2026-11-10T05:36:18.492Z",
      "updatedAt": "2026-11-10T05:36:18.492Z",
      "designation": {
        "id": "5a73e739-3478-4f2b-960c-58814caeba33",
        "name": "Munim Saab"
      },
      "defaultShift": {
        "id": "3ec0c15b-d9cd-4cbb-8399-41a30b8dc92d",
        "name": "Morning",
        "startTime": "05:30",
        "endTime": "12:30"
      },
      "user": {
        "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
        "role": "STAFF",
        "firstName": "Rajendra",
        "lastName": "Shah",
        "email": "munim@demojaintrust.org",
        "phone": null,
        "isActive": true,
        "lastLoginAt": "2026-11-10T05:37:00.403Z"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: staff.view"
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/staff`

Add staff (designation must be enabled here; plan limit; notifies them)

At least one of `email` and `phone` is required; `password` is required when there is an email and no phone. If the phone (or email) already belongs to a staff or devotee account of the organisation, that account gets the membership instead of a new user (a devotee becomes staff). The person is notified with login instructions.

**Access:** Permission `staff.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `employeeCode` | string | no | e.g. `EMP-014` |
| `joinedOn` | string | no | e.g. `2026-04-01` |
| `salaryType` | enum: `MONTHLY`, `DAILY`, `HONORARY`, `NONE` | no | e.g. `MONTHLY` |
| `salaryAmount` | number | no | Rupees, up to 2 decimals. e.g. `12000` |
| `defaultShiftId` | uuid | no |  |
| `emergencyContact` | string | no | e.g. `Sunita Jain, +919800000099` |
| `idProofType` | string | no | Label only; never the ID number. e.g. `AADHAAR` |
| `idProofFileId` | uuid | no | An uploaded ID_PROOF file |
| `firstName` | string | yes | e.g. `Mahesh` |
| `lastName` | string | no | e.g. `Sharma` |
| `email` | string | no | Email and/or phone is required. e.g. `munim@demojaintrust.org` |
| `phone` | string | no | e.g. `+919900000003` |
| `password` | string | no | Required when email is given without phone. e.g. `Staff@1234` |
| `designationId` | uuid | yes | Must be active and enabled for this temple |

**Example request:** `POST /temples/c1a8ea46…/staff`

```json
{
  "firstName": "Ramesh",
  "phone": "+919999040001",
  "designationId": "cd2d774c-3138-4652-869f-aec173763cc0",
  "defaultShiftId": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
  "salaryType": "MONTHLY",
  "salaryAmount": 12000.5,
  "joinedOn": "2026-04-01"
}
```

**Response 201**

```json
{
  "id": "b8c5e8e3-e3b1-4a88-be69-239434ba5094",
  "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
  "userId": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
  "memberType": "STAFF",
  "employeeCode": null,
  "joinedOn": "2026-04-01",
  "salaryType": "MONTHLY",
  "salaryAmount": "12000.50",
  "idProofType": null,
  "idProofFileId": null,
  "emergencyContact": null,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:31.279Z",
  "updatedAt": "2026-11-10T05:36:31.279Z",
  "designation": {
    "id": "cd2d774c-3138-4652-869f-aec173763cc0",
    "name": "Pujari 990400"
  },
  "defaultShift": {
    "id": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
    "name": "Morning",
    "startTime": "05:30",
    "endTime": "12:30"
  },
  "user": {
    "id": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
    "role": "STAFF",
    "firstName": "Ramesh",
    "lastName": null,
    "email": null,
    "phone": "+919999040001",
    "isActive": true,
    "lastLoginAt": null
  }
}
```

**Errors**

- `400 DESIGNATION_NOT_ENABLED`: The designation is inactive or not enabled for this temple.
- `400 VALIDATION_FAILED`: e.g. "password is required when no phone is given"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `403 PLAN_LIMIT_REACHED`: The organisation reached `maxStaff`.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 CONFLICT`: The person is already a member here, or the email/phone belongs to an admin account.

### GET `/temples/{templeId}/staff/{memberId}`

One staff member (salary only with staff.manage)

**Access:** Permission `staff.view`. `salaryAmount` is included only for callers with `staff.manage`.

**Example request:** `GET /temples/c1a8ea46…/staff/b8c5e8e3…`

**Response 200**

```json
{
  "id": "b8c5e8e3-e3b1-4a88-be69-239434ba5094",
  "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
  "userId": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
  "memberType": "STAFF",
  "employeeCode": null,
  "joinedOn": "2026-04-01",
  "salaryType": "MONTHLY",
  "salaryAmount": "12000.50",
  "idProofType": null,
  "idProofFileId": null,
  "emergencyContact": null,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:31.279Z",
  "updatedAt": "2026-11-10T05:36:31.279Z",
  "designation": {
    "id": "cd2d774c-3138-4652-869f-aec173763cc0",
    "name": "Pujari 990400"
  },
  "defaultShift": {
    "id": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
    "name": "Morning",
    "startTime": "05:30",
    "endTime": "12:30"
  },
  "user": {
    "id": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
    "role": "STAFF",
    "firstName": "Ramesh",
    "lastName": null,
    "email": null,
    "phone": "+919999040001",
    "isActive": true,
    "lastLoginAt": "2026-11-10T05:36:31.419Z"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/staff/{memberId}`

Edit staff; a designation change applies immediately.

**Access:** Permission `staff.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `employeeCode` | string | no | e.g. `EMP-014` |
| `joinedOn` | string | no | e.g. `2026-04-01` |
| `salaryType` | enum: `MONTHLY`, `DAILY`, `HONORARY`, `NONE` | no | e.g. `MONTHLY` |
| `salaryAmount` | number | no | Rupees, up to 2 decimals. e.g. `12000` |
| `defaultShiftId` | uuid | no |  |
| `emergencyContact` | string | no | e.g. `Sunita Jain, +919800000099` |
| `idProofType` | string | no | Label only; never the ID number. e.g. `AADHAAR` |
| `idProofFileId` | uuid | no | An uploaded ID_PROOF file |
| `firstName` | string | no | e.g. `Mahesh` |
| `lastName` | string | no | e.g. `Sharma` |
| `designationId` | uuid | no | Changing it applies new permissions immediately |

**Example request:** `PATCH /temples/962a972c…/staff/a94b33d6…`

```json
{
  "emergencyContact": "Sunita Shah, +919800000099"
}
```

**Response 200**

```json
{
  "id": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "userId": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "memberType": "STAFF",
  "employeeCode": "EMP-001",
  "joinedOn": "2024-04-01",
  "salaryType": "MONTHLY",
  "salaryAmount": "15000.00",
  "idProofType": null,
  "idProofFileId": null,
  "emergencyContact": "Sunita Shah, +919800000099",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:18.492Z",
  "updatedAt": "2026-11-10T05:37:02.376Z",
  "designation": {
    "id": "5a73e739-3478-4f2b-960c-58814caeba33",
    "name": "Munim Saab"
  },
  "defaultShift": {
    "id": "3ec0c15b-d9cd-4cbb-8399-41a30b8dc92d",
    "name": "Morning",
    "startTime": "05:30",
    "endTime": "12:30"
  },
  "user": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "role": "STAFF",
    "firstName": "Rajendra",
    "lastName": "Shah",
    "email": "munim@demojaintrust.org",
    "phone": null,
    "isActive": true,
    "lastLoginAt": "2026-11-10T05:37:00.403Z"
  }
}
```

**Errors**

- `400 DESIGNATION_NOT_ENABLED`: The new designation is inactive or not enabled for this temple.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/staff/{memberId}/deactivate`

Deactivate the membership (and the user when it was their last one)

**Access:** Permission `staff.manage` at the temple in the path.

**Example request:** `PATCH /temples/c1a8ea46…/staff/b8c5e8e3…/deactivate`

**Response 200**

```json
{
  "id": "b8c5e8e3-e3b1-4a88-be69-239434ba5094",
  "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
  "userId": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
  "memberType": "STAFF",
  "employeeCode": null,
  "joinedOn": "2026-04-01",
  "salaryType": "MONTHLY",
  "salaryAmount": "12000.50",
  "idProofType": null,
  "idProofFileId": null,
  "emergencyContact": null,
  "isActive": false,
  "createdAt": "2026-11-10T05:36:31.279Z",
  "updatedAt": "2026-11-10T05:36:31.977Z",
  "designation": {
    "id": "cd2d774c-3138-4652-869f-aec173763cc0",
    "name": "Pujari 990400"
  },
  "defaultShift": {
    "id": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
    "name": "Morning",
    "startTime": "05:30",
    "endTime": "12:30"
  },
  "user": {
    "id": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
    "role": "STAFF",
    "firstName": "Ramesh",
    "lastName": null,
    "email": null,
    "phone": "+919999040001",
    "isActive": false,
    "lastLoginAt": "2026-11-10T05:36:31.419Z"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/staff/{memberId}/reactivate`

Reactivate a staff membership and its user.

**Access:** Permission `staff.manage` at the temple in the path.

**Example request:** `PATCH /temples/c1a8ea46…/staff/b8c5e8e3…/reactivate`

**Response 200**

```json
{
  "id": "b8c5e8e3-e3b1-4a88-be69-239434ba5094",
  "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
  "userId": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
  "memberType": "STAFF",
  "employeeCode": null,
  "joinedOn": "2026-04-01",
  "salaryType": "MONTHLY",
  "salaryAmount": "12000.50",
  "idProofType": null,
  "idProofFileId": null,
  "emergencyContact": null,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:31.279Z",
  "updatedAt": "2026-11-10T05:36:32.050Z",
  "designation": {
    "id": "cd2d774c-3138-4652-869f-aec173763cc0",
    "name": "Pujari 990400"
  },
  "defaultShift": {
    "id": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
    "name": "Morning",
    "startTime": "05:30",
    "endTime": "12:30"
  },
  "user": {
    "id": "bab6da97-29eb-47a9-a7a0-8c7fc9a58401",
    "role": "STAFF",
    "firstName": "Ramesh",
    "lastName": null,
    "email": null,
    "phone": "+919999040001",
    "isActive": true,
    "lastLoginAt": "2026-11-10T05:36:31.419Z"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/shifts`

Shifts of the temple.

**Access:** Permission `staff.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/962a972c…/shifts`

**Response 200**

```json
{
  "items": [
    {
      "id": "3ec0c15b-d9cd-4cbb-8399-41a30b8dc92d",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "name": "Morning",
      "startTime": "05:30",
      "endTime": "12:30",
      "isActive": true,
      "createdAt": "2026-11-10T05:36:18.303Z"
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: e.g. "Temple not found"

### POST `/temples/{templeId}/shifts`

Create a shift (name unique per temple, HH:mm times)

**Access:** Permission `shift.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Morning` |
| `startTime` | string | yes | e.g. `05:30` |
| `endTime` | string | yes | e.g. `12:30` |

**Example request:** `POST /temples/c1a8ea46…/shifts`

```json
{
  "name": "Morning",
  "startTime": "05:30",
  "endTime": "12:30"
}
```

**Response 201**

```json
{
  "id": "d5ee585d-3aaa-4572-ae7e-669fd8bf1c3d",
  "templeId": "c1a8ea46-8798-4520-9061-bc637d213779",
  "name": "Morning",
  "startTime": "05:30",
  "endTime": "12:30",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:31.220Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 CONFLICT`: e.g. "A shift with this name already exists"

### PATCH `/temples/{templeId}/shifts/{shiftId}`

Edit or deactivate a shift.

**Access:** Permission `shift.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Morning` |
| `startTime` | string | no | e.g. `05:30` |
| `endTime` | string | no | e.g. `12:30` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/shifts/3d0d4ebb…`

```json
{
  "endTime": "21:30"
}
```

**Response 200**

```json
{
  "id": "3d0d4ebb-13b5-4bbc-bbe7-4491b424c816",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Evening",
  "startTime": "16:00",
  "endTime": "21:30",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:18.314Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Attendance and leave

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/attendance/settings` | Attendance settings (the QR token is not included) |
| PATCH | `/temples/{templeId}/attendance/settings` | Geo-fence on/off and radius, late minutes, half-day hours |
| POST | `/temples/{templeId}/attendance/qr/rotate` | New QR token; the old printed QR stops working |
| GET | `/temples/{templeId}/attendance/qr` | { payload: "JTA:<templeId>:<qrToken>" }, or ?format=png for printing |
| GET | `/temples/{templeId}/attendance` | Records by ?date= (default today) or ?from=&to=, memberId, status |
| POST | `/temples/{templeId}/attendance/manual` | Mark or correct attendance (MANUAL, note required, audited) |
| GET | `/temples/{templeId}/attendance/monthly-sheet` | Members × days with P/L/HD/A/OL/H and totals; ?format=xlsx needs report.export |
| POST | `/temples/{templeId}/leaves` | Request leave for myself (409 LEAVE_OVERLAP) |
| GET | `/temples/{templeId}/leaves` | All leaves with leave.approve, else my own (filters: status, memberId) |
| PATCH | `/temples/{templeId}/leaves/{leaveId}/approve` | Approve a leave (never your own); writes ON_LEAVE records |
| PATCH | `/temples/{templeId}/leaves/{leaveId}/reject` | Reject a leave with a reviewNote |
| PATCH | `/temples/{templeId}/leaves/{leaveId}/cancel` | Cancel my own pending leave, or approved leave that has not started |
| POST | `/attendance/check-in` | Check in by scanning the temple QR (attendance.mark_own at that temple) |
| POST | `/attendance/check-out` | Check out by scanning the temple QR |
| GET | `/attendance/me` | My attendance across my temples for ?month=YYYY-MM |

### GET `/temples/{templeId}/attendance/settings`

Attendance settings (the QR token is not included)

**Access:** Permission `attendance.manage` at the temple in the path.

**Example request:** `GET /temples/962a972c…/attendance/settings`

**Response 200**

```json
{
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "geoFenceEnabled": false,
  "geoFenceRadiusM": 200,
  "lateAfterMinutes": 15,
  "halfDayAfterHours": 4,
  "qrRotatedAt": null,
  "updatedAt": "2026-11-10T05:36:53.520Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/attendance/settings`

Geo-fence on/off and radius, late minutes, half-day hours.

**Access:** Permission `attendance.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `geoFenceEnabled` | boolean | no | Needs the temple latitude/longitude. e.g. `true` |
| `geoFenceRadiusM` | number | no | e.g. `200` |
| `lateAfterMinutes` | number | no | e.g. `15` |
| `halfDayAfterHours` | number | no | e.g. `4` |

**Example request:** `PATCH /temples/962a972c…/attendance/settings`

```json
{
  "geoFenceEnabled": false
}
```

**Response 200**

```json
{
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "geoFenceEnabled": false,
  "geoFenceRadiusM": 200,
  "lateAfterMinutes": 15,
  "halfDayAfterHours": 4,
  "qrRotatedAt": null,
  "updatedAt": "2026-11-10T05:36:53.520Z"
}
```

**Errors**

- `400 BAD_REQUEST`: The geo-fence needs the temple’s latitude and longitude.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/attendance/qr/rotate`

New QR token; the old printed QR stops working.

**Access:** Permission `attendance.manage` at the temple in the path.

**Example request:** `POST /temples/6c1b7c76…/attendance/qr/rotate`

**Response 201**

```json
{
  "payload": "JTA:6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127:963ce939-fbf7-4137-909a-f42a410a0940",
  "rotatedAt": "2026-11-10T05:36:37.950Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/attendance/qr`

{ payload: "JTA:<templeId>:<qrToken>" }, or ?format=png for printing.

Show `payload` as a QR code, or call with `?format=png` to get a PNG ready for printing.

**Access:** Permission `attendance.manage` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `png` | default `json` |

**Example request:** `GET /temples/6c1b7c76…/attendance/qr`

**Response 200**

```json
{
  "payload": "JTA:6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127:101e3d5f-5df1-42f4-b82e-a0d92b3f33cd"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/attendance`

Records by ?date= (default today) or ?from=&to=, memberId, status.

**Access:** Permission `attendance.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `date` | string | One day; defaults to today when no range is given. e.g. `2026-11-10` |
| `memberId` | uuid |  |
| `status` | enum: `PRESENT`, `LATE`, `HALF_DAY`, `ABSENT`, `ON_LEAVE`, `HOLIDAY` |  |

**Example request:** `GET /temples/6c1b7c76…/attendance?from=2027-01-10&to=2027-01-12&memberId=e38fdee0…`

**Response 200**

```json
{
  "items": [
    {
      "id": "028c4aee-06a6-4452-82a5-fb73acdb97fd",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "templeMemberId": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
      "date": "2027-01-12",
      "checkInAt": null,
      "checkOutAt": null,
      "method": "MANUAL",
      "status": "ON_LEAVE",
      "note": "Approved leave",
      "markedById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
      "createdAt": "2026-11-10T05:36:38.316Z",
      "updatedAt": "2026-11-10T05:36:38.316Z",
      "member": {
        "id": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
        "employeeCode": null,
        "user": {
          "id": "d8952288-e29b-4ad2-9414-6589d22945bc",
          "firstName": "Pujari2",
          "lastName": null
        },
        "designation": {
          "id": "ae5b16bd-cc2c-48a2-b9f0-0248f9fd750d",
          "name": "Pujari 992474"
        }
      }
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/attendance/manual`

Mark or correct attendance (MANUAL, note required, audited)

**Access:** Permission `attendance.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `templeMemberId` | uuid | yes |  |
| `date` | string | yes | e.g. `2026-11-09` |
| `status` | enum: `PRESENT`, `LATE`, `HALF_DAY`, `ABSENT`, `ON_LEAVE`, `HOLIDAY` | yes | e.g. `PRESENT` |
| `checkInAt` | string | no | e.g. `2026-11-09T01:05:00.000Z` |
| `checkOutAt` | string | no | e.g. `2026-11-09T07:10:00.000Z` |
| `note` | string | yes | e.g. `Phone battery died; confirmed by Mantri ji` |

**Example request:** `POST /temples/6c1b7c76…/attendance/manual`

```json
{
  "templeMemberId": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
  "date": "2026-11-01",
  "status": "PRESENT",
  "note": "Forgot phone"
}
```

**Response 201**

```json
{
  "id": "f2b68721-7cd9-4501-ac74-18e67dbf4dec",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "templeMemberId": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
  "date": "2026-11-01",
  "checkInAt": null,
  "checkOutAt": null,
  "method": "MANUAL",
  "status": "PRESENT",
  "note": "Forgot phone",
  "markedById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
  "createdAt": "2026-11-10T05:36:38.007Z",
  "updatedAt": "2026-11-10T05:36:38.007Z",
  "member": {
    "id": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
    "employeeCode": null,
    "user": {
      "id": "d8952288-e29b-4ad2-9414-6589d22945bc",
      "firstName": "Pujari2",
      "lastName": null
    },
    "designation": {
      "id": "ae5b16bd-cc2c-48a2-b9f0-0248f9fd750d",
      "name": "Pujari 992474"
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "note must be shorter than or equal to 500 characters"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/attendance/monthly-sheet`

Members × days with P/L/HD/A/OL/H and totals; ?format=xlsx needs report.export.

Codes: `P` present, `L` late, `HD` half day, `A` absent, `OL` on leave, `H` holiday.

**Access:** Permission `attendance.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `month` | string | Defaults to the current month (IST). e.g. `2026-11` |

**Example request:** `GET /temples/6c1b7c76…/attendance/monthly-sheet?month=2026-11`

**Response 200**

```json
{
  "month": "2026-11",
  "temple": {
    "id": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
    "name": "Ops Mandir 992474"
  },
  "codes": {
    "PRESENT": "P",
    "LATE": "L",
    "HALF_DAY": "HD",
    "ABSENT": "A",
    "ON_LEAVE": "OL",
    "HOLIDAY": "H"
  },
  "days": [
    "2026-11-01",
    "2026-11-02",
    "2026-11-03"
  ],
  "rows": [
    {
      "memberId": "0eb6b43b-4d12-4f79-9bfc-ffb89e37f6b4",
      "name": "Kosh",
      "employeeCode": null,
      "designation": "Kosh 992474",
      "days": {
        "2026-11-01": null,
        "2026-11-02": null,
        "2026-11-03": null
      },
      "totals": {
        "P": 0,
        "L": 0,
        "HD": 0,
        "A": 0,
        "OL": 0,
        "H": 0
      }
    },
    {
      "memberId": "8c5cfc09-8f84-4280-9e52-a28263ea77fd",
      "name": "Munim",
      "employeeCode": null,
      "designation": "Munim 992474",
      "days": {
        "2026-11-01": null,
        "2026-11-02": null,
        "2026-11-03": null
      },
      "totals": {
        "P": 0,
        "L": 0,
        "HD": 0,
        "A": 0,
        "OL": 0,
        "H": 0
      }
    },
    {
      "memberId": "1cbfbd18-397d-4033-af3c-419e4820d2d5",
      "name": "Pujari",
      "employeeCode": null,
      "designation": "Pujari 992474",
      "days": {
        "2026-11-01": null,
        "2026-11-02": null,
        "2026-11-03": null
      },
      "totals": {
        "P": 0,
        "L": 0,
        "HD": 1,
        "A": 0,
        "OL": 0,
        "H": 0
      }
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/leaves`

Request leave for myself (409 LEAVE_OVERLAP)

**Access:** Permission `leave.request` and an active membership at the temple (the leave is for yourself).

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `fromDate` | string | yes | e.g. `2026-11-20` |
| `toDate` | string | yes | e.g. `2026-11-21` |
| `type` | enum: `CASUAL`, `SICK`, `EMERGENCY`, `OTHER` | yes | e.g. `CASUAL` |
| `reason` | string | no | e.g. `Family wedding` |

**Example request:** `POST /temples/962a972c…/leaves`

```json
{
  "fromDate": "2027-02-18",
  "toDate": "2027-02-19",
  "type": "CASUAL",
  "reason": "Family function"
}
```

**Response 201**

```json
{
  "id": "aee9aed9-38e5-4e42-be2a-eddc317334bd",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "templeMemberId": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
  "fromDate": "2027-02-18",
  "toDate": "2027-02-19",
  "type": "CASUAL",
  "reason": "Family function",
  "status": "PENDING",
  "reviewedById": null,
  "reviewedAt": null,
  "reviewNote": null,
  "createdAt": "2026-11-10T05:37:02.548Z",
  "updatedAt": "2026-11-10T05:37:02.548Z",
  "member": {
    "id": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
    "userId": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "user": {
      "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
      "firstName": "Rajendra",
      "lastName": "Shah"
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 LEAVE_OVERLAP`: Overlaps one of your pending or approved leaves.

### GET `/temples/{templeId}/leaves`

All leaves with leave.approve, else my own (filters: status, memberId)

**Access:** With `leave.approve` you see every leave; with only `leave.request` you see your own.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED` |  |
| `memberId` | uuid |  |

**Example request:** `GET /temples/6c1b7c76…/leaves`

**Response 200**

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/leaves/{leaveId}/approve`

Approve a leave (never your own); writes ON_LEAVE records.

**Access:** Permission `leave.approve`; never your own leave.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reviewNote` | string | no | Required to reject. e.g. `Enjoy the wedding` |

**Example request:** `PATCH /temples/6c1b7c76…/leaves/77685fd0…/approve`

```json
{}
```

**Response 200**

```json
{
  "id": "77685fd0-0339-4be0-9c21-bed41fae77f1",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "templeMemberId": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
  "fromDate": "2027-01-10",
  "toDate": "2027-01-12",
  "type": "CASUAL",
  "reason": null,
  "status": "APPROVED",
  "reviewedById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
  "reviewedAt": "2026-11-10T05:36:38.298Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:38.183Z",
  "updatedAt": "2026-11-10T05:36:38.302Z",
  "member": {
    "id": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
    "userId": "d8952288-e29b-4ad2-9414-6589d22945bc",
    "user": {
      "id": "d8952288-e29b-4ad2-9414-6589d22945bc",
      "firstName": "Pujari2",
      "lastName": null
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: leave.approve"
- `403 SELF_APPROVAL_NOT_ALLOWED`: You cannot review your own leave.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: The leave is not pending.

### PATCH `/temples/{templeId}/leaves/{leaveId}/reject`

Reject a leave with a reviewNote.

**Access:** Permission `leave.approve`; never your own leave.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reviewNote` | string | no | Required to reject. e.g. `Enjoy the wedding` |

**Example request:** `PATCH /temples/962a972c…/leaves/aee9aed9…/reject`

```json
{
  "reviewNote": "Paryushan week"
}
```

**Response 200**

```json
{
  "id": "aee9aed9-38e5-4e42-be2a-eddc317334bd",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "templeMemberId": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
  "fromDate": "2027-02-18",
  "toDate": "2027-02-19",
  "type": "CASUAL",
  "reason": "Family function",
  "status": "REJECTED",
  "reviewedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "reviewedAt": "2026-11-10T05:37:02.710Z",
  "reviewNote": "Paryushan week",
  "createdAt": "2026-11-10T05:37:02.548Z",
  "updatedAt": "2026-11-10T05:37:02.715Z",
  "member": {
    "id": "a94b33d6-3ee9-4076-89f0-b24f90af1b84",
    "userId": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "user": {
      "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
      "firstName": "Rajendra",
      "lastName": "Shah"
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "reviewNote is required to reject"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `403 SELF_APPROVAL_NOT_ALLOWED`: You cannot review your own leave.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: The leave is not pending.

### PATCH `/temples/{templeId}/leaves/{leaveId}/cancel`

Cancel my own pending leave, or approved leave that has not started.

**Access:** The member who requested the leave.

**Example request:** `PATCH /temples/6c1b7c76…/leaves/77685fd0…/cancel`

**Response 200**

```json
{
  "id": "77685fd0-0339-4be0-9c21-bed41fae77f1",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "templeMemberId": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
  "fromDate": "2027-01-10",
  "toDate": "2027-01-12",
  "type": "CASUAL",
  "reason": null,
  "status": "CANCELLED",
  "reviewedById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
  "reviewedAt": "2026-11-10T05:36:38.298Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:38.183Z",
  "updatedAt": "2026-11-10T05:36:38.402Z",
  "member": {
    "id": "e38fdee0-429a-45f5-929e-0f35baa8bb3b",
    "userId": "d8952288-e29b-4ad2-9414-6589d22945bc",
    "user": {
      "id": "d8952288-e29b-4ad2-9414-6589d22945bc",
      "firstName": "Pujari2",
      "lastName": null
    }
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Only pending leave, or approved leave that has not started, can be cancelled.

### POST `/attendance/check-in`

Check in by scanning the temple QR (attendance.mark_own at that temple)

The status is `LATE` when the check-in is later than the member’s default shift start plus `lateAfterMinutes`, otherwise `PRESENT`. With the geo-fence on, `latitude` and `longitude` are required.

**Access:** Role `STAFF` or `TEMPLE_ADMIN`, with an active membership and `attendance.mark_own` at the temple named in the QR.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `qrPayload` | string | yes | Text scanned from the temple QR. e.g. `JTA:7f3c…:5b2e…` |
| `latitude` | number | no | e.g. `22.7196` |
| `longitude` | number | no | e.g. `75.8577` |

**Example request:** `POST /attendance/check-in`

```json
{
  "qrPayload": "JTA:962a972c-1fb1-40dc-892a-0a04b27ac76c:144830f8-90f9-4daf-bb91-b872e121bb83",
  "latitude": 22.7197,
  "longitude": 75.8578
}
```

**Response 201**

```json
{
  "id": "ef3c0cd1-2860-4d4d-86c2-ab4853cb84f0",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "templeMemberId": "b9461995-2935-42d9-915d-284abbe3e4c4",
  "date": "2026-11-10",
  "checkInAt": "2026-11-10T05:36:53.359Z",
  "checkOutAt": null,
  "method": "QR",
  "status": "LATE",
  "note": null,
  "markedById": null,
  "createdAt": "2026-11-10T05:36:53.364Z",
  "updatedAt": "2026-11-10T05:36:53.364Z",
  "member": {
    "id": "b9461995-2935-42d9-915d-284abbe3e4c4",
    "employeeCode": "EMP-002",
    "user": {
      "id": "30d3ef70-7b4e-4bf5-a92f-a2c3e5528cbd",
      "firstName": "Suresh",
      "lastName": "Sharma"
    },
    "designation": {
      "id": "7152ec6d-e0d3-4aed-91da-e31be320c3ca",
      "name": "Mukhya Pujari"
    }
  }
}
```

**Errors**

- `400 INVALID_QR`: The QR is malformed, was rotated, or belongs to another organisation.
- `400 VALIDATION_FAILED`: e.g. "latitude and longitude are required at this temple"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 OUT_OF_RANGE`: Outside the geo-fence; `message` gives the distance in metres.
- `403 PERMISSION_DENIED`: No `attendance.mark_own`, or no active membership, at that temple.
- `409 ALREADY_CHECKED_IN`: There is already a record for you today.

### POST `/attendance/check-out`

Check out by scanning the temple QR.

The status becomes `HALF_DAY` when fewer than `halfDayAfterHours` were worked.

**Access:** Role `STAFF` or `TEMPLE_ADMIN`, with an active membership and `attendance.mark_own` at the temple named in the QR.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `qrPayload` | string | yes | Text scanned from the temple QR. e.g. `JTA:7f3c…:5b2e…` |
| `latitude` | number | no | e.g. `22.7196` |
| `longitude` | number | no | e.g. `75.8577` |

**Example request:** `POST /attendance/check-out`

```json
{
  "qrPayload": "JTA:6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127:101e3d5f-5df1-42f4-b82e-a0d92b3f33cd",
  "latitude": 22.7197,
  "longitude": 75.8578
}
```

**Response 200**

```json
{
  "id": "fbda56ba-079a-46c9-a89d-1c574234dfe6",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "templeMemberId": "1cbfbd18-397d-4033-af3c-419e4820d2d5",
  "date": "2026-11-10",
  "checkInAt": "2026-11-10T05:36:37.689Z",
  "checkOutAt": "2026-11-10T05:36:37.875Z",
  "method": "QR",
  "status": "HALF_DAY",
  "note": null,
  "markedById": null,
  "createdAt": "2026-11-10T05:36:37.699Z",
  "updatedAt": "2026-11-10T05:36:37.878Z",
  "member": {
    "id": "1cbfbd18-397d-4033-af3c-419e4820d2d5",
    "employeeCode": null,
    "user": {
      "id": "ce050f66-e83e-4dd6-b455-b3b36ba95713",
      "firstName": "Pujari",
      "lastName": null
    },
    "designation": {
      "id": "ae5b16bd-cc2c-48a2-b9f0-0248f9fd750d",
      "name": "Pujari 992474"
    }
  }
}
```

**Errors**

- `400 INVALID_QR`: The QR is malformed, was rotated, or belongs to another organisation.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 OUT_OF_RANGE`: Outside the geo-fence.
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `409 CONFLICT`: Already checked out today.
- `409 NOT_CHECKED_IN`: No check-in today.

### GET `/attendance/me`

My attendance across my temples for ?month=YYYY-MM.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `month` | string | Defaults to the current month (IST). e.g. `2026-11` |

**Example request:** `GET /attendance/me`

**Response 200**

```json
{
  "items": [
    {
      "id": "fbda56ba-079a-46c9-a89d-1c574234dfe6",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "templeMemberId": "1cbfbd18-397d-4033-af3c-419e4820d2d5",
      "date": "2026-11-10",
      "checkInAt": "2026-11-10T05:36:37.689Z",
      "checkOutAt": "2026-11-10T05:36:37.875Z",
      "method": "QR",
      "status": "HALF_DAY",
      "note": null,
      "markedById": null,
      "createdAt": "2026-11-10T05:36:37.699Z",
      "updatedAt": "2026-11-10T05:36:37.878Z",
      "member": {
        "id": "1cbfbd18-397d-4033-af3c-419e4820d2d5",
        "employeeCode": null,
        "user": {
          "id": "ce050f66-e83e-4dd6-b455-b3b36ba95713",
          "firstName": "Pujari",
          "lastName": null
        },
        "designation": {
          "id": "ae5b16bd-cc2c-48a2-b9f0-0248f9fd750d",
          "name": "Pujari 992474"
        }
      },
      "temple": {
        "id": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
        "name": "Ops Mandir 992474",
        "slug": "ops-mandir-992474"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

---

## Inventory, vendors and purchases

Stock changes only through movements; the ledger is append-only.

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/inventory/categories` | Inventory categories |
| POST | `/temples/{templeId}/inventory/categories` | Create an inventory category |
| PATCH | `/temples/{templeId}/inventory/categories/{id}` | Rename or deactivate an inventory category |
| GET | `/temples/{templeId}/inventory/items` | Items (filters: categoryId, lowStock=true, q, isActive) |
| POST | `/temples/{templeId}/inventory/items` | Create an item; openingStock becomes an IN_ADJUSTMENT movement |
| PATCH | `/temples/{templeId}/inventory/items/{itemId}` | Edit an item (currentQuantity is never writable) |
| GET | `/temples/{templeId}/inventory/items/{itemId}/movements` | Ledger of one item, newest first |
| POST | `/temples/{templeId}/inventory/movements` | Record stock out (stock.out) or an adjustment (stock.adjust, note required) |
| GET | `/temples/{templeId}/inventory/movements` | Movements (filters: type, itemId, from, to) |
| GET | `/temples/{templeId}/vendors` | Vendors (filters: q, isActive) |
| GET | `/temples/{templeId}/vendors/{vendorId}` | One vendor |
| POST | `/temples/{templeId}/vendors` | Add a vendor |
| PATCH | `/temples/{templeId}/vendors/{vendorId}` | Edit or deactivate a vendor |
| POST | `/temples/{templeId}/purchases` | Record a purchase: lines, totals and IN_PURCHASE movements in one transaction |
| GET | `/temples/{templeId}/purchases` | Purchases (filters: vendorId, from, to) |
| GET | `/temples/{templeId}/purchases/{purchaseId}` | One purchase with its lines and stock movements |

### GET `/temples/{templeId}/inventory/categories`

Inventory categories.

**Access:** Permission `inventory.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/6c1b7c76…/inventory/categories`

**Response 200**

```json
{
  "items": [
    {
      "id": "990e724d-0571-432e-99b2-6596ceb77943",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "name": "Bhojanshala Ration",
      "isActive": true,
      "createdAt": "2026-11-10T05:36:32.596Z"
    }
  ],
  "total": 5,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/inventory/categories`

Create an inventory category.

**Access:** Permission `inventory.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Pooja Samagri` |

**Example request:** `POST /temples/962a972c…/inventory/categories`

```json
{
  "name": "Decoration"
}
```

**Response 201**

```json
{
  "id": "125d4ef4-82a2-4f67-b05d-0d710bbc467e",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Decoration",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.782Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/inventory/categories/{id}`

Rename or deactivate an inventory category.

**Access:** Permission `inventory.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Pooja Samagri` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/inventory/categories/125d4ef4…`

```json
{
  "name": "Decoration and Flowers"
}
```

**Response 200**

```json
{
  "id": "125d4ef4-82a2-4f67-b05d-0d710bbc467e",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Decoration and Flowers",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.782Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/inventory/items`

Items (filters: categoryId, lowStock=true, q, isActive)

**Access:** Permission `inventory.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `categoryId` | uuid |  |
| `lowStock` | boolean | Only items at or below their reorder level. e.g. `true` |
| `q` | string | e.g. `kesar` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/962a972c…/inventory/items`

**Response 200**

```json
{
  "items": [
    {
      "id": "928a5e35-cc68-42d0-ac34-f3aa8576838d",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "categoryId": "86f21daa-950c-4b5d-b352-6700cb3528f3",
      "name": "Chandan",
      "sku": null,
      "unit": "GRAM",
      "currentQuantity": "500",
      "reorderLevel": null,
      "isActive": true,
      "createdAt": "2026-11-10T05:36:18.979Z",
      "updatedAt": "2026-11-10T05:36:18.979Z",
      "category": {
        "id": "86f21daa-950c-4b5d-b352-6700cb3528f3",
        "name": "Pooja Samagri"
      }
    }
  ],
  "total": 5,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: e.g. "Temple not found"

### POST `/temples/{templeId}/inventory/items`

Create an item; openingStock becomes an IN_ADJUSTMENT movement.

`currentQuantity` can never be sent. Use `openingStock`; it is recorded as an `IN_ADJUSTMENT` movement.

**Access:** Permission `inventory.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `categoryId` | uuid | yes |  |
| `name` | string | yes | e.g. `Kesar` |
| `sku` | string | no | e.g. `KSR-01` |
| `unit` | enum [ItemUnit](#enum-reference) | yes | e.g. `GRAM` |
| `reorderLevel` | number | no | Low-stock threshold. e.g. `50` |
| `openingStock` | number | no | Recorded as an IN_ADJUSTMENT movement "Opening stock". e.g. `200` |

**Example request:** `POST /temples/6c1b7c76…/inventory/items`

```json
{
  "categoryId": "990e724d-0571-432e-99b2-6596ceb77943",
  "name": "Kesar",
  "unit": "GRAM",
  "reorderLevel": 50,
  "openingStock": 100
}
```

**Response 201**

```json
{
  "id": "c43f877f-c419-459c-9562-339eb2b92cd1",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "categoryId": "990e724d-0571-432e-99b2-6596ceb77943",
  "name": "Kesar",
  "sku": null,
  "unit": "GRAM",
  "currentQuantity": "100",
  "reorderLevel": "50",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:38.567Z",
  "updatedAt": "2026-11-10T05:36:38.566Z",
  "category": {
    "id": "990e724d-0571-432e-99b2-6596ceb77943",
    "name": "Bhojanshala Ration"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "property currentQuantity should not exist"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/inventory/items/{itemId}`

Edit an item (currentQuantity is never writable)

**Access:** Permission `inventory.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `categoryId` | uuid | no |  |
| `name` | string | no | e.g. `Kesar (Kashmiri)` |
| `sku` | string | no | e.g. `KSR-01` |
| `unit` | enum [ItemUnit](#enum-reference) | no |  |
| `reorderLevel` | number | no | e.g. `50` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/inventory/items/25ec746a…`

```json
{
  "reorderLevel": 12.5
}
```

**Response 200**

```json
{
  "id": "25ec746a-70c8-42cf-a299-4799125e5e66",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "86f21daa-950c-4b5d-b352-6700cb3528f3",
  "name": "Dhoop",
  "sku": null,
  "unit": "PACKET",
  "currentQuantity": "40",
  "reorderLevel": "12.5",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:19.008Z",
  "updatedAt": "2026-11-10T05:37:02.870Z",
  "category": {
    "id": "86f21daa-950c-4b5d-b352-6700cb3528f3",
    "name": "Pooja Samagri"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "property currentQuantity should not exist"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/inventory/items/{itemId}/movements`

Ledger of one item, newest first.

**Access:** Permission `inventory.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/6c1b7c76…/inventory/items/c43f877f…/movements`

**Response 200**

```json
{
  "items": [
    {
      "id": "71116f08-59e0-4d04-b58c-a021e9f16d72",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "itemId": "c43f877f-c419-459c-9562-339eb2b92cd1",
      "type": "IN_PURCHASE",
      "quantity": "20",
      "balanceAfter": "59.5",
      "purchaseId": "387fd931-fcb4-4e44-8970-8195c906ed57",
      "note": "Bill B-1",
      "createdAt": "2026-11-10T05:36:38.846Z",
      "item": {
        "id": "c43f877f-c419-459c-9562-339eb2b92cd1",
        "name": "Kesar",
        "unit": "GRAM"
      },
      "performedBy": {
        "id": "48fcfc4b-5b03-407f-86d2-2735b7c14686",
        "firstName": "Munim",
        "lastName": null
      }
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/inventory/movements`

Record stock out (stock.out) or an adjustment (stock.adjust, note required)

**Access:** `stock.out` for `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED`; `stock.adjust` for `IN_ADJUSTMENT`, `OUT_ADJUSTMENT`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `itemId` | uuid | yes |  |
| `type` | enum: `IN_PURCHASE`, `IN_DONATION`, `IN_ADJUSTMENT`, `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED`, `OUT_ADJUSTMENT` | yes | OUT_USAGE / OUT_BHOJANSHALA / OUT_DAMAGED need stock.out; *_ADJUSTMENT need stock.adjust and a note. e.g. `OUT_USAGE` |
| `quantity` | number | yes | Always positive; the type gives the direction. e.g. `10` |
| `note` | string | no | e.g. `Daily pooja` |

**Example request:** `POST /temples/962a972c…/inventory/movements`

```json
{
  "itemId": "de678ad2-a99d-437b-afbb-4d314c089fcf",
  "type": "OUT_USAGE",
  "quantity": 1,
  "note": "Daily pooja"
}
```

**Response 201**

```json
{
  "id": "95686b76-c2bc-468c-8a2c-b51a5aaef3b5",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "itemId": "de678ad2-a99d-437b-afbb-4d314c089fcf",
  "type": "OUT_USAGE",
  "quantity": "1",
  "balanceAfter": "119",
  "purchaseId": null,
  "note": "Daily pooja",
  "createdAt": "2026-11-10T05:36:50.568Z",
  "item": {
    "id": "de678ad2-a99d-437b-afbb-4d314c089fcf",
    "name": "Kesar",
    "unit": "GRAM"
  },
  "performedBy": {
    "id": "fa637940-143d-4f43-bcbd-b93669db9087",
    "firstName": "Mahesh",
    "lastName": "Joshi"
  }
}
```

**Errors**

- `400 BAD_REQUEST`: `IN_PURCHASE` comes only from purchases; `IN_DONATION` is reserved for Phase 2.
- `400 VALIDATION_FAILED`: e.g. "note is required for adjustments"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: stock.adjust"
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INSUFFICIENT_STOCK`: The stock-out is larger than the stock in hand.

### GET `/temples/{templeId}/inventory/movements`

Movements (filters: type, itemId, from, to)

**Access:** Permission `inventory.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `type` | enum: `IN_PURCHASE`, `IN_DONATION`, `IN_ADJUSTMENT`, `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED`, `OUT_ADJUSTMENT` |  |
| `itemId` | uuid |  |

**Example request:** `GET /temples/962a972c…/inventory/movements?type=IN_ADJUSTMENT`

**Response 200**

```json
{
  "items": [
    {
      "id": "3e60a5a9-de33-47c1-aced-dfaefe452fbc",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "itemId": "384c7a9c-22ad-4e9b-ab44-f1578ea438de",
      "type": "IN_ADJUSTMENT",
      "quantity": "100",
      "balanceAfter": "100",
      "purchaseId": null,
      "note": "Opening stock",
      "createdAt": "2026-11-10T05:36:19.023Z",
      "item": {
        "id": "384c7a9c-22ad-4e9b-ab44-f1578ea438de",
        "name": "Chawal",
        "unit": "KG"
      },
      "performedBy": {
        "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
        "firstName": "Dinesh",
        "lastName": "Jain"
      }
    }
  ],
  "total": 5,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/vendors`

Vendors (filters: q, isActive)

**Access:** Permission `purchase.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `q` | string | e.g. `pooja` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/962a972c…/vendors`

**Response 200**

```json
{
  "items": [
    {
      "id": "307c4e0d-c8cd-46dd-b2e2-33b46966d66e",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "name": "Indore Pooja Bhandar",
      "contactPerson": "Suresh Agrawal",
      "phone": "+919826000000",
      "email": null,
      "gstNumber": "23ABCDE1234F1Z5",
      "address": null,
      "isActive": true,
      "createdAt": "2026-11-10T05:36:19.036Z",
      "updatedAt": "2026-11-10T05:36:19.036Z"
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/vendors/{vendorId}`

One vendor.

**Access:** Permission `purchase.view` at the temple in the path.

**Example request:** `GET /temples/962a972c…/vendors/492ab423…`

**Response 200**

```json
{
  "id": "492ab423-de66-42cf-8855-6aee83b9a6d7",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Rajwada Kirana Stores",
  "contactPerson": "Mohan",
  "phone": "+919826011111",
  "email": null,
  "gstNumber": null,
  "address": null,
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.936Z",
  "updatedAt": "2026-11-10T05:37:02.936Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/vendors`

Add a vendor.

**Access:** Permission `vendor.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Indore Pooja Bhandar` |
| `contactPerson` | string | no | e.g. `Suresh Jain` |
| `phone` | string | no | e.g. `+919826000000` |
| `email` | string | no | e.g. `orders@poojabhandar.in` |
| `gstNumber` | string | no | e.g. `23ABCDE1234F1Z5` |
| `address` | string | no | e.g. `Sarafa Bazar, Indore` |

**Example request:** `POST /temples/962a972c…/vendors`

```json
{
  "name": "Rajwada Kirana Stores",
  "contactPerson": "Mohan",
  "phone": "9826011111"
}
```

**Response 201**

```json
{
  "id": "492ab423-de66-42cf-8855-6aee83b9a6d7",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Rajwada Kirana Stores",
  "contactPerson": "Mohan",
  "phone": "+919826011111",
  "email": null,
  "gstNumber": null,
  "address": null,
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.936Z",
  "updatedAt": "2026-11-10T05:37:02.936Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/vendors/{vendorId}`

Edit or deactivate a vendor.

**Access:** Permission `vendor.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Indore Pooja Bhandar` |
| `contactPerson` | string | no | e.g. `Suresh Jain` |
| `phone` | string | no | e.g. `+919826000000` |
| `email` | string | no | e.g. `orders@poojabhandar.in` |
| `gstNumber` | string | no | e.g. `23ABCDE1234F1Z5` |
| `address` | string | no | e.g. `Sarafa Bazar, Indore` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/vendors/492ab423…`

```json
{
  "address": "Rajwada, Indore"
}
```

**Response 200**

```json
{
  "id": "492ab423-de66-42cf-8855-6aee83b9a6d7",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Rajwada Kirana Stores",
  "contactPerson": "Mohan",
  "phone": "+919826011111",
  "email": null,
  "gstNumber": null,
  "address": "Rajwada, Indore",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:02.936Z",
  "updatedAt": "2026-11-10T05:37:02.998Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/purchases`

Record a purchase: lines, totals and IN_PURCHASE movements in one transaction.

The server computes each line’s `amount` and the `totalAmount`, and adds one `IN_PURCHASE` stock movement per line in the same transaction.

**Access:** Permission `purchase.create` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `vendorId` | uuid | no |  |
| `purchaseDate` | string | yes | e.g. `2026-11-08` |
| `billNumber` | string | no | e.g. `INV-2291` |
| `paymentMode` | enum: `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `CARD`, `OTHER` | yes | e.g. `UPI` |
| `billFileId` | uuid | no | An uploaded PURCHASE_BILL file |
| `notes` | string | no | e.g. `Monthly samagri` |
| `items` | object[] | yes |  |
| `items[].itemId` | uuid | yes |  |
| `items[].quantity` | number | yes | e.g. `2.5` |
| `items[].unitPrice` | number | yes | Rupees per unit. e.g. `640` |

**Example request:** `POST /temples/6c1b7c76…/purchases`

```json
{
  "purchaseDate": "2026-11-08",
  "paymentMode": "UPI",
  "billNumber": "B-1",
  "items": [
    {
      "itemId": "c43f877f-c419-459c-9562-339eb2b92cd1",
      "quantity": 20,
      "unitPrice": 640
    },
    {
      "itemId": "6a0dc0d7-24d3-4a0d-837f-95fcac6b4113",
      "quantity": 2.5,
      "unitPrice": 555.55
    }
  ]
}
```

**Response 201**

```json
{
  "id": "387fd931-fcb4-4e44-8970-8195c906ed57",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "vendorId": null,
  "purchaseDate": "2026-11-08",
  "billNumber": "B-1",
  "totalAmount": "14188.88",
  "paymentMode": "UPI",
  "billFileId": null,
  "notes": null,
  "createdById": "48fcfc4b-5b03-407f-86d2-2735b7c14686",
  "createdAt": "2026-11-10T05:36:38.832Z",
  "vendor": null,
  "billFile": null,
  "createdBy": {
    "id": "48fcfc4b-5b03-407f-86d2-2735b7c14686",
    "firstName": "Munim",
    "lastName": null
  },
  "items": [
    {
      "id": "dc8f89aa-592a-4a49-b20c-6ee4d7f13c0a",
      "purchaseId": "387fd931-fcb4-4e44-8970-8195c906ed57",
      "itemId": "c43f877f-c419-459c-9562-339eb2b92cd1",
      "quantity": "20",
      "unitPrice": "640.00",
      "amount": "12800.00",
      "item": {
        "id": "c43f877f-c419-459c-9562-339eb2b92cd1",
        "name": "Kesar",
        "unit": "GRAM"
      }
    },
    {
      "id": "88fe77c8-5eb3-46f2-a9a0-d883f0327a6c",
      "purchaseId": "387fd931-fcb4-4e44-8970-8195c906ed57",
      "itemId": "6a0dc0d7-24d3-4a0d-837f-95fcac6b4113",
      "quantity": "2.5",
      "unitPrice": "555.55",
      "amount": "1388.88",
      "item": {
        "id": "6a0dc0d7-24d3-4a0d-837f-95fcac6b4113",
        "name": "Ghee",
        "unit": "LITRE"
      }
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/purchases`

Purchases (filters: vendorId, from, to)

**Access:** Permission `purchase.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `vendorId` | uuid |  |

**Example request:** `GET /temples/962a972c…/purchases`

**Response 200**

```json
{
  "items": [
    {
      "id": "e80fb0ac-0019-4e63-8274-92f81b5af1b7",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "vendorId": null,
      "purchaseDate": "2026-11-10",
      "billNumber": "E2E-1",
      "totalAmount": "546.00",
      "paymentMode": "CASH",
      "billFileId": null,
      "notes": null,
      "createdById": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
      "createdAt": "2026-11-10T05:36:53.014Z",
      "vendor": null,
      "billFile": null,
      "createdBy": {
        "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
        "firstName": "Dinesh",
        "lastName": "Jain"
      },
      "items": [
        {
          "id": "15c8b11f-b6bd-46ad-a824-47ffb6f3bb62",
          "purchaseId": "e80fb0ac-0019-4e63-8274-92f81b5af1b7",
          "itemId": "384c7a9c-22ad-4e9b-ab44-f1578ea438de",
          "quantity": "10.5",
          "unitPrice": "52.00",
          "amount": "546.00",
          "item": {
            "id": "384c7a9c-22ad-4e9b-ab44-f1578ea438de",
            "name": "Chawal",
            "unit": "KG"
          }
        }
      ]
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/purchases/{purchaseId}`

One purchase with its lines and stock movements.

**Access:** Permission `purchase.view` at the temple in the path.

**Example request:** `GET /temples/962a972c…/purchases/737d63e8…`

**Response 200**

```json
{
  "id": "737d63e8-7195-42e6-9f3b-0d1a44617eb2",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "vendorId": "307c4e0d-c8cd-46dd-b2e2-33b46966d66e",
  "purchaseDate": "2026-11-07",
  "billNumber": "IPB-1001",
  "totalAmount": "9250.00",
  "paymentMode": "UPI",
  "billFileId": null,
  "notes": null,
  "createdById": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
  "createdAt": "2026-11-10T05:36:19.070Z",
  "vendor": {
    "id": "307c4e0d-c8cd-46dd-b2e2-33b46966d66e",
    "name": "Indore Pooja Bhandar"
  },
  "billFile": null,
  "createdBy": {
    "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
    "firstName": "Dinesh",
    "lastName": "Jain"
  },
  "items": [
    {
      "id": "2a466f52-bb73-48b6-89cc-9f2ff0ea065d",
      "purchaseId": "737d63e8-7195-42e6-9f3b-0d1a44617eb2",
      "itemId": "de678ad2-a99d-437b-afbb-4d314c089fcf",
      "quantity": "20",
      "unitPrice": "300.00",
      "amount": "6000.00",
      "item": {
        "id": "de678ad2-a99d-437b-afbb-4d314c089fcf",
        "name": "Kesar",
        "unit": "GRAM"
      }
    },
    {
      "id": "dafce8f5-25d5-4b3c-810b-62a7892d1b66",
      "purchaseId": "737d63e8-7195-42e6-9f3b-0d1a44617eb2",
      "itemId": "f51d899f-f2c3-47d3-a5a1-ae8065b86ef7",
      "quantity": "5",
      "unitPrice": "650.00",
      "amount": "3250.00",
      "item": {
        "id": "f51d899f-f2c3-47d3-a5a1-ae8065b86ef7",
        "name": "Ghee",
        "unit": "LITRE"
      }
    }
  ],
  "movements": [
    {
      "id": "56f65416-ce96-4784-aab3-374f5385371c",
      "itemId": "de678ad2-a99d-437b-afbb-4d314c089fcf",
      "quantity": "20",
      "balanceAfter": "120"
    },
    {
      "id": "2987cd03-e77c-4629-8058-95b967c7106d",
      "itemId": "f51d899f-f2c3-47d3-a5a1-ae8065b86ef7",
      "quantity": "5",
      "balanceAfter": "13"
    }
  ]
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Assets

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/assets` | Asset register (filters: category, status, custodianMemberId, q) |
| GET | `/temples/{templeId}/assets/{assetId}` | One asset with photos and its last verification |
| POST | `/temples/{templeId}/assets` | Add an asset (assetCode AST-0001 style when omitted) |
| PATCH | `/temples/{templeId}/assets/{assetId}` | Edit an asset |
| POST | `/temples/{templeId}/assets/{assetId}/photos` | Attach a photo (an uploaded ASSET_PHOTO file) |
| DELETE | `/temples/{templeId}/assets/{assetId}/photos/{photoId}` | Remove an asset photo |
| POST | `/temples/{templeId}/assets/{assetId}/verifications` | Record a verification (MISSING → MISSING, DAMAGED → UNDER_REPAIR) |
| GET | `/temples/{templeId}/assets/{assetId}/verifications` | Verification history of an asset, newest first |

### GET `/temples/{templeId}/assets`

Asset register (filters: category, status, custodianMemberId, q)

**Access:** Permission `asset.view`. `estimatedValue` is included only with `asset.manage` or `report.view`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `category` | enum: `SILVER`, `GOLD`, `BRASS_COPPER`, `IDOL_ORNAMENT`, `FURNITURE`, `ELECTRONIC`, `VEHICLE`, `OTHER` |  |
| `status` | enum: `IN_USE`, `IN_STORAGE`, `UNDER_REPAIR`, `DISPOSED`, `MISSING` |  |
| `custodianMemberId` | uuid |  |
| `q` | string | e.g. `chhatra` |

**Example request:** `GET /temples/962a972c…/assets`

**Response 200**

```json
{
  "items": [
    {
      "id": "96768b1f-acaa-4b07-9b52-ada5a566face",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "assetCode": "AST-0001",
      "name": "Silver chhatra",
      "category": "SILVER",
      "description": null,
      "weightGrams": "1250.5",
      "estimatedValue": "125000.00",
      "acquiredOn": null,
      "acquiredFrom": null,
      "custodianMemberId": "fbbf2845-c61b-48ba-aa68-ee3d38db925c",
      "location": "Garbhagriha",
      "status": "IN_USE",
      "isActive": true,
      "createdAt": "2026-11-10T05:36:19.105Z",
      "updatedAt": "2026-11-10T05:36:19.105Z",
      "custodian": {
        "id": "fbbf2845-c61b-48ba-aa68-ee3d38db925c",
        "user": {
          "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
          "firstName": "Dinesh",
          "lastName": "Jain"
        }
      },
      "photos": [],
      "lastVerification": {
        "id": "95eaae33-f2db-49b0-aeb1-2e762ee2acaa",
        "result": "FOUND",
        "note": "Annual verification",
        "verifiedAt": "2026-11-10T05:36:19.105Z"
      }
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/assets/{assetId}`

One asset with photos and its last verification.

**Access:** Permission `asset.view`. `estimatedValue` is included only with `asset.manage` or `report.view`.

**Example request:** `GET /temples/6c1b7c76…/assets/2988757c…`

**Response 200**

```json
{
  "id": "2988757c-9b30-4e4e-80f1-b8a28c6daded",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "assetCode": "AST-0001",
  "name": "Silver chhatra",
  "category": "SILVER",
  "description": null,
  "weightGrams": "1250.5",
  "acquiredOn": null,
  "acquiredFrom": null,
  "custodianMemberId": null,
  "location": null,
  "status": "IN_USE",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:38.992Z",
  "updatedAt": "2026-11-10T05:36:38.992Z",
  "custodian": null,
  "photos": [],
  "lastVerification": null
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/assets`

Add an asset (assetCode AST-0001 style when omitted)

**Access:** Permission `asset.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `assetCode` | string | no | Printed tag; AST-0001 style is generated when omitted. e.g. `AST-0007` |
| `name` | string | yes | e.g. `Silver chhatra` |
| `category` | enum: `SILVER`, `GOLD`, `BRASS_COPPER`, `IDOL_ORNAMENT`, `FURNITURE`, `ELECTRONIC`, `VEHICLE`, `OTHER` | yes | e.g. `SILVER` |
| `description` | string | no | e.g. `Above the mulnayak` |
| `weightGrams` | number | no | e.g. `1250.5` |
| `estimatedValue` | number | no | e.g. `125000` |
| `acquiredOn` | string | no | e.g. `2019-08-15` |
| `acquiredFrom` | string | no | e.g. `Donated by the Mehta family` |
| `custodianMemberId` | uuid | no | A member of this temple |
| `location` | string | no | e.g. `Garbhagriha` |
| `status` | enum: `IN_USE`, `IN_STORAGE`, `UNDER_REPAIR`, `DISPOSED`, `MISSING` | no | e.g. `IN_USE` |

**Example request:** `POST /temples/6c1b7c76…/assets`

```json
{
  "name": "Silver chhatra",
  "category": "SILVER",
  "weightGrams": 1250.5,
  "estimatedValue": 125000
}
```

**Response 201**

```json
{
  "id": "2988757c-9b30-4e4e-80f1-b8a28c6daded",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "assetCode": "AST-0001",
  "name": "Silver chhatra",
  "category": "SILVER",
  "description": null,
  "weightGrams": "1250.5",
  "estimatedValue": "125000.00",
  "acquiredOn": null,
  "acquiredFrom": null,
  "custodianMemberId": null,
  "location": null,
  "status": "IN_USE",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:38.992Z",
  "updatedAt": "2026-11-10T05:36:38.992Z",
  "custodian": null,
  "photos": [],
  "lastVerification": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/assets/{assetId}`

Edit an asset.

**Access:** Permission `asset.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `assetCode` | string | no | Printed tag; AST-0001 style is generated when omitted. e.g. `AST-0007` |
| `name` | string | no | e.g. `Silver chhatra` |
| `category` | enum: `SILVER`, `GOLD`, `BRASS_COPPER`, `IDOL_ORNAMENT`, `FURNITURE`, `ELECTRONIC`, `VEHICLE`, `OTHER` | no | e.g. `SILVER` |
| `description` | string | no | e.g. `Above the mulnayak` |
| `weightGrams` | number | no | e.g. `1250.5` |
| `estimatedValue` | number | no | e.g. `125000` |
| `acquiredOn` | string | no | e.g. `2019-08-15` |
| `acquiredFrom` | string | no | e.g. `Donated by the Mehta family` |
| `custodianMemberId` | uuid | no | A member of this temple |
| `location` | string | no | e.g. `Garbhagriha` |
| `status` | enum: `IN_USE`, `IN_STORAGE`, `UNDER_REPAIR`, `DISPOSED`, `MISSING` | no | e.g. `IN_USE` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/assets/96768b1f…`

```json
{
  "location": "Strong room"
}
```

**Response 200**

```json
{
  "id": "96768b1f-acaa-4b07-9b52-ada5a566face",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "assetCode": "AST-0001",
  "name": "Silver chhatra",
  "category": "SILVER",
  "description": null,
  "weightGrams": "1250.5",
  "estimatedValue": "125000.00",
  "acquiredOn": null,
  "acquiredFrom": null,
  "custodianMemberId": "fbbf2845-c61b-48ba-aa68-ee3d38db925c",
  "location": "Strong room",
  "status": "IN_USE",
  "isActive": true,
  "createdAt": "2026-11-10T05:36:19.105Z",
  "updatedAt": "2026-11-10T05:37:03.127Z",
  "custodian": {
    "id": "fbbf2845-c61b-48ba-aa68-ee3d38db925c",
    "user": {
      "id": "6a01b6dc-ba5e-4d42-9525-f558dc6c69d9",
      "firstName": "Dinesh",
      "lastName": "Jain"
    }
  },
  "photos": [],
  "lastVerification": {
    "id": "95eaae33-f2db-49b0-aeb1-2e762ee2acaa",
    "result": "FOUND",
    "note": "Annual verification",
    "verifiedAt": "2026-11-10T05:36:19.105Z"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/assets/{assetId}/photos`

Attach a photo (an uploaded ASSET_PHOTO file)

**Access:** Permission `asset.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `fileId` | uuid | yes | An uploaded ASSET_PHOTO file |

**Example request:** `POST /temples/962a972c…/assets/96768b1f…/photos`

```json
{
  "fileId": "f88447ef-6a7b-41fb-9e9c-3b0f7a5da816"
}
```

**Response 201**

```json
{
  "id": "1b3ed060-73fc-4318-84f7-fe5b0222d4a2",
  "assetId": "96768b1f-acaa-4b07-9b52-ada5a566face",
  "createdAt": "2026-11-10T05:37:03.203Z",
  "file": {
    "id": "f88447ef-6a7b-41fb-9e9c-3b0f7a5da816",
    "url": "/files/f88447ef-6a7b-41fb-9e9c-3b0f7a5da816/download"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### DELETE `/temples/{templeId}/assets/{assetId}/photos/{photoId}`

Remove an asset photo.

**Access:** Permission `asset.manage` at the temple in the path.

**Example request:** `DELETE /temples/962a972c…/assets/96768b1f…/photos/1b3ed060…`

**Response 200**

```json
{
  "deleted": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/assets/{assetId}/verifications`

Record a verification (MISSING → MISSING, DAMAGED → UNDER_REPAIR)

**Access:** Permission `asset.verify` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `result` | enum: `FOUND`, `DAMAGED`, `MISSING` | yes | e.g. `FOUND` |
| `note` | string | no | e.g. `Annual verification, weight matches` |

**Example request:** `POST /temples/6c1b7c76…/assets/2988757c…/verifications`

```json
{
  "result": "MISSING",
  "note": "Not in locker"
}
```

**Response 201**

```json
{
  "id": "58995b8d-2da8-4fee-b4ac-18903371c6f6",
  "assetId": "2988757c-9b30-4e4e-80f1-b8a28c6daded",
  "result": "MISSING",
  "note": "Not in locker",
  "verifiedById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
  "verifiedAt": "2026-11-10T05:36:39.083Z",
  "assetStatus": "MISSING"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/assets/{assetId}/verifications`

Verification history of an asset, newest first.

**Access:** Permission `asset.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/962a972c…/assets/96768b1f…/verifications`

**Response 200**

```json
{
  "items": [
    {
      "id": "95eaae33-f2db-49b0-aeb1-2e762ee2acaa",
      "assetId": "96768b1f-acaa-4b07-9b52-ada5a566face",
      "result": "FOUND",
      "note": "Annual verification",
      "verifiedById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
      "verifiedAt": "2026-11-10T05:36:19.105Z",
      "verifiedBy": {
        "id": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
        "firstName": "Trust",
        "lastName": "Adhyaksh"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Expenses

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/expense-categories` | Expense categories |
| POST | `/temples/{templeId}/expense-categories` | Create an expense category |
| PATCH | `/temples/{templeId}/expense-categories/{id}` | Rename or deactivate an expense category |
| POST | `/temples/{templeId}/expenses` | Submit an expense (PENDING; approvers are notified) |
| GET | `/temples/{templeId}/expenses` | All expenses with expense.view, else my own (filters: status, categoryId, from, to) |
| GET | `/temples/{templeId}/expenses/{expenseId}` | One expense (own, or any with expense.view) |
| PATCH | `/temples/{templeId}/expenses/{expenseId}` | Edit my own expense while PENDING |
| DELETE | `/temples/{templeId}/expenses/{expenseId}` | Delete my own expense while PENDING |
| PATCH | `/temples/{templeId}/expenses/{expenseId}/approve` | Approve (never your own: 403 SELF_APPROVAL_NOT_ALLOWED) |
| PATCH | `/temples/{templeId}/expenses/{expenseId}/reject` | Reject with a reviewNote |

### GET `/temples/{templeId}/expense-categories`

Expense categories.

**Access:** Permission `expense.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/6c1b7c76…/expense-categories`

**Response 200**

```json
{
  "items": [
    {
      "id": "9fff5dba-b6af-4237-bc20-69ebb4cb3ad1",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "name": "Bhojanshala",
      "isActive": true,
      "createdAt": "2026-11-10T05:36:32.596Z"
    }
  ],
  "total": 8,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/expense-categories`

Create an expense category.

**Access:** Permission `temple.update` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Electricity` |

**Example request:** `POST /temples/962a972c…/expense-categories`

```json
{
  "name": "Printing"
}
```

**Response 201**

```json
{
  "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Printing",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:03.290Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/expense-categories/{id}`

Rename or deactivate an expense category.

**Access:** Permission `temple.update` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Electricity` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/expense-categories/0f9e8373…`

```json
{
  "name": "Printing and Stationery"
}
```

**Response 200**

```json
{
  "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Printing and Stationery",
  "isActive": true,
  "createdAt": "2026-11-10T05:37:03.290Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/expenses`

Submit an expense (PENDING; approvers are notified)

**Access:** Permission `expense.create` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `categoryId` | uuid | yes |  |
| `amount` | number | yes | e.g. `4820.5` |
| `expenseDate` | string | yes | e.g. `2026-11-05` |
| `paidTo` | string | no | e.g. `MPEB` |
| `paymentMode` | enum: `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `CARD`, `OTHER` | no |  |
| `description` | string | no | e.g. `October electricity bill` |
| `billFileId` | uuid | no | An uploaded EXPENSE_BILL file |

**Example request:** `POST /temples/962a972c…/expenses`

```json
{
  "categoryId": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "amount": 750,
  "expenseDate": "2026-11-10",
  "paidTo": "Jain Printers",
  "paymentMode": "UPI"
}
```

**Response 201**

```json
{
  "id": "14c5d1d5-bdec-430a-b045-1b90cd11e827",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "amount": "750.00",
  "expenseDate": "2026-11-10",
  "paidTo": "Jain Printers",
  "paymentMode": "UPI",
  "description": null,
  "billFileId": null,
  "status": "PENDING",
  "createdById": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "reviewedById": null,
  "reviewedAt": null,
  "reviewNote": null,
  "createdAt": "2026-11-10T05:37:03.361Z",
  "updatedAt": "2026-11-10T05:37:03.361Z",
  "category": {
    "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
    "name": "Printing and Stationery"
  },
  "billFile": null,
  "createdBy": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "firstName": "Rajendra",
    "lastName": "Shah"
  },
  "reviewedBy": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "property status should not exist"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/expenses`

All expenses with expense.view, else my own (filters: status, categoryId, from, to)

**Access:** With `expense.view` you see every expense; with only `expense.create` you see your own.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `status` | enum: `PENDING`, `APPROVED`, `REJECTED` |  |
| `categoryId` | uuid |  |

**Example request:** `GET /temples/6c1b7c76…/expenses`

**Response 200**

```json
{
  "items": [
    {
      "id": "8d6de288-ed50-46ad-92c9-59c90999e16a",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "categoryId": "9fff5dba-b6af-4237-bc20-69ebb4cb3ad1",
      "amount": "10.00",
      "expenseDate": "2026-11-05",
      "paidTo": null,
      "paymentMode": "CASH",
      "description": null,
      "billFileId": null,
      "status": "PENDING",
      "createdById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
      "reviewedById": null,
      "reviewedAt": null,
      "reviewNote": null,
      "createdAt": "2026-11-10T05:36:39.253Z",
      "updatedAt": "2026-11-10T05:36:39.253Z",
      "category": {
        "id": "9fff5dba-b6af-4237-bc20-69ebb4cb3ad1",
        "name": "Bhojanshala"
      },
      "billFile": null,
      "createdBy": {
        "id": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
        "firstName": "Ops",
        "lastName": null
      },
      "reviewedBy": null
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: e.g. "Temple not found"

### GET `/temples/{templeId}/expenses/{expenseId}`

One expense (own, or any with expense.view)

**Access:** The person who submitted it, or `expense.view`.

**Example request:** `GET /temples/962a972c…/expenses/14c5d1d5…`

**Response 200**

```json
{
  "id": "14c5d1d5-bdec-430a-b045-1b90cd11e827",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "amount": "750.00",
  "expenseDate": "2026-11-10",
  "paidTo": "Jain Printers",
  "paymentMode": "UPI",
  "description": null,
  "billFileId": null,
  "status": "PENDING",
  "createdById": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "reviewedById": null,
  "reviewedAt": null,
  "reviewNote": null,
  "createdAt": "2026-11-10T05:37:03.361Z",
  "updatedAt": "2026-11-10T05:37:03.361Z",
  "category": {
    "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
    "name": "Printing and Stationery"
  },
  "billFile": null,
  "createdBy": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "firstName": "Rajendra",
    "lastName": "Shah"
  },
  "reviewedBy": null
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/expenses/{expenseId}`

Edit my own expense while PENDING.

**Access:** The person who submitted it (`expense.create`), only while `PENDING`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `categoryId` | uuid | no |  |
| `amount` | number | no | e.g. `4820.5` |
| `expenseDate` | string | no | e.g. `2026-11-05` |
| `paidTo` | string | no | e.g. `MPEB` |
| `paymentMode` | enum: `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `CARD`, `OTHER` | no |  |
| `description` | string | no | e.g. `October electricity bill` |
| `billFileId` | uuid | no | An uploaded EXPENSE_BILL file |

**Example request:** `PATCH /temples/962a972c…/expenses/14c5d1d5…`

```json
{
  "amount": 800
}
```

**Response 200**

```json
{
  "id": "14c5d1d5-bdec-430a-b045-1b90cd11e827",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "amount": "800.00",
  "expenseDate": "2026-11-10",
  "paidTo": "Jain Printers",
  "paymentMode": "UPI",
  "description": null,
  "billFileId": null,
  "status": "PENDING",
  "createdById": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "reviewedById": null,
  "reviewedAt": null,
  "reviewNote": null,
  "createdAt": "2026-11-10T05:37:03.361Z",
  "updatedAt": "2026-11-10T05:37:03.435Z",
  "category": {
    "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
    "name": "Printing and Stationery"
  },
  "billFile": null,
  "createdBy": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "firstName": "Rajendra",
    "lastName": "Shah"
  },
  "reviewedBy": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Approved and rejected expenses are final.

### DELETE `/temples/{templeId}/expenses/{expenseId}`

Delete my own expense while PENDING.

**Access:** The person who submitted it (`expense.create`), only while `PENDING`.

**Example request:** `DELETE /temples/962a972c…/expenses/14c5d1d5…`

**Response 200**

```json
{
  "deleted": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Approved and rejected expenses are final.

### PATCH `/temples/{templeId}/expenses/{expenseId}/approve`

Approve (never your own: 403 SELF_APPROVAL_NOT_ALLOWED)

**Access:** Permission `expense.approve`; never your own expense.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reviewNote` | string | no | Required to reject. e.g. `Bill amount does not match` |

**Example request:** `PATCH /temples/962a972c…/expenses/48d2f814…/approve`

```json
{}
```

**Response 200**

```json
{
  "id": "48d2f814-1f5b-4826-b6a2-69c57c434e4f",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "dc9ec8b6-1add-4c32-95e8-3ca16a018698",
  "amount": "1500.00",
  "expenseDate": "2026-11-10",
  "paidTo": null,
  "paymentMode": "CASH",
  "description": null,
  "billFileId": null,
  "status": "APPROVED",
  "createdById": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "reviewedById": "4ff4ad0d-a187-451b-816e-a24208e2e522",
  "reviewedAt": "2026-11-10T05:36:51.636Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:51.467Z",
  "updatedAt": "2026-11-10T05:36:51.639Z",
  "category": {
    "id": "dc9ec8b6-1add-4c32-95e8-3ca16a018698",
    "name": "Bhojanshala"
  },
  "billFile": null,
  "createdBy": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "firstName": "Rajendra",
    "lastName": "Shah"
  },
  "reviewedBy": {
    "id": "4ff4ad0d-a187-451b-816e-a24208e2e522",
    "firstName": "Vimal",
    "lastName": "Kothari"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: expense.approve"
- `403 SELF_APPROVAL_NOT_ALLOWED`: You cannot review your own expense.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: The expense is not pending.

### PATCH `/temples/{templeId}/expenses/{expenseId}/reject`

Reject with a reviewNote.

**Access:** Permission `expense.approve`; never your own expense.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reviewNote` | string | no | Required to reject. e.g. `Bill amount does not match` |

**Example request:** `PATCH /temples/962a972c…/expenses/a82db105…/reject`

```json
{
  "reviewNote": "Bill missing"
}
```

**Response 200**

```json
{
  "id": "a82db105-f19d-44b6-9c5d-c45e2bb73a7b",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "categoryId": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
  "amount": "750.00",
  "expenseDate": "2026-11-10",
  "paidTo": "Jain Printers",
  "paymentMode": "UPI",
  "description": null,
  "billFileId": null,
  "status": "REJECTED",
  "createdById": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
  "reviewedById": "4ff4ad0d-a187-451b-816e-a24208e2e522",
  "reviewedAt": "2026-11-10T05:37:03.613Z",
  "reviewNote": "Bill missing",
  "createdAt": "2026-11-10T05:37:03.514Z",
  "updatedAt": "2026-11-10T05:37:03.616Z",
  "category": {
    "id": "0f9e8373-b48a-421b-96d2-5ac5a929a93c",
    "name": "Printing and Stationery"
  },
  "billFile": null,
  "createdBy": {
    "id": "f0b95a7c-0759-426a-b66e-ee5fa4429a32",
    "firstName": "Rajendra",
    "lastName": "Shah"
  },
  "reviewedBy": {
    "id": "4ff4ad0d-a187-451b-816e-a24208e2e522",
    "firstName": "Vimal",
    "lastName": "Kothari"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "reviewNote is required to reject"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `403 SELF_APPROVAL_NOT_ALLOWED`: You cannot review your own expense.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: The expense is not pending.

---

## Events (temple side)

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/events` | Events (filters: type, isPublished, when=upcoming|past) |
| GET | `/temples/{templeId}/events/{eventId}` | One event with its registration count |
| POST | `/temples/{templeId}/events` | Create an event (slug from title, unique per temple) |
| PATCH | `/temples/{templeId}/events/{eventId}` | Edit an event (the slug stays fixed) |
| PATCH | `/temples/{templeId}/events/{eventId}/publish` | Show the event on the public website |
| PATCH | `/temples/{templeId}/events/{eventId}/unpublish` | Hide the event from the public website |
| GET | `/temples/{templeId}/events/{eventId}/registrations` | Registrations, including asVolunteer |
| PATCH | `/temples/{templeId}/events/{eventId}/registrations/{regId}` | Set a registration to REGISTERED, CANCELLED or ATTENDED |

### GET `/temples/{templeId}/events`

Events (filters: type, isPublished, when=upcoming|past)

**Access:** Permission `event.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `type` | enum: `FESTIVAL`, `PUJA`, `PRAVACHAN`, `SHIBIR`, `YATRA`, `OTHER` |  |
| `isPublished` | boolean | e.g. `true` |
| `when` | enum: `upcoming`, `past` |  |

**Example request:** `GET /temples/6c1b7c76…/events?when=upcoming`

**Response 200**

```json
{
  "items": [
    {
      "id": "e7cae18c-79fe-4582-afb9-a3b3a2805008",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "title": "Paryushan Mahaparva",
      "slug": "paryushan-mahaparva",
      "description": null,
      "type": "FESTIVAL",
      "startsAt": "2027-08-28T00:30:00.000Z",
      "endsAt": null,
      "venue": null,
      "coverImageFileId": null,
      "registrationEnabled": true,
      "maxRegistrations": 2,
      "isPublished": true,
      "createdById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
      "createdAt": "2026-11-10T05:36:39.343Z",
      "updatedAt": "2026-11-10T05:36:39.407Z",
      "coverImage": null,
      "registrationCount": 0
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/events/{eventId}`

One event with its registration count.

**Access:** Permission `event.view` at the temple in the path.

**Example request:** `GET /temples/962a972c…/events/f8c21aca…`

**Response 200**

```json
{
  "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "title": "Paryushan Mahaparva",
  "slug": "paryushan-mahaparva",
  "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": "2027-09-04T15:30:00.000Z",
  "venue": "Main mandap",
  "coverImageFileId": null,
  "registrationEnabled": true,
  "maxRegistrations": 500,
  "isPublished": true,
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:19.210Z",
  "updatedAt": "2026-11-10T05:36:19.210Z",
  "coverImage": null,
  "registrationCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/events`

Create an event (slug from title, unique per temple)

**Access:** Permission `event.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | yes | e.g. `Paryushan Mahaparva` |
| `description` | string | no | e.g. `Eight days of pratikraman, pravachan and tapasya.` |
| `type` | enum: `FESTIVAL`, `PUJA`, `PRAVACHAN`, `SHIBIR`, `YATRA`, `OTHER` | no |  |
| `startsAt` | string | yes | e.g. `2027-08-28T00:30:00.000Z` |
| `endsAt` | string | no | e.g. `2027-09-04T14:30:00.000Z` |
| `venue` | string | no | e.g. `Main mandap` |
| `coverImageFileId` | uuid | no | An uploaded EVENT_IMAGE file |
| `registrationEnabled` | boolean | no | e.g. `true` |
| `maxRegistrations` | number | no | e.g. `500` |

**Example request:** `POST /temples/6c1b7c76…/events`

```json
{
  "title": "Paryushan Mahaparva",
  "startsAt": "2027-08-28T00:30:00.000Z"
}
```

**Response 201**

```json
{
  "id": "7b19cc09-53ec-4bd1-bc99-04ffbb23b92a",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
  "title": "Paryushan Mahaparva",
  "slug": "paryushan-mahaparva-2",
  "description": null,
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": null,
  "venue": null,
  "coverImageFileId": null,
  "registrationEnabled": false,
  "maxRegistrations": null,
  "isPublished": false,
  "createdById": "f6922c22-754b-42c6-8d16-497a6c75dfd6",
  "createdAt": "2026-11-10T05:36:39.379Z",
  "updatedAt": "2026-11-10T05:36:39.379Z",
  "coverImage": null,
  "registrationCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/events/{eventId}`

Edit an event (the slug stays fixed)

**Access:** Permission `event.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | no | e.g. `Paryushan Mahaparva` |
| `description` | string | no | e.g. `Eight days of pratikraman, pravachan and tapasya.` |
| `type` | enum: `FESTIVAL`, `PUJA`, `PRAVACHAN`, `SHIBIR`, `YATRA`, `OTHER` | no |  |
| `startsAt` | string | no | e.g. `2027-08-28T00:30:00.000Z` |
| `endsAt` | string | no | e.g. `2027-09-04T14:30:00.000Z` |
| `venue` | string | no | e.g. `Main mandap` |
| `coverImageFileId` | uuid | no | An uploaded EVENT_IMAGE file |
| `registrationEnabled` | boolean | no | e.g. `true` |
| `maxRegistrations` | number | no | e.g. `500` |

**Example request:** `PATCH /temples/962a972c…/events/f8c21aca…`

```json
{
  "venue": "Upashray hall"
}
```

**Response 200**

```json
{
  "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "title": "Paryushan Mahaparva",
  "slug": "paryushan-mahaparva",
  "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": "2027-09-04T15:30:00.000Z",
  "venue": "Upashray hall",
  "coverImageFileId": null,
  "registrationEnabled": true,
  "maxRegistrations": 500,
  "isPublished": true,
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:19.210Z",
  "updatedAt": "2026-11-10T05:37:03.700Z",
  "coverImage": null,
  "registrationCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/events/{eventId}/publish`

Show the event on the public website.

**Access:** Permission `event.manage` at the temple in the path.

**Example request:** `PATCH /temples/962a972c…/events/f8c21aca…/publish`

**Response 200**

```json
{
  "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "title": "Paryushan Mahaparva",
  "slug": "paryushan-mahaparva",
  "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": "2027-09-04T15:30:00.000Z",
  "venue": "Upashray hall",
  "coverImageFileId": null,
  "registrationEnabled": true,
  "maxRegistrations": 500,
  "isPublished": true,
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:19.210Z",
  "updatedAt": "2026-11-10T05:37:03.773Z",
  "coverImage": null,
  "registrationCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/events/{eventId}/unpublish`

Hide the event from the public website.

**Access:** Permission `event.manage` at the temple in the path.

**Example request:** `PATCH /temples/962a972c…/events/f8c21aca…/unpublish`

**Response 200**

```json
{
  "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "title": "Paryushan Mahaparva",
  "slug": "paryushan-mahaparva",
  "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": "2027-09-04T15:30:00.000Z",
  "venue": "Upashray hall",
  "coverImageFileId": null,
  "registrationEnabled": true,
  "maxRegistrations": 500,
  "isPublished": false,
  "createdById": "ca78bdfe-4b67-433c-bbc0-abfdb3f7ca0c",
  "createdAt": "2026-11-10T05:36:19.210Z",
  "updatedAt": "2026-11-10T05:37:03.728Z",
  "coverImage": null,
  "registrationCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/events/{eventId}/registrations`

Registrations, including asVolunteer.

**Access:** Permission `event.registrations.manage` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `REGISTERED`, `CANCELLED`, `ATTENDED` |  |
| `asVolunteer` | boolean | e.g. `true` |

**Example request:** `GET /temples/78cd352a…/events/51e4e17e…/registrations`

**Response 200**

```json
{
  "items": [
    {
      "id": "feb47093-34ae-4f3d-b566-2792106b729c",
      "eventId": "51e4e17e-c065-410b-b649-9de80e0bfe10",
      "userId": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
      "name": "Rahul",
      "phone": "+917799959501",
      "attendees": 2,
      "asVolunteer": false,
      "status": "REGISTERED",
      "createdAt": "2026-11-10T05:36:42.995Z"
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/events/{eventId}/registrations/{regId}`

Set a registration to REGISTERED, CANCELLED or ATTENDED.

**Access:** Permission `event.registrations.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `status` | enum: `REGISTERED`, `CANCELLED`, `ATTENDED` | yes | e.g. `ATTENDED` |

**Example request:** `PATCH /temples/962a972c…/events/f8c21aca…/registrations/8fae3a24…`

```json
{
  "status": "ATTENDED"
}
```

**Response 200**

```json
{
  "id": "8fae3a24-9293-44c6-8c8a-e1c3f00f34c7",
  "eventId": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "userId": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
  "name": "Rahul Jain",
  "phone": "+919999900001",
  "attendees": 3,
  "asVolunteer": true,
  "status": "ATTENDED",
  "createdAt": "2026-11-10T05:37:03.869Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Campaigns, donation categories and pledges (temple side)

Campaign statuses: `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, `CANCELLED`. A campaign goes `LIVE` when published or approved on or after its `startDate`, otherwise `SCHEDULED`; a nightly job starts scheduled campaigns and closes those past their `endDate`.

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/donation-categories` | Org-wide and temple-specific donation categories |
| POST | `/temples/{templeId}/donation-categories` | Add a temple-specific donation category |
| PATCH | `/temples/{templeId}/donation-categories/{id}` | Edit a temple-specific donation category |
| GET | `/temples/{templeId}/campaigns` | Campaigns with goal, pledged totals and creator (filters: type, status, occasion, q) |
| GET | `/temples/{templeId}/campaign-requests` | Personal campaigns waiting for approval, oldest first |
| POST | `/temples/{templeId}/campaigns` | Create a temple campaign (DRAFT) |
| GET | `/temples/{templeId}/campaigns/{campaignId}` | Campaign with images, status history and volunteer count |
| PATCH | `/temples/{templeId}/campaigns/{campaignId}` | Edit: temple campaigns need campaign.manage; personal ones campaign.review while pending |
| PATCH | `/temples/{templeId}/campaigns/{campaignId}/status` | PUBLISH (temple, campaign.manage) / PAUSE / RESUME / CLOSE |
| POST | `/temples/{templeId}/campaigns/{campaignId}/approve` | Approve a PENDING_APPROVAL personal campaign |
| POST | `/temples/{templeId}/campaigns/{campaignId}/reject` | Reject a personal campaign with a reason |
| POST | `/temples/{templeId}/campaigns/{campaignId}/images` | Add a gallery image to a campaign (an uploaded CAMPAIGN_IMAGE file) |
| DELETE | `/temples/{templeId}/campaigns/{campaignId}/images/{imageId}` | Remove a campaign gallery image |
| GET | `/temples/{templeId}/campaigns/{campaignId}/pledges` | Pledges with full contact details |
| PATCH | `/temples/{templeId}/pledges/{pledgeId}` | Mark a pledge REMINDED or CANCELLED (cancelling updates campaign totals) |

### GET `/temples/{templeId}/donation-categories`

Org-wide and temple-specific donation categories.

**Access:** Permission `campaign.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/78cd352a…/donation-categories`

**Response 200**

```json
{
  "items": [
    {
      "id": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": null,
      "name": "Jeev Daya 999595",
      "description": null,
      "isActive": true,
      "sortOrder": 0,
      "createdAt": "2026-11-10T05:36:40.064Z",
      "scope": "ORGANIZATION"
    }
  ],
  "total": 8,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/donation-categories`

Add a temple-specific donation category.

**Access:** Permission `campaign.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Jeev Daya` |
| `description` | string | no | e.g. `Care for animals and birds` |
| `sortOrder` | number | no | e.g. `4` |

**Example request:** `POST /temples/78cd352a…/donation-categories`

```json
{
  "name": "Shikhar Fund"
}
```

**Response 201**

```json
{
  "id": "8f6f8ed0-e9d1-49ad-ba3f-bbf515b4414f",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "name": "Shikhar Fund",
  "description": null,
  "isActive": true,
  "sortOrder": 0,
  "createdAt": "2026-11-10T05:36:40.113Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/donation-categories/{id}`

Edit a temple-specific donation category.

**Access:** Permission `campaign.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Jeev Daya` |
| `description` | string | no | e.g. `Care for animals and birds` |
| `sortOrder` | number | no | e.g. `4` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/donation-categories/87f3e47c…`

```json
{
  "sortOrder": 9
}
```

**Response 200**

```json
{
  "id": "87f3e47c-8fbd-410d-923e-1565a956936d",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Shikhar Fund",
  "description": null,
  "isActive": true,
  "sortOrder": 9,
  "createdAt": "2026-11-10T05:37:01.478Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/campaigns`

Campaigns with goal, pledged totals and creator (filters: type, status, occasion, q)

**Access:** Permission `campaign.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `type` | enum: `TEMPLE`, `PERSONAL` |  |
| `status` | enum: `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, `CANCELLED` |  |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` |  |
| `q` | string | e.g. `shikhar` |

**Example request:** `GET /temples/962a972c…/campaigns?type=TEMPLE`

**Response 200**

```json
{
  "items": [
    {
      "id": "3da18805-e115-4602-9a6c-955d21e18bfe",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "type": "TEMPLE",
      "occasion": "GENERAL",
      "title": "Ends tomorrow",
      "slug": "ends-tomorrow",
      "story": "For my birthday this year I want to feed birds and animals at the panjrapole. Please join me.",
      "categoryId": null,
      "goalAmount": null,
      "suggestedAmounts": null,
      "startDate": "2026-11-10",
      "endDate": "2026-11-11",
      "coverImageFileId": null,
      "status": "CLOSED",
      "allowAnonymous": true,
      "showDonorWall": true,
      "isFeatured": false,
      "createdById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
      "reviewedById": null,
      "reviewedAt": null,
      "rejectionReason": null,
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "raisedAmount": "0.00",
      "donorCount": 0,
      "createdAt": "2026-11-10T05:36:55.187Z",
      "updatedAt": "2026-11-10T05:36:55.276Z",
      "category": null,
      "coverImage": null,
      "createdBy": {
        "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
        "firstName": "Ashok",
        "lastName": "Jain"
      }
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/campaign-requests`

Personal campaigns waiting for approval, oldest first.

**Access:** Permission `campaign.review` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/78cd352a…/campaign-requests`

**Response 200**

```json
{
  "items": [
    {
      "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "type": "PERSONAL",
      "occasion": "BIRTHDAY",
      "title": "Rahul's birthday for Jeev Daya",
      "slug": "rahuls-birthday-for-jeev-daya",
      "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
      "categoryId": null,
      "goalAmount": "51000.00",
      "suggestedAmounts": null,
      "startDate": "2026-11-10",
      "endDate": null,
      "coverImageFileId": null,
      "status": "PENDING_APPROVAL",
      "allowAnonymous": true,
      "showDonorWall": true,
      "isFeatured": false,
      "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
      "reviewedById": null,
      "reviewedAt": null,
      "rejectionReason": null,
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "raisedAmount": "0.00",
      "donorCount": 0,
      "createdAt": "2026-11-10T05:36:40.599Z",
      "updatedAt": "2026-11-10T05:36:40.599Z",
      "category": null,
      "coverImage": null,
      "createdBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/campaigns`

Create a temple campaign (DRAFT)

Created as `DRAFT`. Publish it with `PATCH …/campaigns/:campaignId/status`.

**Access:** Permission `campaign.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | yes | e.g. `Jirnoddhar of Shikhar`. min 5 chars. max 120 chars |
| `story` | string | yes | e.g. `Our 150-year-old shikhar needs restoration before the monsoon… (50–5000 characters)` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | yes | e.g. `GENERAL` |
| `categoryId` | uuid | no | Org-wide or this temple’s donation category |
| `goalAmount` | number | no | At most ₹10,00,00,000. e.g. `1100000` |
| `suggestedAmounts` | number[] | no |  |
| `startDate` | string | yes | Today or later (IST). e.g. `2026-11-15` |
| `endDate` | string | no | On or after startDate, at most 365 days after it. e.g. `2027-02-15` |
| `coverImageFileId` | uuid | no | An uploaded CAMPAIGN_IMAGE file |
| `allowAnonymous` | boolean | no | e.g. `true` |
| `showDonorWall` | boolean | no | e.g. `true` |

**Example request:** `POST /temples/78cd352a…/campaigns`

```json
{
  "title": "Jirnoddhar of Shikhar",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "occasion": "GENERAL",
  "goalAmount": 1100000,
  "startDate": "2026-11-10",
  "categoryId": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
  "suggestedAmounts": [
    501,
    1100
  ]
}
```

**Response 201**

```json
{
  "id": "24d47d15-cf3e-4fc9-8d28-b2eadaa4365b",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "TEMPLE",
  "occasion": "GENERAL",
  "title": "Jirnoddhar of Shikhar",
  "slug": "jirnoddhar-of-shikhar",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
  "goalAmount": "1100000.00",
  "suggestedAmounts": [
    501,
    1100
  ],
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "DRAFT",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedById": null,
  "reviewedAt": null,
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.164Z",
  "updatedAt": "2026-11-10T05:36:40.164Z",
  "category": {
    "id": "e7e0c65d-1bf3-4b47-866f-325a1b9540d5",
    "name": "Jeev Daya 999595"
  },
  "coverImage": null,
  "createdBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "reviewedBy": null,
  "images": [],
  "statusHistory": [
    {
      "id": "ae656016-a214-4676-94a7-ec350c467291",
      "fromStatus": null,
      "toStatus": "DRAFT",
      "note": "Created",
      "createdAt": "2026-11-10T05:36:40.170Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "title must be longer than or equal to 5 characters"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/campaigns/{campaignId}`

Campaign with images, status history and volunteer count.

**Access:** Permission `campaign.view` at the temple in the path.

**Example request:** `GET /temples/78cd352a…/campaigns/d8e926a5…`

**Response 200**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Rahul's birthday for Jeev Daya",
  "slug": "rahuls-birthday-for-jeev-daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "LIVE",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:40.982Z",
  "rejectionReason": null,
  "pledgedAmount": "2100.00",
  "pledgeCount": 1,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.599Z",
  "updatedAt": "2026-11-10T05:36:41.355Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "ffa3b0b1-9671-4ddd-978e-f8d84082889d",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.605Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "c742de9a-b8a1-41f6-a618-d92b8d3ea7d2",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "LIVE",
      "note": "Anumodana",
      "createdAt": "2026-11-10T05:36:40.991Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/campaigns/{campaignId}`

Edit: temple campaigns need campaign.manage; personal ones campaign.review while pending.

**Access:** `campaign.manage` for a temple campaign; `campaign.review` for a personal campaign while it is `PENDING_APPROVAL`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | no | e.g. `Jirnoddhar of Shikhar`. min 5 chars. max 120 chars |
| `story` | string | no | e.g. `Our 150-year-old shikhar needs restoration before the monsoon… (50–5000 characters)` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | no | e.g. `GENERAL` |
| `categoryId` | uuid | no | Org-wide or this temple’s donation category |
| `goalAmount` | number | no | At most ₹10,00,00,000. e.g. `1100000` |
| `suggestedAmounts` | number[] | no |  |
| `startDate` | string | no | Today or later (IST). e.g. `2026-11-15` |
| `endDate` | string | no | On or after startDate, at most 365 days after it. e.g. `2027-02-15` |
| `coverImageFileId` | uuid | no | An uploaded CAMPAIGN_IMAGE file |
| `allowAnonymous` | boolean | no | e.g. `true` |
| `showDonorWall` | boolean | no | e.g. `true` |
| `imageFileIds` | uuid[] | no | Replaces the gallery (CAMPAIGN_IMAGE files) |

**Example request:** `PATCH /temples/962a972c…/campaigns/b343d2ea…`

```json
{
  "goalAmount": 250000,
  "endDate": "2027-01-09"
}
```

**Response 200**

```json
{
  "id": "b343d2ea-ea8f-402a-b032-c3ffa9acf47d",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "type": "TEMPLE",
  "occasion": "GENERAL",
  "title": "Bhojanshala kitchen upgrade",
  "slug": "bhojanshala-kitchen-upgrade",
  "story": "The bhojanshala serves two hundred people every day and its stoves and vessels need replacing this year.",
  "categoryId": null,
  "goalAmount": "250000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-17",
  "endDate": "2027-01-09",
  "coverImageFileId": null,
  "status": "DRAFT",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "reviewedById": null,
  "reviewedAt": null,
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:37:04.519Z",
  "updatedAt": "2026-11-10T05:37:04.573Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "firstName": "Ashok",
    "lastName": "Jain"
  },
  "reviewedBy": null,
  "images": [],
  "statusHistory": [
    {
      "id": "53870d17-edde-4539-a678-f3e489d0a15f",
      "fromStatus": null,
      "toStatus": "DRAFT",
      "note": "Created",
      "createdAt": "2026-11-10T05:37:04.524Z",
      "changedBy": {
        "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
        "firstName": "Ashok",
        "lastName": "Jain"
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/campaigns/{campaignId}/status`

PUBLISH (temple, campaign.manage) / PAUSE / RESUME / CLOSE.

**Access:** `PUBLISH`: `campaign.manage` (temple campaigns only). `PAUSE`, `RESUME`, `CLOSE`: `campaign.manage` or `campaign.review` for a temple campaign, `campaign.review` for a personal one.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `action` | enum: `PUBLISH`, `PAUSE`, `RESUME`, `CLOSE` | yes | e.g. `PUBLISH` |
| `note` | string | no | e.g. `Goal reached` |

**Example request:** `PATCH /temples/78cd352a…/campaigns/d8e926a5…/status`

```json
{
  "action": "RESUME"
}
```

**Response 200**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Rahul's birthday for Jeev Daya",
  "slug": "rahuls-birthday-for-jeev-daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today. Updated.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "LIVE",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:40.982Z",
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.599Z",
  "updatedAt": "2026-11-10T05:36:41.918Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "ffa3b0b1-9671-4ddd-978e-f8d84082889d",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.605Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "c742de9a-b8a1-41f6-a618-d92b8d3ea7d2",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "LIVE",
      "note": "Anumodana",
      "createdAt": "2026-11-10T05:36:40.991Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    },
    {
      "id": "8bf658c0-f738-475b-acbd-ea1b379a7148",
      "fromStatus": "LIVE",
      "toStatus": "PAUSED",
      "note": null,
      "createdAt": "2026-11-10T05:36:41.851Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: The action is not allowed from the campaign’s current status.

### POST `/temples/{templeId}/campaigns/{campaignId}/approve`

Approve a PENDING_APPROVAL personal campaign.

**Access:** Permission `campaign.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `note` | string | no | e.g. `Lovely cause` |

**Example request:** `POST /temples/78cd352a…/campaigns/d8e926a5…/approve`

```json
{
  "note": "Anumodana"
}
```

**Response 200**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Rahul's birthday for Jeev Daya",
  "slug": "rahuls-birthday-for-jeev-daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "LIVE",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:40.982Z",
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.599Z",
  "updatedAt": "2026-11-10T05:36:40.986Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "ffa3b0b1-9671-4ddd-978e-f8d84082889d",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.605Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "c742de9a-b8a1-41f6-a618-d92b8d3ea7d2",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "LIVE",
      "note": "Anumodana",
      "createdAt": "2026-11-10T05:36:40.991Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Only a `PENDING_APPROVAL` personal campaign can be approved.

### POST `/temples/{templeId}/campaigns/{campaignId}/reject`

Reject a personal campaign with a reason.

**Access:** Permission `campaign.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | string | yes | e.g. `Please remove the shop advertisement from the story` |

**Example request:** `POST /temples/78cd352a…/campaigns/6169ecb6…/reject`

```json
{
  "reason": "Please add more detail"
}
```

**Response 200**

```json
{
  "id": "6169ecb6-868b-4383-866f-84c145adf470",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Second request title",
  "slug": "second-request-title",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "REJECTED",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:41.559Z",
  "rejectionReason": "Please add more detail",
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.732Z",
  "updatedAt": "2026-11-10T05:36:41.563Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "6fc19cb6-79ca-489b-b9e8-d372a9a07f05",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.736Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "0921bd93-80ee-4ae1-b52c-e2ca31db6e44",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "REJECTED",
      "note": "Please add more detail",
      "createdAt": "2026-11-10T05:36:41.568Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "reason must be longer than or equal to 3 characters"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Only a `PENDING_APPROVAL` personal campaign can be rejected.

### POST `/temples/{templeId}/campaigns/{campaignId}/images`

Add a gallery image to a campaign (an uploaded CAMPAIGN_IMAGE file)

**Access:** Permission `campaign.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `fileId` | uuid | yes | An uploaded CAMPAIGN_IMAGE file |
| `sortOrder` | number | no | e.g. `0` |

**Example request:** `POST /temples/962a972c…/campaigns/b343d2ea…/images`

```json
{
  "fileId": "f2e2f092-744d-4ac0-8a20-60c0b624bf21"
}
```

**Response 201**

```json
{
  "id": "37cfba95-ccaf-4c09-96b0-b409b4e87f5a",
  "sortOrder": 0,
  "file": {
    "id": "f2e2f092-744d-4ac0-8a20-60c0b624bf21",
    "url": "/uploads/org/7a928aa9-22bc-4121-a69d-dbb1b442c45c/campaign_image/2026/11/f2e2f092-744d-4ac0-8a20-60c0b624bf21.png"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### DELETE `/temples/{templeId}/campaigns/{campaignId}/images/{imageId}`

Remove a campaign gallery image.

**Access:** Permission `campaign.manage` at the temple in the path.

**Example request:** `DELETE /temples/962a972c…/campaigns/b343d2ea…/images/37cfba95…`

**Response 200**

```json
{
  "deleted": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/campaigns/{campaignId}/pledges`

Pledges with full contact details.

**Access:** Permission `pledge.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/78cd352a…/campaigns/d8e926a5…/pledges`

**Response 200**

```json
{
  "items": [
    {
      "id": "c63e55d3-dc2d-478c-bfb3-8408045c8f6a",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "campaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
      "userId": "3bf0e7ba-7791-4e8c-9bd2-867a6c24189a",
      "name": "Priya",
      "phone": "+917799959502",
      "email": null,
      "amount": "2100.00",
      "message": null,
      "isAnonymous": true,
      "status": "PLEDGED",
      "remindedAt": null,
      "createdAt": "2026-11-10T05:36:41.200Z",
      "updatedAt": "2026-11-10T05:36:41.200Z"
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/pledges/{pledgeId}`

Mark a pledge REMINDED or CANCELLED (cancelling updates campaign totals)

**Access:** Permission `pledge.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `status` | enum: `REMINDED`, `CANCELLED` | yes | e.g. `REMINDED` |
| `note` | string | no | e.g. `Called on 10 Nov` |

**Example request:** `PATCH /temples/78cd352a…/pledges/b811f8de…`

```json
{
  "status": "CANCELLED"
}
```

**Response 200**

```json
{
  "id": "b811f8de-96cc-49f3-a985-ae1c96a56ec8",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "campaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "userId": null,
  "name": "Sunita Shah",
  "phone": "+919812345678",
  "email": null,
  "amount": "1100.00",
  "message": "Anumodana",
  "isAnonymous": false,
  "status": "CANCELLED",
  "remindedAt": "2026-11-10T05:36:41.321Z",
  "createdAt": "2026-11-10T05:36:41.122Z",
  "updatedAt": "2026-11-10T05:36:41.350Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 INVALID_STATUS_TRANSITION`: Only `PLEDGED` or `REMINDED` pledges can change.

---

## Halls and bookings (temple side)

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/halls` | Halls with their slots |
| GET | `/temples/{templeId}/halls/{hallId}` | One hall with its slots |
| POST | `/temples/{templeId}/halls` | Create a hall |
| PATCH | `/temples/{templeId}/halls/{hallId}` | Edit, deactivate or stop bookings for a hall |
| GET | `/temples/{templeId}/halls/{hallId}/slots` | Slots of a hall |
| POST | `/temples/{templeId}/halls/{hallId}/slots` | Add a bookable slot (HH:mm times) |
| PATCH | `/temples/{templeId}/halls/{hallId}/slots/{slotId}` | Edit or deactivate a slot |
| GET | `/temples/{templeId}/halls/{hallId}/availability` | ?month=YYYY-MM → per date per slot: AVAILABLE / BOOKED, plus pendingCount |
| GET | `/temples/{templeId}/hall-bookings` | Booking requests (filters: status, hallId, from, to); PENDING rows carry hasConflict |
| POST | `/temples/{templeId}/hall-bookings` | Walk-in booking by the temple (APPROVED at once) |
| PATCH | `/temples/{templeId}/hall-bookings/{bookingId}/approve` | Approve; other PENDING requests for the slot are rejected (409 HALL_SLOT_TAKEN if booked) |
| PATCH | `/temples/{templeId}/hall-bookings/{bookingId}/reject` | Reject a pending booking request with a reason |
| PATCH | `/temples/{templeId}/hall-bookings/{bookingId}/cancel` | Cancel a pending or approved booking with a reason |

### GET `/temples/{templeId}/halls`

Halls with their slots.

**Access:** Permission `hall.booking.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `isActive` | boolean | e.g. `true` |

**Example request:** `GET /temples/962a972c…/halls`

**Response 200**

```json
{
  "items": [
    {
      "id": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "name": "Bhojanshala Dining Hall",
      "type": "HALL",
      "capacity": 120,
      "description": null,
      "amenities": [
        "Fans",
        "Drinking water"
      ],
      "suggestedDonation": null,
      "coverImageFileId": null,
      "isBookable": true,
      "isActive": true,
      "createdAt": "2026-11-10T05:36:19.181Z",
      "updatedAt": "2026-11-10T05:36:19.181Z",
      "coverImage": null,
      "slots": [
        {
          "id": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
          "hallId": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
          "name": "Lunch",
          "startTime": "11:00",
          "endTime": "15:00",
          "isActive": true
        },
        {
          "id": "89922f7b-04b9-44fc-b074-7b59eb3a836e",
          "hallId": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
          "name": "Dinner",
          "startTime": "18:00",
          "endTime": "22:00",
          "isActive": true
        }
      ]
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/halls/{hallId}`

One hall with its slots.

**Access:** Permission `hall.booking.view` at the temple in the path.

**Example request:** `GET /temples/962a972c…/halls/7bec8e65…`

**Response 200**

```json
{
  "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Community Hall",
  "type": "HALL",
  "capacity": 200,
  "description": null,
  "amenities": [
    "Fans",
    "Drinking water"
  ],
  "suggestedDonation": "5100.00",
  "coverImageFileId": null,
  "isBookable": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:19.135Z",
  "updatedAt": "2026-11-10T05:36:19.135Z",
  "coverImage": null,
  "slots": [
    {
      "id": "36cabafd-571f-4e64-a71b-3085a77a21c7",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Morning",
      "startTime": "08:00",
      "endTime": "13:00",
      "isActive": true
    },
    {
      "id": "1b659d3e-fb12-4acb-94dd-d227776f607b",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Full Day",
      "startTime": "08:00",
      "endTime": "21:00",
      "isActive": true
    },
    {
      "id": "2104098c-9839-4369-9592-e1789d523a9f",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Evening",
      "startTime": "16:00",
      "endTime": "21:00",
      "isActive": true
    }
  ]
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/halls`

Create a hall.

**Access:** Permission `hall.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Community Hall` |
| `type` | enum: `HALL`, `ROOM`, `DINING_HALL`, `OPEN_AREA`, `OTHER` | no |  |
| `capacity` | number | no | e.g. `200` |
| `description` | string | no | e.g. `Air-conditioned hall next to the bhojanshala` |
| `amenities` | string[] | no |  |
| `suggestedDonation` | number | no | Shown to devotees; no payment in Phase 1. e.g. `5100` |
| `coverImageFileId` | uuid | no | An uploaded HALL_IMAGE file |
| `isBookable` | boolean | no | e.g. `true` |

**Example request:** `POST /temples/78cd352a…/halls`

```json
{
  "name": "Community Hall",
  "capacity": 200,
  "suggestedDonation": 5100,
  "amenities": [
    "Stage"
  ]
}
```

**Response 201**

```json
{
  "id": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "name": "Community Hall",
  "type": "HALL",
  "capacity": 200,
  "description": null,
  "amenities": [
    "Stage"
  ],
  "suggestedDonation": "5100.00",
  "coverImageFileId": null,
  "isBookable": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:41.986Z",
  "updatedAt": "2026-11-10T05:36:41.986Z",
  "coverImage": null,
  "slots": []
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/halls/{hallId}`

Edit, deactivate or stop bookings for a hall.

**Access:** Permission `hall.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Community Hall` |
| `type` | enum: `HALL`, `ROOM`, `DINING_HALL`, `OPEN_AREA`, `OTHER` | no |  |
| `capacity` | number | no | e.g. `200` |
| `description` | string | no | e.g. `Air-conditioned hall next to the bhojanshala` |
| `amenities` | string[] | no |  |
| `suggestedDonation` | number | no | Shown to devotees; no payment in Phase 1. e.g. `5100` |
| `coverImageFileId` | uuid | no | An uploaded HALL_IMAGE file |
| `isBookable` | boolean | no | e.g. `true` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/halls/7bec8e65…`

```json
{
  "description": "Air-cooled hall with a stage"
}
```

**Response 200**

```json
{
  "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Community Hall",
  "type": "HALL",
  "capacity": 200,
  "description": "Air-cooled hall with a stage",
  "amenities": [
    "Fans",
    "Drinking water"
  ],
  "suggestedDonation": "5100.00",
  "coverImageFileId": null,
  "isBookable": true,
  "isActive": true,
  "createdAt": "2026-11-10T05:36:19.135Z",
  "updatedAt": "2026-11-10T05:37:03.975Z",
  "coverImage": null,
  "slots": [
    {
      "id": "36cabafd-571f-4e64-a71b-3085a77a21c7",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Morning",
      "startTime": "08:00",
      "endTime": "13:00",
      "isActive": true
    },
    {
      "id": "1b659d3e-fb12-4acb-94dd-d227776f607b",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Full Day",
      "startTime": "08:00",
      "endTime": "21:00",
      "isActive": true
    },
    {
      "id": "2104098c-9839-4369-9592-e1789d523a9f",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Evening",
      "startTime": "16:00",
      "endTime": "21:00",
      "isActive": true
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/halls/{hallId}/slots`

Slots of a hall.

**Access:** Permission `hall.booking.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /temples/962a972c…/halls/7bec8e65…/slots`

**Response 200**

```json
{
  "items": [
    {
      "id": "36cabafd-571f-4e64-a71b-3085a77a21c7",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Morning",
      "startTime": "08:00",
      "endTime": "13:00",
      "isActive": true
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/halls/{hallId}/slots`

Add a bookable slot (HH:mm times)

**Access:** Permission `hall.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Evening` |
| `startTime` | string | yes | e.g. `16:00` |
| `endTime` | string | yes | e.g. `21:00` |

**Example request:** `POST /temples/78cd352a…/halls/465d708e…/slots`

```json
{
  "name": "Evening",
  "startTime": "16:00",
  "endTime": "21:00"
}
```

**Response 201**

```json
{
  "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "name": "Evening",
  "startTime": "16:00",
  "endTime": "21:00",
  "isActive": true
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/halls/{hallId}/slots/{slotId}`

Edit or deactivate a slot.

**Access:** Permission `hall.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | no | e.g. `Evening` |
| `startTime` | string | no | e.g. `16:00` |
| `endTime` | string | no | e.g. `21:00` |
| `isActive` | boolean | no | e.g. `true` |

**Example request:** `PATCH /temples/962a972c…/halls/7bec8e65…/slots/1b659d3e…`

```json
{
  "endTime": "22:00"
}
```

**Response 200**

```json
{
  "id": "1b659d3e-fb12-4acb-94dd-d227776f607b",
  "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
  "name": "Full Day",
  "startTime": "08:00",
  "endTime": "22:00",
  "isActive": true
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/halls/{hallId}/availability`

?month=YYYY-MM → per date per slot: AVAILABLE / BOOKED, plus pendingCount.

**Access:** Permission `hall.booking.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `month` | string | Defaults to the current month (IST). e.g. `2026-12` |

**Example request:** `GET /temples/78cd352a…/halls/465d708e…/availability?month=2026-12`

**Response 200**

```json
{
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "month": "2026-12",
  "slots": [
    {
      "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
      "name": "Evening",
      "startTime": "16:00",
      "endTime": "21:00"
    }
  ],
  "days": [
    {
      "date": "2026-12-01",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE",
          "pendingCount": 0
        }
      ]
    },
    {
      "date": "2026-12-02",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE",
          "pendingCount": 0
        }
      ]
    },
    {
      "date": "2026-12-03",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE",
          "pendingCount": 0
        }
      ]
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/hall-bookings`

Booking requests (filters: status, hallId, from, to); PENDING rows carry hasConflict.

**Access:** Permission `hall.booking.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `status` | enum: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `COMPLETED` |  |
| `hallId` | uuid |  |

**Example request:** `GET /temples/78cd352a…/hall-bookings?status=PENDING`

**Response 200**

```json
{
  "items": [
    {
      "id": "b7cfe605-4f99-42a6-b0a6-92c08cb3265e",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
      "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
      "bookingDate": "2026-12-10",
      "occasion": "BIRTHDAY",
      "purpose": null,
      "guestCount": 150,
      "requestedById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
      "contactName": "Rahul Jain",
      "contactPhone": "+917799959501",
      "offeredDonationAmount": null,
      "linkedCampaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
      "status": "PENDING",
      "reviewedById": null,
      "reviewedAt": null,
      "reviewNote": null,
      "createdAt": "2026-11-10T05:36:42.104Z",
      "updatedAt": "2026-11-10T05:36:42.104Z",
      "hall": {
        "id": "465d708e-57d2-4c96-a350-cb0a342dd528",
        "name": "Community Hall"
      },
      "slot": {
        "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
        "name": "Evening",
        "startTime": "16:00",
        "endTime": "21:00"
      },
      "requestedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      },
      "reviewedBy": null,
      "linkedCampaign": {
        "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
        "title": "Rahul's birthday for Jeev Daya",
        "slug": "rahuls-birthday-for-jeev-daya"
      },
      "hasConflict": true
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/hall-bookings`

Walk-in booking by the temple (APPROVED at once)

**Access:** Permission `hall.booking.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `hallId` | uuid | yes |  |
| `slotId` | uuid | yes |  |
| `bookingDate` | string | yes | Today to 365 days ahead (IST). e.g. `2026-11-20` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | yes | e.g. `ANNIVERSARY` |
| `purpose` | string | no | e.g. `25th anniversary lunch` |
| `guestCount` | number | no | e.g. `80` |
| `contactName` | string | yes | e.g. `Mahesh Shah` |
| `contactPhone` | string | yes | e.g. `+919812300000` |
| `offeredDonationAmount` | number | no | e.g. `5100` |

**Example request:** `POST /temples/962a972c…/hall-bookings`

```json
{
  "hallId": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
  "slotId": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
  "bookingDate": "2026-11-10",
  "occasion": "OTHER",
  "contactName": "Walk In",
  "contactPhone": "9812300009"
}
```

**Response 201**

```json
{
  "id": "065c4510-cdf6-4907-82b6-f2cb39cff615",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "hallId": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
  "slotId": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
  "bookingDate": "2026-11-10",
  "occasion": "OTHER",
  "purpose": null,
  "guestCount": null,
  "requestedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "contactName": "Walk In",
  "contactPhone": "+919812300009",
  "offeredDonationAmount": null,
  "linkedCampaignId": null,
  "status": "APPROVED",
  "reviewedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "reviewedAt": "2026-11-10T05:36:55.375Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:55.363Z",
  "updatedAt": "2026-11-10T05:36:55.378Z",
  "hall": {
    "id": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
    "name": "Bhojanshala Dining Hall"
  },
  "slot": {
    "id": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
    "name": "Lunch",
    "startTime": "11:00",
    "endTime": "15:00"
  },
  "requestedBy": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "firstName": "Ashok",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "firstName": "Ashok",
    "lastName": "Jain"
  },
  "linkedCampaign": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 HALL_SLOT_TAKEN`: An approved booking exists for that hall, slot and date.

### PATCH `/temples/{templeId}/hall-bookings/{bookingId}/approve`

Approve; other PENDING requests for the slot are rejected (409 HALL_SLOT_TAKEN if booked)

Every other `PENDING` request for the same hall, slot and date is set to `REJECTED` with the note "Slot already booked", and those devotees are notified.

**Access:** Permission `hall.booking.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `note` | string | no | e.g. `Confirmed on phone` |

**Example request:** `PATCH /temples/78cd352a…/hall-bookings/b7cfe605…/approve`

```json
{}
```

**Response 200**

```json
{
  "id": "b7cfe605-4f99-42a6-b0a6-92c08cb3265e",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
  "bookingDate": "2026-12-10",
  "occasion": "BIRTHDAY",
  "purpose": null,
  "guestCount": 150,
  "requestedById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "contactName": "Rahul Jain",
  "contactPhone": "+917799959501",
  "offeredDonationAmount": null,
  "linkedCampaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "status": "APPROVED",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:42.323Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:42.104Z",
  "updatedAt": "2026-11-10T05:36:42.327Z",
  "hall": {
    "id": "465d708e-57d2-4c96-a350-cb0a342dd528",
    "name": "Community Hall"
  },
  "slot": {
    "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
    "name": "Evening",
    "startTime": "16:00",
    "endTime": "21:00"
  },
  "requestedBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "linkedCampaign": {
    "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
    "title": "Rahul's birthday for Jeev Daya",
    "slug": "rahuls-birthday-for-jeev-daya"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.
- `409 HALL_SLOT_TAKEN`: Another booking was approved for that hall, slot and date.
- `409 INVALID_STATUS_TRANSITION`: The booking is not pending.

### PATCH `/temples/{templeId}/hall-bookings/{bookingId}/reject`

Reject a pending booking request with a reason.

**Access:** Permission `hall.booking.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | string | yes | e.g. `The hall is under renovation that week` |

**Example request:** `PATCH /temples/962a972c…/hall-bookings/077155cc…/reject`

```json
{
  "reason": "Hall under repair that week"
}
```

**Response 200**

```json
{
  "id": "077155cc-8d50-41b8-ae7d-b01668c5ddef",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
  "slotId": "2104098c-9839-4369-9592-e1789d523a9f",
  "bookingDate": "2026-12-10",
  "occasion": "BIRTHDAY",
  "purpose": "Birthday swamivatsalya",
  "guestCount": 150,
  "requestedById": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
  "contactName": "Rahul Jain",
  "contactPhone": "+919999900001",
  "offeredDonationAmount": "5100.00",
  "linkedCampaignId": null,
  "status": "REJECTED",
  "reviewedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "reviewedAt": "2026-11-10T05:37:04.088Z",
  "reviewNote": "Hall under repair that week",
  "createdAt": "2026-11-10T05:36:19.347Z",
  "updatedAt": "2026-11-10T05:37:04.092Z",
  "hall": {
    "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
    "name": "Community Hall"
  },
  "slot": {
    "id": "2104098c-9839-4369-9592-e1789d523a9f",
    "name": "Evening",
    "startTime": "16:00",
    "endTime": "21:00"
  },
  "requestedBy": {
    "id": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "firstName": "Ashok",
    "lastName": "Jain"
  },
  "linkedCampaign": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/hall-bookings/{bookingId}/cancel`

Cancel a pending or approved booking with a reason.

**Access:** Permission `hall.booking.review` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `reason` | string | yes | e.g. `The hall is under renovation that week` |

**Example request:** `PATCH /temples/962a972c…/hall-bookings/c8972594…/cancel`

```json
{
  "reason": "Trust meeting that day"
}
```

**Response 200**

```json
{
  "id": "c8972594-f5e6-4fd6-9c4b-5d1722713b5c",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
  "slotId": "1b659d3e-fb12-4acb-94dd-d227776f607b",
  "bookingDate": "2026-12-30",
  "occasion": "ANNIVERSARY",
  "purpose": null,
  "guestCount": 120,
  "requestedById": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
  "contactName": "Rahul Jain",
  "contactPhone": "+919999900001",
  "offeredDonationAmount": null,
  "linkedCampaignId": null,
  "status": "CANCELLED",
  "reviewedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
  "reviewedAt": "2026-11-10T05:37:04.432Z",
  "reviewNote": "Trust meeting that day",
  "createdAt": "2026-11-10T05:37:04.224Z",
  "updatedAt": "2026-11-10T05:37:04.435Z",
  "hall": {
    "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
    "name": "Community Hall"
  },
  "slot": {
    "id": "1b659d3e-fb12-4acb-94dd-d227776f607b",
    "name": "Full Day",
    "startTime": "08:00",
    "endTime": "22:00"
  },
  "requestedBy": {
    "id": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
    "firstName": "Ashok",
    "lastName": "Jain"
  },
  "linkedCampaign": null
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Volunteers and devotees (temple side)

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/volunteers` | Volunteers (filters: status, skill, q) |
| POST | `/temples/{templeId}/volunteers` | Add a volunteer by phone (creates the devotee account if needed; ACTIVE) |
| PATCH | `/temples/{templeId}/volunteers/{id}` | Approve a pending application, deactivate or reject |
| GET | `/temples/{templeId}/campaigns/{campaignId}/volunteers` | Volunteer applications for a campaign |
| PATCH | `/temples/{templeId}/campaigns/{campaignId}/volunteers/{applicationId}` | Approve or reject a campaign volunteer application |
| GET | `/temples/{templeId}/devotees` | Followers with source, follow date, pledge count/total here and phone (filters: q, source) |

### GET `/temples/{templeId}/volunteers`

Volunteers (filters: status, skill, q)

**Access:** Permission `volunteer.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `PENDING`, `ACTIVE`, `INACTIVE`, `REJECTED` |  |
| `skill` | string | e.g. `Cooking` |
| `q` | string | Name or phone. e.g. `neha` |

**Example request:** `GET /temples/78cd352a…/volunteers?skill=Cooking`

**Response 200**

```json
{
  "items": [
    {
      "id": "4c304311-cbdd-4719-986d-310b9e43c73f",
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "status": "ACTIVE",
      "joinedAt": "2026-11-10T05:36:42.709Z",
      "createdAt": "2026-11-10T05:36:42.607Z",
      "updatedAt": "2026-11-10T05:36:42.711Z",
      "addedBy": null,
      "volunteer": {
        "skills": [
          "Cooking"
        ],
        "availability": "Weekends",
        "isActive": true,
        "user": {
          "id": "cfc0d0c2-a9ba-413e-bc9a-0626efe30da9",
          "firstName": "Amit",
          "lastName": null,
          "phone": "+917799959503"
        }
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### POST `/temples/{templeId}/volunteers`

Add a volunteer by phone (creates the devotee account if needed; ACTIVE)

**Access:** Permission `volunteer.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `phone` | string | yes | e.g. `+919999900002` |
| `firstName` | string | yes | e.g. `Neha` |
| `lastName` | string | no | e.g. `Jain` |
| `skills` | string[] | no |  |
| `availability` | string | no | e.g. `Weekends` |

**Example request:** `POST /temples/78cd352a…/volunteers`

```json
{
  "phone": "+917799959509",
  "firstName": "Neha",
  "skills": [
    "Photography"
  ]
}
```

**Response 201**

```json
{
  "id": "3a6bd297-2d77-4818-9b82-ac5a6fc5eee8",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "status": "ACTIVE",
  "joinedAt": "2026-11-10T05:36:42.749Z",
  "createdAt": "2026-11-10T05:36:42.751Z",
  "updatedAt": "2026-11-10T05:36:42.751Z",
  "addedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "volunteer": {
    "skills": [
      "Photography"
    ],
    "availability": null,
    "isActive": true,
    "user": {
      "id": "8b555503-9a58-4b90-91a8-2bf4605bef06",
      "firstName": "Neha",
      "lastName": null,
      "phone": "+917799959509"
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/volunteers/{id}`

Approve a pending application, deactivate or reject.

**Access:** Permission `volunteer.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `status` | enum: `ACTIVE`, `INACTIVE`, `REJECTED` | yes |  |

**Example request:** `PATCH /temples/78cd352a…/volunteers/4c304311…`

```json
{
  "status": "ACTIVE"
}
```

**Response 200**

```json
{
  "id": "4c304311-cbdd-4719-986d-310b9e43c73f",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "status": "ACTIVE",
  "joinedAt": "2026-11-10T05:36:42.630Z",
  "createdAt": "2026-11-10T05:36:42.607Z",
  "updatedAt": "2026-11-10T05:36:42.633Z",
  "addedBy": null,
  "volunteer": {
    "skills": [
      "Cooking"
    ],
    "availability": "Weekends",
    "isActive": true,
    "user": {
      "id": "cfc0d0c2-a9ba-413e-bc9a-0626efe30da9",
      "firstName": "Amit",
      "lastName": null,
      "phone": "+917799959503"
    }
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/campaigns/{campaignId}/volunteers`

Volunteer applications for a campaign.

**Access:** Permission `volunteer.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `PENDING`, `ACTIVE`, `INACTIVE`, `REJECTED` |  |
| `skill` | string | e.g. `Cooking` |
| `q` | string | Name or phone. e.g. `neha` |

**Example request:** `GET /temples/962a972c…/campaigns/ab3110db…/volunteers`

**Response 200**

```json
{
  "items": [
    {
      "id": "bf22f7a9-05f6-46b8-ab34-0f539c28ad3f",
      "campaignId": "ab3110db-9f6c-40b7-b96c-e9c6628d7117",
      "volunteerProfileId": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
      "roleNote": "Photography on site",
      "status": "APPLIED",
      "reviewedById": null,
      "reviewedAt": null,
      "createdAt": "2026-11-10T05:37:04.730Z",
      "volunteer": {
        "skills": [
          "Photography",
          "Crowd management"
        ],
        "availability": "Weekends",
        "user": {
          "id": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
          "firstName": "Rahul",
          "lastName": "Jain",
          "phone": "+919999900001"
        }
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### PATCH `/temples/{templeId}/campaigns/{campaignId}/volunteers/{applicationId}`

Approve or reject a campaign volunteer application.

**Access:** Permission `volunteer.manage` at the temple in the path.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `status` | enum: `APPROVED`, `REJECTED` | yes |  |

**Example request:** `PATCH /temples/78cd352a…/campaigns/24d47d15…/volunteers/0786d737…`

```json
{
  "status": "APPROVED"
}
```

**Response 200**

```json
{
  "id": "0786d737-f58b-43cd-8a3b-b6a0a297c168",
  "campaignId": "24d47d15-cf3e-4fc9-8d28-b2eadaa4365b",
  "volunteerProfileId": "cfc0d0c2-a9ba-413e-bc9a-0626efe30da9",
  "roleNote": "Registration desk",
  "status": "APPROVED",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:42.704Z",
  "createdAt": "2026-11-10T05:36:42.676Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/devotees`

Followers with source, follow date, pledge count/total here and phone (filters: q, source)

**Access:** Permission `devotee.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `q` | string | Name or phone. e.g. `rahul` |
| `source` | enum: `FOLLOWED`, `ADDED_BY_TEMPLE`, `CAMPAIGN`, `BOOKING`, `EVENT`, `VOLUNTEER`, `DONATION` |  |

**Example request:** `GET /temples/78cd352a…/devotees`

**Response 200**

```json
{
  "items": [
    {
      "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
      "firstName": "Rahul",
      "lastName": "Jain",
      "phone": "+917799959501",
      "source": "FOLLOWED",
      "followedAt": "2026-11-10T05:36:42.823Z",
      "pledgeCount": 0,
      "pledgedTotal": "0.00"
    }
  ],
  "total": 4,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Devotee self-service (/me)

For any logged-in user except the platform owner. Everything here is the caller’s own data.

| Method | Path | Summary |
|---|---|---|
| GET | `/me/notifications` | My in-app notifications (newest first) |
| PATCH | `/me/notifications/read-all` | Mark all my notifications read |
| PATCH | `/me/notifications/{id}/read` | Mark one notification read |
| GET | `/me/profile` | My user and devotee profile (created on first use) |
| PATCH | `/me/profile` | Name, avatar, city, address, DOB, anniversary, language, opt-ins |
| GET | `/me/temples` | My Temples: followed temples, my live campaigns and pending bookings there |
| POST | `/me/temples/{templeId}/follow` | Follow a published temple of my organisation |
| DELETE | `/me/temples/{templeId}/follow` | Unfollow a temple |
| POST | `/me/campaigns` | Request a personal campaign (PENDING_APPROVAL; acceptTerms required) |
| GET | `/me/campaigns` | My personal campaigns, any status |
| GET | `/me/campaigns/{id}` | My campaign: totals, history, pledges without contact details, approved volunteers |
| PATCH | `/me/campaigns/{id}` | Edit (resubmits a rejected one; after approval only story and images: FIELD_LOCKED) |
| POST | `/me/campaigns/{id}/cancel` | Cancel while PENDING_APPROVAL or REJECTED |
| GET | `/me/pledges` | My pledges |
| POST | `/me/pledges/{id}/cancel` | Cancel a PLEDGED or REMINDED pledge (updates the campaign totals) |
| POST | `/me/hall-bookings` | Request a hall slot (tomorrow to 365 days; 409 HALL_SLOT_TAKEN if already booked) |
| GET | `/me/hall-bookings` | My hall booking requests |
| POST | `/me/hall-bookings/{id}/cancel` | Cancel a PENDING booking, or an APPROVED one dated in the future |
| GET | `/me/volunteer` | My volunteer profile, temples and campaign applications |
| PUT | `/me/volunteer` | Create or update my volunteer profile |
| POST | `/me/volunteer/temples/{templeId}` | Apply to volunteer at a temple (PENDING) |
| POST | `/me/volunteer/campaigns/{campaignId}` | Apply to help a LIVE or SCHEDULED campaign (APPLIED) |
| POST | `/me/volunteer/campaigns/{campaignId}/withdraw` | Withdraw my campaign volunteer application |
| GET | `/me/event-registrations` | My event registrations |

### GET `/me/notifications`

My in-app notifications (newest first)

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `unread` | boolean | Only unread notifications. e.g. `true` |

**Example request:** `GET /me/notifications?unread=true`

**Response 200**

```json
{
  "items": [
    {
      "id": "3796e4eb-2350-4327-94ac-816799e9d0d3",
      "channel": "IN_APP",
      "templateKey": "leave.requested",
      "title": "Leave request",
      "body": "Rajendra Shah requested CASUAL leave from 2027-02-18 to 2027-02-19 at Shri Parshwanath Jain Mandir.",
      "payload": {
        "type": "CASUAL",
        "toDate": "2027-02-19",
        "fromDate": "2027-02-18",
        "language": "en",
        "memberName": "Rajendra Shah",
        "templeName": "Shri Parshwanath Jain Mandir"
      },
      "status": "SENT",
      "readAt": null,
      "createdAt": "2026-11-10T05:37:02.582Z"
    }
  ],
  "total": 8,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "This action requires one of: SUPER_ADMIN, TEMPLE_ADMIN, STAFF, DEVOTEE"

### PATCH `/me/notifications/read-all`

Mark all my notifications read.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `PATCH /me/notifications/read-all`

**Response 200**

```json
{
  "updated": 7
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### PATCH `/me/notifications/{id}/read`

Mark one notification read.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `PATCH /me/notifications/3796e4eb…/read`

**Response 200**

```json
{
  "id": "3796e4eb-2350-4327-94ac-816799e9d0d3",
  "channel": "IN_APP",
  "templateKey": "leave.requested",
  "title": "Leave request",
  "body": "Rajendra Shah requested CASUAL leave from 2027-02-18 to 2027-02-19 at Shri Parshwanath Jain Mandir.",
  "payload": {
    "type": "CASUAL",
    "toDate": "2027-02-19",
    "fromDate": "2027-02-18",
    "language": "en",
    "memberName": "Rajendra Shah",
    "templeName": "Shri Parshwanath Jain Mandir"
  },
  "status": "SENT",
  "readAt": "2026-11-10T05:37:02.662Z",
  "createdAt": "2026-11-10T05:37:02.582Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/me/profile`

My user and devotee profile (created on first use)

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `GET /me/profile`

**Response 200**

```json
{
  "user": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "role": "DEVOTEE",
    "email": null,
    "phone": "+917799959501",
    "phoneVerified": true,
    "firstName": "Rahul",
    "lastName": "Jain",
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": "2026-11-10T05:36:40.371Z",
    "createdById": null,
    "createdAt": "2026-11-10T05:36:40.348Z",
    "updatedAt": "2026-11-10T05:36:40.375Z"
  },
  "profile": {
    "userId": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "city": null,
    "addressLine": null,
    "dateOfBirth": null,
    "anniversaryDate": null,
    "preferredLanguage": "hi",
    "whatsappOptIn": false,
    "emailOptIn": false,
    "termsAcceptedAt": "2026-11-10T05:36:40.345Z",
    "createdAt": "2026-11-10T05:36:40.348Z",
    "updatedAt": "2026-11-10T05:36:40.348Z"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### PATCH `/me/profile`

Name, avatar, city, address, DOB, anniversary, language, opt-ins.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `firstName` | string | no | e.g. `Rahul` |
| `lastName` | string | no | e.g. `Jain` |
| `avatarFileId` | uuid | no | An uploaded AVATAR file |
| `city` | string | no | e.g. `Indore` |
| `addressLine` | string | no | e.g. `14, Sneh Nagar` |
| `dateOfBirth` | string | no | e.g. `1992-08-14` |
| `anniversaryDate` | string | no | e.g. `2018-02-05` |
| `preferredLanguage` | enum: `en`, `hi` | no | e.g. `hi` |
| `whatsappOptIn` | boolean | no | e.g. `true` |
| `emailOptIn` | boolean | no | e.g. `false` |

**Example request:** `PATCH /me/profile`

```json
{
  "city": "Indore",
  "preferredLanguage": "hi",
  "dateOfBirth": "1992-08-14",
  "whatsappOptIn": true
}
```

**Response 200**

```json
{
  "user": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
    "role": "DEVOTEE",
    "email": null,
    "phone": "+917799959501",
    "phoneVerified": true,
    "firstName": "Rahul",
    "lastName": "Jain",
    "avatarFileId": null,
    "isActive": true,
    "isDeleted": false,
    "deletedAt": null,
    "lastLoginAt": "2026-11-10T05:36:40.371Z",
    "createdById": null,
    "createdAt": "2026-11-10T05:36:40.348Z",
    "updatedAt": "2026-11-10T05:36:40.375Z"
  },
  "profile": {
    "userId": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "city": "Indore",
    "addressLine": null,
    "dateOfBirth": "1992-08-14",
    "anniversaryDate": null,
    "preferredLanguage": "hi",
    "whatsappOptIn": true,
    "emailOptIn": false,
    "termsAcceptedAt": "2026-11-10T05:36:40.345Z",
    "createdAt": "2026-11-10T05:36:40.348Z",
    "updatedAt": "2026-11-10T05:36:42.883Z"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "property role should not exist"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/me/temples`

My Temples: followed temples, my live campaigns and pending bookings there.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /me/temples`

**Response 200**

```json
{
  "items": [
    {
      "temple": {
        "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
        "name": "Community Mandir 999595",
        "slug": "community-mandir-999595",
        "city": "Indore",
        "sect": "OTHER",
        "coverImageFileId": null,
        "isPublished": true
      },
      "source": "CAMPAIGN",
      "followedAt": "2026-11-10T05:36:40.608Z",
      "myLiveCampaigns": [
        {
          "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
          "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
          "title": "Rahul's birthday for Jeev Daya",
          "slug": "rahuls-birthday-for-jeev-daya",
          "pledgedAmount": "0.00",
          "pledgeCount": 0,
          "goalAmount": "51000.00"
        }
      ],
      "myPendingBookings": []
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/me/temples/{templeId}/follow`

Follow a published temple of my organisation.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/temples/78cd352a…/follow`

**Response 201**

```json
{
  "userId": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "source": "FOLLOWED",
  "createdAt": "2026-11-10T05:36:42.823Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### DELETE `/me/temples/{templeId}/follow`

Unfollow a temple.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `DELETE /me/temples/78cd352a…/follow`

**Response 200**

```json
{
  "unfollowed": true
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### POST `/me/campaigns`

Request a personal campaign (PENDING_APPROVAL; acceptTerms required)

Created as `PENDING_APPROVAL` and sent to the temple’s reviewers. A devotee may have at most 3 pending requests per temple. Creating one follows the temple.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | yes | e.g. `Jirnoddhar of Shikhar`. min 5 chars. max 120 chars |
| `story` | string | yes | e.g. `Our 150-year-old shikhar needs restoration before the monsoon… (50–5000 characters)` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | yes | e.g. `GENERAL` |
| `categoryId` | uuid | no | Org-wide or this temple’s donation category |
| `goalAmount` | number | no | At most ₹10,00,00,000. e.g. `1100000` |
| `suggestedAmounts` | number[] | no |  |
| `startDate` | string | yes | Today or later (IST). e.g. `2026-11-15` |
| `endDate` | string | no | On or after startDate, at most 365 days after it. e.g. `2027-02-15` |
| `coverImageFileId` | uuid | no | An uploaded CAMPAIGN_IMAGE file |
| `allowAnonymous` | boolean | no | e.g. `true` |
| `showDonorWall` | boolean | no | e.g. `true` |
| `templeId` | uuid | yes |  |
| `acceptTerms` | boolean | yes | No commercial promotion, no political content; the money goes to the temple trust. e.g. `true` |
| `imageFileIds` | uuid[] | no |  |

**Example request:** `POST /me/campaigns`

```json
{
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "title": "Rahul's birthday for Jeev Daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "occasion": "BIRTHDAY",
  "goalAmount": 51000,
  "startDate": "2026-11-10",
  "acceptTerms": true,
  "allowAnonymous": true
}
```

**Response 201**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Rahul's birthday for Jeev Daya",
  "slug": "rahuls-birthday-for-jeev-daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "PENDING_APPROVAL",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": null,
  "reviewedAt": null,
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.599Z",
  "updatedAt": "2026-11-10T05:36:40.599Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": null,
  "images": [],
  "statusHistory": [
    {
      "id": "ffa3b0b1-9671-4ddd-978e-f8d84082889d",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.605Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    }
  ],
  "volunteerCount": 0,
  "temple": {
    "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
    "name": "Community Mandir 999595",
    "slug": "community-mandir-999595"
  },
  "shareUrl": "http://localhost:5173/demo-jain-trust/temples/community-mandir-999595/campaigns/rahuls-birthday-for-jeev-daya",
  "pledges": [],
  "volunteers": []
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "acceptTerms must be true"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `403 PERSONAL_CAMPAIGNS_DISABLED`: The temple is unpublished, inactive, or does not accept personal campaigns.
- `429 TOO_MANY_PENDING_REQUESTS`: You already have 3 requests waiting at this temple.

### GET `/me/campaigns`

My personal campaigns, any status.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `type` | enum: `TEMPLE`, `PERSONAL` |  |
| `status` | enum: `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, `CANCELLED` |  |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` |  |
| `q` | string | e.g. `shikhar` |

**Example request:** `GET /me/campaigns`

**Response 200**

```json
{
  "items": [
    {
      "id": "b6aa0bef-d815-43ca-8e48-a685f09a4bf6",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "type": "PERSONAL",
      "occasion": "BIRTHDAY",
      "title": "Rahul's birthday for Jeev Daya",
      "slug": "rahuls-birthday-for-jeev-daya",
      "story": "For my birthday this year I want to feed birds and animals at the panjrapole. Please join me in this act of compassion.",
      "categoryId": "62ba668e-c805-4e8d-8f82-63d0f8115180",
      "goalAmount": "51000.00",
      "suggestedAmounts": [
        501,
        1100,
        2100
      ],
      "startDate": "2026-11-15",
      "endDate": "2026-12-15",
      "coverImageFileId": null,
      "status": "PENDING_APPROVAL",
      "allowAnonymous": true,
      "showDonorWall": true,
      "isFeatured": false,
      "createdById": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
      "reviewedById": null,
      "reviewedAt": null,
      "rejectionReason": null,
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "raisedAmount": "0.00",
      "donorCount": 0,
      "createdAt": "2026-11-10T05:36:19.327Z",
      "updatedAt": "2026-11-10T05:36:19.327Z",
      "category": {
        "id": "62ba668e-c805-4e8d-8f82-63d0f8115180",
        "name": "Jeev Daya"
      },
      "coverImage": null,
      "createdBy": {
        "id": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
        "firstName": "Rahul",
        "lastName": "Jain"
      },
      "temple": {
        "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
        "name": "Shri Parshwanath Jain Mandir",
        "slug": "shri-parshwanath-jain-mandir"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/me/campaigns/{id}`

My campaign: totals, history, pledges without contact details, approved volunteers.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `GET /me/campaigns/d8e926a5…`

**Response 200**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Rahul's birthday for Jeev Daya",
  "slug": "rahuls-birthday-for-jeev-daya",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "LIVE",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:40.982Z",
  "rejectionReason": null,
  "pledgedAmount": "3200.00",
  "pledgeCount": 2,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.599Z",
  "updatedAt": "2026-11-10T05:36:41.206Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "ffa3b0b1-9671-4ddd-978e-f8d84082889d",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.605Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "c742de9a-b8a1-41f6-a618-d92b8d3ea7d2",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "LIVE",
      "note": "Anumodana",
      "createdAt": "2026-11-10T05:36:40.991Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    }
  ],
  "volunteerCount": 0,
  "temple": {
    "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
    "name": "Community Mandir 999595",
    "slug": "community-mandir-999595"
  },
  "shareUrl": "http://localhost:5173/demo-jain-trust/temples/community-mandir-999595/campaigns/rahuls-birthday-for-jeev-daya",
  "pledges": [
    {
      "id": "c63e55d3-dc2d-478c-bfb3-8408045c8f6a",
      "amount": "2100.00",
      "message": null,
      "status": "PLEDGED",
      "createdAt": "2026-11-10T05:36:41.200Z",
      "name": "Anonymous"
    },
    {
      "id": "b811f8de-96cc-49f3-a985-ae1c96a56ec8",
      "amount": "1100.00",
      "message": "Anumodana",
      "status": "PLEDGED",
      "createdAt": "2026-11-10T05:36:41.122Z",
      "name": "Sunita Shah"
    }
  ],
  "volunteers": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### PATCH `/me/campaigns/{id}`

Edit (resubmits a rejected one; after approval only story and images: FIELD_LOCKED)

While `PENDING_APPROVAL` any field can change. Editing a `REJECTED` campaign submits it again. After approval only `story`, `coverImageFileId` and `imageFileIds` can change.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | no | e.g. `Jirnoddhar of Shikhar`. min 5 chars. max 120 chars |
| `story` | string | no | e.g. `Our 150-year-old shikhar needs restoration before the monsoon… (50–5000 characters)` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | no | e.g. `GENERAL` |
| `categoryId` | uuid | no | Org-wide or this temple’s donation category |
| `goalAmount` | number | no | At most ₹10,00,00,000. e.g. `1100000` |
| `suggestedAmounts` | number[] | no |  |
| `startDate` | string | no | Today or later (IST). e.g. `2026-11-15` |
| `endDate` | string | no | On or after startDate, at most 365 days after it. e.g. `2027-02-15` |
| `coverImageFileId` | uuid | no | An uploaded CAMPAIGN_IMAGE file |
| `allowAnonymous` | boolean | no | e.g. `true` |
| `showDonorWall` | boolean | no | e.g. `true` |
| `imageFileIds` | uuid[] | no | Replaces the gallery (CAMPAIGN_IMAGE files) |

**Example request:** `PATCH /me/campaigns/6169ecb6…`

```json
{
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today. More detail added."
}
```

**Response 200**

```json
{
  "id": "6169ecb6-868b-4383-866f-84c145adf470",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Second request title",
  "slug": "second-request-title",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today. More detail added.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "PENDING_APPROVAL",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:41.559Z",
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.732Z",
  "updatedAt": "2026-11-10T05:36:41.640Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "images": [],
  "statusHistory": [
    {
      "id": "6fc19cb6-79ca-489b-b9e8-d372a9a07f05",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.736Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "0921bd93-80ee-4ae1-b52c-e2ca31db6e44",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "REJECTED",
      "note": "Please add more detail",
      "createdAt": "2026-11-10T05:36:41.568Z",
      "changedBy": {
        "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
        "firstName": "Comm",
        "lastName": null
      }
    },
    {
      "id": "012edd27-03a2-4ad7-a0aa-ac16561e6cbd",
      "fromStatus": "REJECTED",
      "toStatus": "PENDING_APPROVAL",
      "note": "Edited and resubmitted",
      "createdAt": "2026-11-10T05:36:41.645Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    }
  ],
  "volunteerCount": 0,
  "temple": {
    "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
    "name": "Community Mandir 999595",
    "slug": "community-mandir-999595"
  },
  "shareUrl": "http://localhost:5173/demo-jain-trust/temples/community-mandir-999595/campaigns/second-request-title",
  "pledges": [],
  "volunteers": []
}
```

**Errors**

- `400 FIELD_LOCKED`: After approval only the story and images can change.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 INVALID_STATUS_TRANSITION`: Closed and cancelled campaigns cannot be edited.

### POST `/me/campaigns/{id}/cancel`

Cancel while PENDING_APPROVAL or REJECTED.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/campaigns/0804f580…/cancel`

**Response 200**

```json
{
  "id": "0804f580-42c5-4cd0-a631-744050440533",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "title": "Third request title",
  "slug": "third-request-title",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "categoryId": null,
  "goalAmount": "51000.00",
  "suggestedAmounts": null,
  "startDate": "2026-11-10",
  "endDate": null,
  "coverImageFileId": null,
  "status": "CANCELLED",
  "allowAnonymous": true,
  "showDonorWall": true,
  "isFeatured": false,
  "createdById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "reviewedById": null,
  "reviewedAt": null,
  "rejectionReason": null,
  "pledgedAmount": "0.00",
  "pledgeCount": 0,
  "raisedAmount": "0.00",
  "donorCount": 0,
  "createdAt": "2026-11-10T05:36:40.821Z",
  "updatedAt": "2026-11-10T05:36:41.716Z",
  "category": null,
  "coverImage": null,
  "createdBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": null,
  "images": [],
  "statusHistory": [
    {
      "id": "5d09215f-eabc-467a-9a65-0327a2fe8e49",
      "fromStatus": null,
      "toStatus": "PENDING_APPROVAL",
      "note": "Submitted",
      "createdAt": "2026-11-10T05:36:40.828Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    },
    {
      "id": "0c3c1eeb-df7b-4576-81cd-29c38d582700",
      "fromStatus": "PENDING_APPROVAL",
      "toStatus": "CANCELLED",
      "note": "Cancelled by the creator",
      "createdAt": "2026-11-10T05:36:41.722Z",
      "changedBy": {
        "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
        "firstName": "Rahul",
        "lastName": "Jain"
      }
    }
  ],
  "volunteerCount": 0,
  "temple": {
    "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
    "name": "Community Mandir 999595",
    "slug": "community-mandir-999595"
  },
  "shareUrl": "http://localhost:5173/demo-jain-trust/temples/community-mandir-999595/campaigns/third-request-title",
  "pledges": [],
  "volunteers": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 INVALID_STATUS_TRANSITION`: Only `PENDING_APPROVAL` or `REJECTED` campaigns can be cancelled.

### GET `/me/pledges`

My pledges.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /me/pledges`

**Response 200**

```json
{
  "items": [
    {
      "id": "c63e55d3-dc2d-478c-bfb3-8408045c8f6a",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "campaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
      "userId": "3bf0e7ba-7791-4e8c-9bd2-867a6c24189a",
      "name": "Priya",
      "phone": "+917799959502",
      "email": null,
      "amount": "2100.00",
      "message": null,
      "isAnonymous": true,
      "status": "PLEDGED",
      "remindedAt": null,
      "createdAt": "2026-11-10T05:36:41.200Z",
      "updatedAt": "2026-11-10T05:36:41.200Z",
      "campaign": {
        "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
        "title": "Rahul's birthday for Jeev Daya",
        "slug": "rahuls-birthday-for-jeev-daya",
        "status": "LIVE"
      },
      "temple": {
        "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
        "name": "Community Mandir 999595",
        "slug": "community-mandir-999595"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/me/pledges/{id}/cancel`

Cancel a PLEDGED or REMINDED pledge (updates the campaign totals)

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/pledges/c63e55d3…/cancel`

**Response 200**

```json
{
  "id": "c63e55d3-dc2d-478c-bfb3-8408045c8f6a",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "campaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "userId": "3bf0e7ba-7791-4e8c-9bd2-867a6c24189a",
  "name": "Priya",
  "phone": "+917799959502",
  "email": null,
  "amount": "2100.00",
  "message": null,
  "isAnonymous": true,
  "status": "CANCELLED",
  "remindedAt": null,
  "createdAt": "2026-11-10T05:36:41.200Z",
  "updatedAt": "2026-11-10T05:36:41.407Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 INVALID_STATUS_TRANSITION`: Only `PLEDGED` or `REMINDED` pledges can be cancelled.

### POST `/me/hall-bookings`

Request a hall slot (tomorrow to 365 days; 409 HALL_SLOT_TAKEN if already booked)

`contactName` and `contactPhone` default to your own name and phone. Several devotees may request the same slot; the temple approves one and the others are rejected automatically.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `hallId` | uuid | yes |  |
| `slotId` | uuid | yes |  |
| `bookingDate` | string | yes | Tomorrow to 365 days ahead (IST). e.g. `2026-12-10` |
| `occasion` | enum: `BIRTHDAY`, `ANNIVERSARY`, `PUNYA_TITHI`, `FESTIVAL`, `GENERAL`, `OTHER` | yes | e.g. `BIRTHDAY` |
| `purpose` | string | no | e.g. `Swamivatsalya for 150 guests` |
| `guestCount` | number | no | e.g. `150` |
| `contactName` | string | no | e.g. `Rahul Jain` |
| `contactPhone` | string | no | e.g. `+919999900001` |
| `offeredDonationAmount` | number | no | e.g. `5100` |
| `linkedCampaignId` | uuid | no | My own personal campaign at the same temple |

**Example request:** `POST /me/hall-bookings`

```json
{
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
  "bookingDate": "2026-12-10",
  "occasion": "BIRTHDAY",
  "guestCount": 150,
  "linkedCampaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40"
}
```

**Response 201**

```json
{
  "id": "b7cfe605-4f99-42a6-b0a6-92c08cb3265e",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
  "bookingDate": "2026-12-10",
  "occasion": "BIRTHDAY",
  "purpose": null,
  "guestCount": 150,
  "requestedById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "contactName": "Rahul Jain",
  "contactPhone": "+917799959501",
  "offeredDonationAmount": null,
  "linkedCampaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "status": "PENDING",
  "reviewedById": null,
  "reviewedAt": null,
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:42.104Z",
  "updatedAt": "2026-11-10T05:36:42.104Z",
  "hall": {
    "id": "465d708e-57d2-4c96-a350-cb0a342dd528",
    "name": "Community Hall"
  },
  "slot": {
    "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
    "name": "Evening",
    "startTime": "16:00",
    "endTime": "21:00"
  },
  "requestedBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": null,
  "linkedCampaign": {
    "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
    "title": "Rahul's birthday for Jeev Daya",
    "slug": "rahuls-birthday-for-jeev-daya"
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "guestCount exceeds the hall capacity of 200"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `409 CONFLICT`: You already have a pending request for that hall, slot and date.
- `409 HALL_SLOT_TAKEN`: An approved booking exists for that hall, slot and date.

### GET `/me/hall-bookings`

My hall booking requests.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /me/hall-bookings`

**Response 200**

```json
{
  "items": [
    {
      "id": "0d70f6bc-9791-4d31-ac68-1cf5df777930",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
      "hallId": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "slotId": "36cabafd-571f-4e64-a71b-3085a77a21c7",
      "bookingDate": "2026-12-20",
      "occasion": "BIRTHDAY",
      "purpose": null,
      "guestCount": 100,
      "requestedById": "c0751eb9-7b91-4a79-a49d-978acf16b28c",
      "contactName": "Bina",
      "contactPhone": "+919811100005",
      "offeredDonationAmount": null,
      "linkedCampaignId": null,
      "status": "REJECTED",
      "reviewedById": "45e4d6b2-2069-47c4-b866-393915f44bd2",
      "reviewedAt": "2026-11-10T05:36:52.661Z",
      "reviewNote": "Slot already booked",
      "createdAt": "2026-11-10T05:36:52.565Z",
      "updatedAt": "2026-11-10T05:36:52.674Z",
      "hall": {
        "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
        "name": "Community Hall"
      },
      "slot": {
        "id": "36cabafd-571f-4e64-a71b-3085a77a21c7",
        "name": "Morning",
        "startTime": "08:00",
        "endTime": "13:00"
      },
      "requestedBy": {
        "id": "c0751eb9-7b91-4a79-a49d-978acf16b28c",
        "firstName": "Bina",
        "lastName": null
      },
      "reviewedBy": {
        "id": "45e4d6b2-2069-47c4-b866-393915f44bd2",
        "firstName": "Ashok",
        "lastName": "Jain"
      },
      "linkedCampaign": null,
      "temple": {
        "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
        "name": "Shri Parshwanath Jain Mandir",
        "slug": "shri-parshwanath-jain-mandir"
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/me/hall-bookings/{id}/cancel`

Cancel a PENDING booking, or an APPROVED one dated in the future.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/hall-bookings/b7cfe605…/cancel`

**Response 200**

```json
{
  "id": "b7cfe605-4f99-42a6-b0a6-92c08cb3265e",
  "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
  "bookingDate": "2026-12-10",
  "occasion": "BIRTHDAY",
  "purpose": null,
  "guestCount": 150,
  "requestedById": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
  "contactName": "Rahul Jain",
  "contactPhone": "+917799959501",
  "offeredDonationAmount": null,
  "linkedCampaignId": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "status": "CANCELLED",
  "reviewedById": "aafedc46-b0e4-4973-8e99-b4485538c733",
  "reviewedAt": "2026-11-10T05:36:42.323Z",
  "reviewNote": null,
  "createdAt": "2026-11-10T05:36:42.104Z",
  "updatedAt": "2026-11-10T05:36:42.505Z",
  "hall": {
    "id": "465d708e-57d2-4c96-a350-cb0a342dd528",
    "name": "Community Hall"
  },
  "slot": {
    "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
    "name": "Evening",
    "startTime": "16:00",
    "endTime": "21:00"
  },
  "requestedBy": {
    "id": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
    "firstName": "Rahul",
    "lastName": "Jain"
  },
  "reviewedBy": {
    "id": "aafedc46-b0e4-4973-8e99-b4485538c733",
    "firstName": "Comm",
    "lastName": null
  },
  "linkedCampaign": {
    "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
    "title": "Rahul's birthday for Jeev Daya",
    "slug": "rahuls-birthday-for-jeev-daya"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.
- `409 INVALID_STATUS_TRANSITION`: Only pending bookings, or approved ones dated in the future, can be cancelled.

### GET `/me/volunteer`

My volunteer profile, temples and campaign applications.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `GET /me/volunteer`

**Response 200**

```json
{
  "profile": {
    "userId": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
    "skills": [
      "Photography",
      "Crowd management"
    ],
    "availability": "Weekends",
    "isActive": true,
    "createdAt": "2026-11-10T05:36:19.263Z",
    "updatedAt": "2026-11-10T05:36:19.263Z",
    "temples": [
      {
        "id": "19856c32-99f1-44df-afc1-f1e5156e8041",
        "status": "ACTIVE",
        "joinedAt": "2026-11-10T05:36:19.272Z",
        "temple": {
          "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
          "name": "Shri Parshwanath Jain Mandir",
          "slug": "shri-parshwanath-jain-mandir"
        }
      }
    ],
    "applications": []
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### PUT `/me/volunteer`

Create or update my volunteer profile.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `skills` | string[] | yes |  |
| `availability` | string | no | e.g. `Evenings and weekends` |

**Example request:** `PUT /me/volunteer`

```json
{
  "skills": [
    "Cooking"
  ],
  "availability": "Weekends"
}
```

**Response 200**

```json
{
  "profile": {
    "userId": "cfc0d0c2-a9ba-413e-bc9a-0626efe30da9",
    "skills": [
      "Cooking"
    ],
    "availability": "Weekends",
    "isActive": true,
    "createdAt": "2026-11-10T05:36:42.577Z",
    "updatedAt": "2026-11-10T05:36:42.577Z",
    "temples": [],
    "applications": []
  }
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### POST `/me/volunteer/temples/{templeId}`

Apply to volunteer at a temple (PENDING)

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/volunteer/temples/78cd352a…`

**Response 201**

```json
{
  "id": "4c304311-cbdd-4719-986d-310b9e43c73f",
  "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
  "volunteerProfileId": "cfc0d0c2-a9ba-413e-bc9a-0626efe30da9",
  "status": "PENDING",
  "addedById": null,
  "joinedAt": null,
  "createdAt": "2026-11-10T05:36:42.607Z",
  "updatedAt": "2026-11-10T05:36:42.607Z"
}
```

**Errors**

- `400 BAD_REQUEST`: e.g. "Create your volunteer profile first (PUT /me/volunteer)"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### POST `/me/volunteer/campaigns/{campaignId}`

Apply to help a LIVE or SCHEDULED campaign (APPLIED)

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `roleNote` | string | no | e.g. `Can help with registrations desk` |

**Example request:** `POST /me/volunteer/campaigns/ab3110db…`

```json
{
  "roleNote": "Photography on site"
}
```

**Response 201**

```json
{
  "id": "bf22f7a9-05f6-46b8-ab34-0f539c28ad3f",
  "campaignId": "ab3110db-9f6c-40b7-b96c-e9c6628d7117",
  "volunteerProfileId": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
  "roleNote": "Photography on site",
  "status": "APPLIED",
  "reviewedById": null,
  "reviewedAt": null,
  "createdAt": "2026-11-10T05:37:04.730Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### POST `/me/volunteer/campaigns/{campaignId}/withdraw`

Withdraw my campaign volunteer application.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Example request:** `POST /me/volunteer/campaigns/ab3110db…/withdraw`

**Response 200**

```json
{
  "id": "bf22f7a9-05f6-46b8-ab34-0f539c28ad3f",
  "campaignId": "ab3110db-9f6c-40b7-b96c-e9c6628d7117",
  "volunteerProfileId": "3db6038d-e66a-4397-bd53-3f4eca3c999f",
  "roleNote": "Photography on site",
  "status": "WITHDRAWN",
  "reviewedById": null,
  "reviewedAt": null,
  "createdAt": "2026-11-10T05:37:04.730Z"
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/me/event-registrations`

My event registrations.

**Access:** Any logged-in user except `PLATFORM_OWNER`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /me/event-registrations`

**Response 200**

```json
{
  "items": [
    {
      "id": "feb47093-34ae-4f3d-b566-2792106b729c",
      "eventId": "51e4e17e-c065-410b-b649-9de80e0bfe10",
      "userId": "18f76f2d-6d53-4741-988d-40ccc04cc0bc",
      "name": "Rahul",
      "phone": "+917799959501",
      "attendees": 2,
      "asVolunteer": false,
      "status": "REGISTERED",
      "createdAt": "2026-11-10T05:36:42.995Z",
      "event": {
        "id": "51e4e17e-c065-410b-b649-9de80e0bfe10",
        "title": "Paryushan Mahaparva",
        "slug": "paryushan-mahaparva",
        "startsAt": "2027-01-09T00:30:00.000Z",
        "endsAt": null,
        "venue": null,
        "temple": {
          "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
          "name": "Community Mandir 999595",
          "slug": "community-mandir-999595"
        }
      }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

---

## Public website

No login. The organisation is identified by its slug. Only published, active temples, `LIVE` / `SCHEDULED` / `CLOSED` campaigns and published events are visible. Users’ phone numbers, emails and IDs are never returned.

| Method | Path | Summary |
|---|---|---|
| GET | `/public/{orgSlug}` | Organisation name, logo and city |
| GET | `/public/{orgSlug}/temples` | Published temples (filters: city, sect, q) |
| GET | `/public/{orgSlug}/temples/{templeSlug}` | Temple profile: images, timings, map, live campaigns, upcoming events, halls |
| GET | `/public/{orgSlug}/temples/{templeSlug}/campaigns` | Campaigns (?status=LIVE|SCHEDULED|CLOSED, ?type) |
| GET | `/public/{orgSlug}/temples/{templeSlug}/campaigns/{campaignSlug}` | Campaign page: story, totals, progress, days left, donor wall, share links |
| POST | `/public/{orgSlug}/temples/{templeSlug}/campaigns/{campaignSlug}/pledges` | Pledge support (no payment yet); optional login links it to the account |
| GET | `/public/{orgSlug}/temples/{templeSlug}/events` | Published events (?when=upcoming|past) |
| GET | `/public/{orgSlug}/temples/{templeSlug}/events/{eventSlug}` | Event page with spots left |
| POST | `/public/{orgSlug}/temples/{templeSlug}/events/{eventSlug}/registrations` | Register for an event (409 EVENT_FULL, 409 for a phone already registered) |
| GET | `/public/{orgSlug}/temples/{templeSlug}/halls` | Bookable halls with slots and suggested donation |
| GET | `/public/{orgSlug}/temples/{templeSlug}/halls/{hallId}/availability` | ?month=YYYY-MM → AVAILABLE / BOOKED per date and slot |

### GET `/public/{orgSlug}`

Organisation name, logo and city.

**Access:** Public.

**Example request:** `GET /public/demo-jain-trust`

**Response 200**

```json
{
  "name": "Shri Jain Shwetambar Trust (Demo)",
  "slug": "demo-jain-trust",
  "logoUrl": null,
  "city": "Indore",
  "state": "Madhya Pradesh"
}
```

**Errors**

- `404 NOT_FOUND`: No such record in your scope.

### GET `/public/{orgSlug}/temples`

Published temples (filters: city, sect, q)

**Access:** Public.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `city` | string | e.g. `Indore` |
| `sect` | enum: `DIGAMBAR`, `SHWETAMBAR`, `OTHER` |  |
| `q` | string | e.g. `parshwanath` |

**Example request:** `GET /public/demo-jain-trust/temples?city=indore`

**Response 200**

```json
{
  "items": [
    {
      "id": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "name": "Community Mandir 999595",
      "slug": "community-mandir-999595",
      "sect": "OTHER",
      "mulnayakBhagwan": null,
      "city": "Indore",
      "state": null,
      "shortDescription": null,
      "coverImageUrl": null
    }
  ],
  "total": 4,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: e.g. "Organisation not found"

### GET `/public/{orgSlug}/temples/{templeSlug}`

Temple profile: images, timings, map, live campaigns, upcoming events, halls.

**Access:** Public.

**Example request:** `GET /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir`

**Response 200**

```json
{
  "id": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "name": "Shri Parshwanath Jain Mandir",
  "slug": "shri-parshwanath-jain-mandir",
  "sect": "SHWETAMBAR",
  "mulnayakBhagwan": "Bhagwan Parshwanath",
  "description": "A historic Shwetambar temple in the heart of Indore with a carved marble shikhar.",
  "trustName": "Shri Jain Shwetambar Trust",
  "addressLine": "Itwaria Bazar",
  "city": "Indore",
  "state": "Madhya Pradesh",
  "pincode": "452002",
  "latitude": 22.7196,
  "longitude": 75.8577,
  "mapUrl": "https://maps.google.com/?q=22.7196,75.8577",
  "phone": "+917312345601",
  "email": null,
  "darshanTimings": [
    {
      "to": "12:00",
      "from": "05:30",
      "label": "Morning darshan"
    },
    {
      "to": "21:00",
      "from": "16:00",
      "label": "Evening darshan"
    }
  ],
  "coverImageUrl": null,
  "images": [
    {
      "url": "/uploads/org/7a928aa9-22bc-4121-a69d-dbb1b442c45c/temple_image/2026/11/349199cc-58d2-4a8b-b4b7-3187b3e06abb.png",
      "caption": "Shikhar at sunrise",
      "sortOrder": 0
    }
  ],
  "allowPersonalCampaigns": true,
  "liveCampaigns": [
    {
      "id": "ab3110db-9f6c-40b7-b96c-e9c6628d7117",
      "slug": "jirnoddhar-of-shikhar",
      "title": "Jirnoddhar of Shikhar",
      "type": "TEMPLE",
      "occasion": "GENERAL",
      "status": "LIVE",
      "goalAmount": "1100000.00",
      "pledgedAmount": "83000.00",
      "pledgeCount": 3,
      "startDate": "2026-10-31",
      "endDate": "2027-01-29",
      "isFeatured": true,
      "category": "Jirnoddhar (Renovation)",
      "coverImageUrl": null,
      "progressPercent": 7.5,
      "daysLeft": 80,
      "startedBy": null
    },
    {
      "id": "b6b34c1b-0ec0-47b0-b538-1a48889df818",
      "slug": "ankits-birthday-seva",
      "title": "Ankit's birthday seva",
      "type": "PERSONAL",
      "occasion": "BIRTHDAY",
      "status": "LIVE",
      "goalAmount": "21000.00",
      "pledgedAmount": "2100.00",
      "pledgeCount": 1,
      "startDate": "2026-11-10",
      "endDate": null,
      "isFeatured": false,
      "category": null,
      "coverImageUrl": null,
      "progressPercent": 10,
      "daysLeft": null,
      "startedBy": "Started by Ankit M."
    },
    {
      "id": "66751fb9-1297-4218-ade7-b4edd1db7351",
      "slug": "starts-tomorrow",
      "title": "Starts tomorrow",
      "type": "TEMPLE",
      "occasion": "GENERAL",
      "status": "LIVE",
      "goalAmount": null,
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "startDate": "2026-11-11",
      "endDate": null,
      "isFeatured": false,
      "category": null,
      "coverImageUrl": null,
      "progressPercent": null,
      "daysLeft": null,
      "startedBy": null
    }
  ],
  "upcomingEvents": [
    {
      "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
      "slug": "paryushan-mahaparva",
      "title": "Paryushan Mahaparva",
      "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
      "type": "FESTIVAL",
      "startsAt": "2027-08-28T00:30:00.000Z",
      "endsAt": "2027-09-04T15:30:00.000Z",
      "venue": "Main mandap",
      "registrationEnabled": true,
      "maxRegistrations": 500,
      "coverImageUrl": null
    }
  ],
  "halls": [
    {
      "id": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
      "name": "Bhojanshala Dining Hall",
      "type": "HALL",
      "capacity": 120,
      "description": null,
      "amenities": [
        "Fans",
        "Drinking water"
      ],
      "suggestedDonation": null,
      "slots": [
        {
          "id": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
          "name": "Lunch",
          "startTime": "11:00",
          "endTime": "15:00"
        },
        {
          "id": "89922f7b-04b9-44fc-b074-7b59eb3a836e",
          "name": "Dinner",
          "startTime": "18:00",
          "endTime": "22:00"
        }
      ],
      "coverImageUrl": null
    },
    {
      "id": "7bec8e65-a544-40bd-8b4b-08d2fcbb9ffb",
      "name": "Community Hall",
      "type": "HALL",
      "capacity": 200,
      "description": null,
      "amenities": [
        "Fans",
        "Drinking water"
      ],
      "suggestedDonation": "5100.00",
      "slots": [
        {
          "id": "36cabafd-571f-4e64-a71b-3085a77a21c7",
          "name": "Morning",
          "startTime": "08:00",
          "endTime": "13:00"
        },
        {
          "id": "1b659d3e-fb12-4acb-94dd-d227776f607b",
          "name": "Full Day",
          "startTime": "08:00",
          "endTime": "21:00"
        },
        {
          "id": "2104098c-9839-4369-9592-e1789d523a9f",
          "name": "Evening",
          "startTime": "16:00",
          "endTime": "21:00"
        }
      ],
      "coverImageUrl": null
    }
  ]
}
```

**Errors**

- `404 NOT_FOUND`: e.g. "Temple not found"

### GET `/public/{orgSlug}/temples/{templeSlug}/campaigns`

Campaigns (?status=LIVE|SCHEDULED|CLOSED, ?type)

**Access:** Public.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `status` | enum: `LIVE`, `SCHEDULED`, `CLOSED` | Default: all three |
| `type` | enum: `TEMPLE`, `PERSONAL` |  |

**Example request:** `GET /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir/campaigns?status=LIVE`

**Response 200**

```json
{
  "items": [
    {
      "id": "ab3110db-9f6c-40b7-b96c-e9c6628d7117",
      "slug": "jirnoddhar-of-shikhar",
      "title": "Jirnoddhar of Shikhar",
      "type": "TEMPLE",
      "occasion": "GENERAL",
      "status": "LIVE",
      "goalAmount": "1100000.00",
      "pledgedAmount": "83000.00",
      "pledgeCount": 3,
      "startDate": "2026-10-31",
      "endDate": "2027-01-29",
      "isFeatured": true,
      "category": "Jirnoddhar (Renovation)",
      "coverImageUrl": null,
      "progressPercent": 7.5,
      "daysLeft": 80,
      "startedBy": null
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/public/{orgSlug}/temples/{templeSlug}/campaigns/{campaignSlug}`

Campaign page: story, totals, progress, days left, donor wall, share links.

`donorWall` holds the latest 50 pledges (only when `showDonorWall` is on); anonymous pledgers appear as "Anonymous".

**Access:** Public.

**Example request:** `GET /public/demo-jain-trust/temples/community-mandir-999595/campaigns/rahuls-birthday-for-jeev-daya`

**Response 200**

```json
{
  "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
  "slug": "rahuls-birthday-for-jeev-daya",
  "title": "Rahul's birthday for Jeev Daya",
  "type": "PERSONAL",
  "occasion": "BIRTHDAY",
  "status": "LIVE",
  "goalAmount": "51000.00",
  "pledgedAmount": "3200.00",
  "pledgeCount": 2,
  "startDate": "2026-11-10",
  "endDate": null,
  "isFeatured": false,
  "category": null,
  "coverImageUrl": null,
  "progressPercent": 6.3,
  "daysLeft": null,
  "startedBy": "Started by Rahul J.",
  "story": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
  "suggestedAmounts": null,
  "allowAnonymous": true,
  "showDonorWall": true,
  "temple": {
    "name": "Community Mandir 999595",
    "slug": "community-mandir-999595"
  },
  "images": [],
  "donorWall": [
    {
      "name": "Anonymous",
      "amount": "2100.00",
      "message": null,
      "when": "just now"
    },
    {
      "name": "Sunita Shah",
      "amount": "1100.00",
      "message": "Anumodana",
      "when": "just now"
    }
  ],
  "share": {
    "url": "http://localhost:5173/demo-jain-trust/temples/community-mandir-999595/campaigns/rahuls-birthday-for-jeev-daya",
    "whatsappUrl": "https://wa.me/?text=Rahul's%20birthday%20for%20Jeev%20Daya%2…",
    "ogTitle": "Rahul's birthday for Jeev Daya",
    "ogDescription": "This is a heartfelt story about why we are raising support for this sacred cause at our temple today.",
    "ogImage": null
  }
}
```

**Errors**

- `404 NOT_FOUND`: e.g. "Campaign not found"

### POST `/public/{orgSlug}/temples/{templeSlug}/campaigns/{campaignSlug}/pledges`

Pledge support (no payment yet); optional login links it to the account.

No payment is taken in Phase 1; the pledger gets a thank-you message. When the caller is logged in, the pledge is linked to their account and they follow the temple.

**Access:** Public. A Bearer token is optional; when sent it must be valid.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Sunita Shah` |
| `phone` | string | yes | e.g. `+919812345678` |
| `email` | string | no | e.g. `sunita@example.com` |
| `amount` | number | yes | ₹1 to ₹1,00,00,000. e.g. `1100` |
| `message` | string | no | e.g. `In memory of my grandmother` |
| `isAnonymous` | boolean | no | e.g. `false` |

**Example request:** `POST /public/demo-jain-trust/temples/community-mandir-999595/campaigns/rahuls-birthday-for-jeev-daya/pledges`

```json
{
  "name": "Sunita Shah",
  "phone": "9812345678",
  "amount": 1100,
  "message": "Anumodana"
}
```

**Response 201**

```json
{
  "id": "b811f8de-96cc-49f3-a985-ae1c96a56ec8",
  "amount": "1100.00",
  "status": "PLEDGED",
  "isAnonymous": false,
  "createdAt": "2026-11-10T05:36:41.122Z",
  "campaign": {
    "id": "d8e926a5-e622-47ad-ab47-2925cbc6af40",
    "pledgedAmount": "1100.00",
    "pledgeCount": 1
  }
}
```

**Errors**

- `400 BAD_REQUEST`: Anonymous pledge to a campaign that does not allow them.
- `400 VALIDATION_FAILED`: e.g. "name must be longer than or equal to 2 characters"
- `404 NOT_FOUND`: No such record in your scope.
- `409 CAMPAIGN_NOT_LIVE`: The campaign is not `LIVE`.
- `409 DUPLICATE_PLEDGE`: The same phone pledged to this campaign in the last 10 minutes.
- `429 TOO_MANY_REQUESTS`: More than 5 pledges from this IP in an hour.

### GET `/public/{orgSlug}/temples/{templeSlug}/events`

Published events (?when=upcoming|past)

**Access:** Public.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `when` | enum: `upcoming`, `past` | default `upcoming` |

**Example request:** `GET /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir/events`

**Response 200**

```json
{
  "items": [
    {
      "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
      "slug": "paryushan-mahaparva",
      "title": "Paryushan Mahaparva",
      "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
      "type": "FESTIVAL",
      "startsAt": "2027-08-28T00:30:00.000Z",
      "endsAt": "2027-09-04T15:30:00.000Z",
      "venue": "Upashray hall",
      "registrationEnabled": true,
      "maxRegistrations": 500,
      "coverImageUrl": null
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/public/{orgSlug}/temples/{templeSlug}/events/{eventSlug}`

Event page with spots left.

**Access:** Public.

**Example request:** `GET /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir/events/paryushan-mahaparva`

**Response 200**

```json
{
  "id": "f8c21aca-07c4-4fc3-b5b7-4455f345b2dc",
  "slug": "paryushan-mahaparva",
  "title": "Paryushan Mahaparva",
  "description": "Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.",
  "type": "FESTIVAL",
  "startsAt": "2027-08-28T00:30:00.000Z",
  "endsAt": "2027-09-04T15:30:00.000Z",
  "venue": "Upashray hall",
  "registrationEnabled": true,
  "maxRegistrations": 500,
  "coverImageUrl": null,
  "spotsLeft": 500
}
```

**Errors**

- `404 NOT_FOUND`: e.g. "Event not found"

### POST `/public/{orgSlug}/temples/{templeSlug}/events/{eventSlug}/registrations`

Register for an event (409 EVENT_FULL, 409 for a phone already registered)

**Access:** Public. A Bearer token is optional; when sent it must be valid.

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | e.g. `Sunita Shah` |
| `phone` | string | yes | e.g. `+919812345678` |
| `attendees` | number | yes | e.g. `2` |
| `asVolunteer` | boolean | no | Logged-in callers need a volunteer profile. e.g. `false` |

**Example request:** `POST /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir/events/paryushan-mahaparva/registrations`

```json
{
  "name": "Rahul Jain",
  "phone": "+919999900001",
  "attendees": 3,
  "asVolunteer": true
}
```

**Response 201**

```json
{
  "id": "8fae3a24-9293-44c6-8c8a-e1c3f00f34c7",
  "name": "Rahul Jain",
  "attendees": 3,
  "asVolunteer": true,
  "status": "REGISTERED",
  "createdAt": "2026-11-10T05:37:03.869Z"
}
```

**Errors**

- `400 BAD_REQUEST`: Registration is closed, or `asVolunteer` was sent by a logged-in user without a volunteer profile.
- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: No such record in your scope.
- `409 CONFLICT`: This phone number is already registered.
- `409 EVENT_FULL`: The event reached `maxRegistrations`.

### GET `/public/{orgSlug}/temples/{templeSlug}/halls`

Bookable halls with slots and suggested donation.

**Access:** Public.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |

**Example request:** `GET /public/demo-jain-trust/temples/shri-parshwanath-jain-mandir/halls`

**Response 200**

```json
{
  "items": [
    {
      "id": "f330d74c-d30e-4586-ae7d-a5fcaf0d7d43",
      "name": "Bhojanshala Dining Hall",
      "type": "HALL",
      "capacity": 120,
      "description": null,
      "amenities": [
        "Fans",
        "Drinking water"
      ],
      "suggestedDonation": null,
      "slots": [
        {
          "id": "8dd94e57-a5fd-4f5f-a601-74d798d06dd7",
          "name": "Lunch",
          "startTime": "11:00",
          "endTime": "15:00"
        },
        {
          "id": "89922f7b-04b9-44fc-b074-7b59eb3a836e",
          "name": "Dinner",
          "startTime": "18:00",
          "endTime": "22:00"
        }
      ],
      "coverImageUrl": null
    }
  ],
  "total": 2,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: No such record in your scope.

### GET `/public/{orgSlug}/temples/{templeSlug}/halls/{hallId}/availability`

?month=YYYY-MM → AVAILABLE / BOOKED per date and slot.

**Access:** Public.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `month` | string | Defaults to the current month (IST). e.g. `2026-12` |

**Example request:** `GET /public/demo-jain-trust/temples/community-mandir-999595/halls/465d708e…/availability?month=2026-12`

**Response 200**

```json
{
  "hallId": "465d708e-57d2-4c96-a350-cb0a342dd528",
  "month": "2026-12",
  "slots": [
    {
      "id": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
      "name": "Evening",
      "startTime": "16:00",
      "endTime": "21:00"
    }
  ],
  "days": [
    {
      "date": "2026-12-01",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE"
        }
      ]
    },
    {
      "date": "2026-12-02",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE"
        }
      ]
    },
    {
      "date": "2026-12-03",
      "slots": [
        {
          "slotId": "26246924-8ee0-44f3-9765-6fd0f37d7ac9",
          "status": "AVAILABLE"
        }
      ]
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `404 NOT_FOUND`: No such record in your scope.

---

## Dashboards and reports

Reports return `{ report, filters, summary?, rows, … }`; add `?format=xlsx` for an Excel file.

| Method | Path | Summary |
|---|---|---|
| GET | `/temples/{templeId}/dashboard` | Today: attendance, pending counts, low stock, live campaigns, events (sections by permission) |
| GET | `/temples/{templeId}/reports/attendance` | Attendance totals per staff member for ?month (?format=xlsx needs report.export) |
| GET | `/temples/{templeId}/reports/stock` | Current stock and value at the last purchase price |
| GET | `/temples/{templeId}/reports/stock-movements` | Stock movements ?from&to&type |
| GET | `/temples/{templeId}/reports/expenses` | Expenses ?from&to&groupBy=category|month (approved only by default) |
| GET | `/temples/{templeId}/reports/campaigns` | Per campaign: goal, pledged, pledge count, status |
| GET | `/temples/{templeId}/reports/hall-bookings` | Hall bookings ?from&to by hall and status |
| GET | `/org/dashboard` | Per temple: staff, attendance %, pending approvals, low stock, live campaigns, pledged; plus totals |
| GET | `/org/reports/{report}` | Any temple report across all temples (rows carry templeId); same filters as the temple route |

### GET `/temples/{templeId}/dashboard`

Today: attendance, pending counts, low stock, live campaigns, events (sections by permission)

**Access:** Permission `temple.view`. Each section appears only when you hold its permission.

**Example request:** `GET /temples/082c84f5…/dashboard`

**Response 200**

```json
{
  "temple": {
    "id": "082c84f5-faca-4d78-b896-e9baffba02ce",
    "name": "Report Mandir 003432"
  },
  "date": "2026-11-10",
  "attendance": {
    "totalStaff": 1,
    "present": 1,
    "late": 0,
    "halfDay": 0,
    "absent": 0,
    "onLeave": 0,
    "notMarked": 0
  },
  "pending": {
    "leaves": 0,
    "expenses": 1,
    "campaignRequests": 0,
    "hallBookings": 0,
    "volunteerApplications": 0
  },
  "lowStockCount": 1,
  "liveCampaigns": [
    {
      "id": "00ee711f-1ef4-4305-b886-ed44d0f7c157",
      "title": "Report Campaign",
      "slug": "report-campaign",
      "type": "TEMPLE",
      "goalAmount": "10000.00",
      "pledgedAmount": "0.00",
      "pledgeCount": 0
    }
  ],
  "upcomingEvents": []
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/attendance`

Attendance totals per staff member for ?month (?format=xlsx needs report.export)

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `month` | string | Defaults to the current month (IST). e.g. `2026-11` |

**Example request:** `GET /temples/082c84f5…/reports/attendance?month=2026-11`

**Response 200**

```json
{
  "report": "attendance",
  "filters": {
    "month": "2026-11"
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "memberId": "d7ee4bab-517e-4c80-b4b2-bdd29cd5d3b6",
      "name": "Viewer",
      "employeeCode": null,
      "designation": "Viewer 003432",
      "P": 1,
      "L": 0,
      "HD": 0,
      "A": 0,
      "OL": 0,
      "H": 0,
      "presentDays": 1
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/stock`

Current stock and value at the last purchase price.

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |

**Example request:** `GET /temples/082c84f5…/reports/stock`

**Response 200**

```json
{
  "report": "stock",
  "filters": {},
  "summary": {
    "itemCount": 1,
    "totalValue": "4200.00"
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "itemId": "4471158a-bd15-429f-ba62-2ec31eeee4da",
      "name": "Ghee",
      "category": "Bhojanshala Ration",
      "unit": "LITRE",
      "currentQuantity": "7",
      "reorderLevel": "10",
      "lowStock": true,
      "lastPurchasePrice": "600.00",
      "stockValue": "4200.00"
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: report.export"
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/stock-movements`

Stock movements ?from&to&type.

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `from` | string | Defaults to the first day of the current month. e.g. `2026-11-01` |
| `to` | string | Defaults to today. e.g. `2026-11-30` |
| `type` | enum: `IN_PURCHASE`, `IN_DONATION`, `IN_ADJUSTMENT`, `OUT_USAGE`, `OUT_BHOJANSHALA`, `OUT_DAMAGED`, `OUT_ADJUSTMENT` |  |

**Example request:** `GET /temples/082c84f5…/reports/stock-movements?from=2026-11-10&to=2026-11-10`

**Response 200**

```json
{
  "report": "stock-movements",
  "filters": {
    "from": "2026-11-10",
    "to": "2026-11-10",
    "type": null
  },
  "summary": {
    "movementCount": 2,
    "countByType": {
      "IN_ADJUSTMENT": 1,
      "IN_PURCHASE": 1
    }
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "at": "2026-11-10T05:36:44.173Z",
      "item": "Ghee",
      "unit": "LITRE",
      "type": "IN_ADJUSTMENT",
      "quantity": "5",
      "balanceAfter": "5",
      "note": "Opening stock",
      "performedBy": "Rep"
    },
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "at": "2026-11-10T05:36:44.234Z",
      "item": "Ghee",
      "unit": "LITRE",
      "type": "IN_PURCHASE",
      "quantity": "2",
      "balanceAfter": "7",
      "note": "Purchase",
      "performedBy": "Rep"
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/expenses`

Expenses ?from&to&groupBy=category|month (approved only by default)

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `from` | string | Defaults to the first day of the current month. e.g. `2026-11-01` |
| `to` | string | Defaults to today. e.g. `2026-11-30` |
| `groupBy` | enum: `category`, `month` | default `category` |
| `status` | enum: `PENDING`, `APPROVED`, `REJECTED`, `ALL` | default `APPROVED` |

**Example request:** `GET /temples/082c84f5…/reports/expenses?groupBy=month&status=ALL`

**Response 200**

```json
{
  "report": "expenses",
  "filters": {
    "from": "2026-11-01",
    "to": "2026-11-10",
    "groupBy": "month",
    "status": "ALL"
  },
  "summary": {
    "count": 2,
    "total": "1599.00"
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "group": "2026-11",
      "count": 2,
      "total": "1599.00"
    }
  ],
  "expenses": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "expenseDate": "2026-11-10",
      "category": "Bhojanshala",
      "amount": "99.00",
      "paidTo": null,
      "paymentMode": "CASH",
      "status": "PENDING",
      "description": null,
      "createdBy": "Rep"
    },
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "expenseDate": "2026-11-10",
      "category": "Bhojanshala",
      "amount": "1500.00",
      "paidTo": null,
      "paymentMode": "CASH",
      "status": "APPROVED",
      "description": null,
      "createdBy": "Rep"
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "groupBy must be one of the following values: category, month"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/campaigns`

Per campaign: goal, pledged, pledge count, status.

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `status` | enum: `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `SCHEDULED`, `LIVE`, `PAUSED`, `CLOSED`, `CANCELLED` |  |
| `type` | enum: `TEMPLE`, `PERSONAL` |  |

**Example request:** `GET /temples/082c84f5…/reports/campaigns`

**Response 200**

```json
{
  "report": "campaigns",
  "filters": {
    "status": null,
    "type": null
  },
  "summary": {
    "campaignCount": 1,
    "totalPledged": "0.00"
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "campaignId": "00ee711f-1ef4-4305-b886-ed44d0f7c157",
      "title": "Report Campaign",
      "type": "TEMPLE",
      "status": "LIVE",
      "occasion": "GENERAL",
      "category": null,
      "goalAmount": "10000.00",
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "progressPercent": 0,
      "startDate": "2026-11-10",
      "endDate": null,
      "createdBy": "Rep"
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/temples/{templeId}/reports/hall-bookings`

Hall bookings ?from&to by hall and status.

**Access:** Permission `report.view`; `?format=xlsx` also needs `report.export`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `format` | enum: `json`, `xlsx` | default `json` |
| `from` | string | Defaults to the first day of the current month. e.g. `2026-11-01` |
| `to` | string | Defaults to today. e.g. `2026-11-30` |

**Example request:** `GET /temples/082c84f5…/reports/hall-bookings`

**Response 200**

```json
{
  "report": "hall-bookings",
  "filters": {
    "from": "2026-11-01",
    "to": "2026-11-10"
  },
  "summary": {
    "bookingCount": 1
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "hallId": "0fbfc273-ebff-477f-8d26-c43896d398c0",
      "hall": "Hall A",
      "PENDING": 0,
      "APPROVED": 1,
      "REJECTED": 0,
      "CANCELLED": 0,
      "COMPLETED": 0,
      "total": 1
    }
  ],
  "bookings": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "bookingDate": "2026-11-10",
      "hall": "Hall A",
      "slot": "Morning",
      "status": "APPROVED",
      "occasion": "OTHER",
      "guestCount": null,
      "contactName": "Walk In",
      "offeredDonationAmount": null
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: You lack the permission; `message` names the missing keys.
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

### GET `/org/dashboard`

Per temple: staff, attendance %, pending approvals, low stock, live campaigns, pledged; plus totals.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `GET /org/dashboard`

**Response 200**

```json
{
  "date": "2026-11-10",
  "temples": [
    {
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "name": "Community Mandir 999595",
      "slug": "community-mandir-999595",
      "isActive": true,
      "isPublished": true,
      "staffCount": 0,
      "presentToday": 0,
      "todayAttendancePercent": null,
      "pendingApprovals": 1,
      "lowStockCount": 0,
      "liveCampaigns": 2,
      "pledgedTotal": "0.00"
    },
    {
      "templeId": "6c1b7c76-a0ca-4c24-a1ae-aa16f91a3127",
      "name": "Ops Mandir 992474",
      "slug": "ops-mandir-992474",
      "isActive": true,
      "isPublished": false,
      "staffCount": 4,
      "presentToday": 1,
      "todayAttendancePercent": 25,
      "pendingApprovals": 2,
      "lowStockCount": 1,
      "liveCampaigns": 0,
      "pledgedTotal": "0.00"
    },
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "name": "Report Mandir 003432",
      "slug": "report-mandir-003432",
      "isActive": true,
      "isPublished": false,
      "staffCount": 1,
      "presentToday": 1,
      "todayAttendancePercent": 100,
      "pendingApprovals": 1,
      "lowStockCount": 1,
      "liveCampaigns": 1,
      "pledgedTotal": "0.00"
    }
  ],
  "totals": {
    "temples": 7,
    "staffCount": 11,
    "presentToday": 2,
    "todayAttendancePercent": 18.2,
    "pendingApprovals": 6,
    "lowStockCount": 2,
    "liveCampaigns": 4,
    "pledgedTotal": "83000.00"
  }
}
```

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "This action requires one of: SUPER_ADMIN"

### GET `/org/reports/{report}`

Any temple report across all temples (rows carry templeId); same filters as the temple route.

`report` is one of `attendance`, `stock`, `stock-movements`, `expenses`, `campaigns`, `hall-bookings`. It accepts the same query parameters as the temple report of the same name, including `format=xlsx`.

**Access:** Role `SUPER_ADMIN`.

**Example request:** `GET /org/reports/campaigns`

**Response 200**

```json
{
  "report": "campaigns",
  "filters": {
    "status": null,
    "type": null
  },
  "summary": {
    "campaignCount": 7,
    "totalPledged": "83000.00"
  },
  "rows": [
    {
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "templeName": "Report Mandir 003432",
      "campaignId": "00ee711f-1ef4-4305-b886-ed44d0f7c157",
      "title": "Report Campaign",
      "type": "TEMPLE",
      "status": "LIVE",
      "occasion": "GENERAL",
      "category": null,
      "goalAmount": "10000.00",
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "progressPercent": 0,
      "startDate": "2026-11-10",
      "endDate": null,
      "createdBy": "Rep"
    },
    {
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "templeName": "Community Mandir 999595",
      "campaignId": "0804f580-42c5-4cd0-a631-744050440533",
      "title": "Third request title",
      "type": "PERSONAL",
      "status": "CANCELLED",
      "occasion": "BIRTHDAY",
      "category": null,
      "goalAmount": "51000.00",
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "progressPercent": 0,
      "startDate": "2026-11-10",
      "endDate": null,
      "createdBy": "Rahul Jain"
    },
    {
      "templeId": "78cd352a-9e2c-4043-a3f9-6f2700b2a7ac",
      "templeName": "Community Mandir 999595",
      "campaignId": "6169ecb6-868b-4383-866f-84c145adf470",
      "title": "Second request title",
      "type": "PERSONAL",
      "status": "PENDING_APPROVAL",
      "occasion": "BIRTHDAY",
      "category": null,
      "goalAmount": "51000.00",
      "pledgedAmount": "0.00",
      "pledgeCount": 0,
      "progressPercent": 0,
      "startDate": "2026-11-10",
      "endDate": null,
      "createdBy": "Rahul Jain"
    }
  ]
}
```

**Errors**

- `400 VALIDATION_FAILED`: e.g. "report must be one of: attendance, stock, stock-movements, expenses, campaigns, hall-bookings"
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.
- `404 NOT_FOUND`: No such record in your scope.

---

## Audit log

| Method | Path | Summary |
|---|---|---|
| GET | `/audit-logs` | Organisation audit log (filters: templeId, actorId, entityType, action, from, to) |
| GET | `/temples/{templeId}/audit-logs` | Temple audit log (filters: actorId, entityType, action, from, to) |

### GET `/audit-logs`

Organisation audit log (filters: templeId, actorId, entityType, action, from, to)

**Access:** Role `SUPER_ADMIN`.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `actorId` | uuid |  |
| `entityType` | string | e.g. `Designation` |
| `action` | string | e.g. `designation.permissions_updated` |
| `templeId` | uuid |  |

**Example request:** `GET /audit-logs?templeId=082c84f5…&entityType=Expense`

**Response 200**

```json
{
  "items": [
    {
      "id": "5bd4bc86-40db-484c-b99c-352a052d728e",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "actorId": "00929f36-57d9-4431-baba-b8aff51295dc",
      "action": "expense.created",
      "entityType": "Expense",
      "entityId": "64a4caad-a344-4233-8b12-5b2bd6c32560",
      "before": null,
      "after": {
        "id": "64a4caad-a344-4233-8b12-5b2bd6c32560",
        "amount": "99.00",
        "paidTo": null,
        "status": "PENDING",
        "billFile": null,
        "category": {
          "id": "44bec6ab-0d4e-4854-bdc4-95b948c764cc",
          "name": "Bhojanshala"
        },
        "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
        "createdAt": "2026-11-10T05:36:44.428Z",
        "createdBy": {
          "id": "00929f36-57d9-4431-baba-b8aff51295dc",
          "lastName": null,
          "firstName": "Rep"
        },
        "updatedAt": "2026-11-10T05:36:44.428Z",
        "billFileId": null,
        "categoryId": "44bec6ab-0d4e-4854-bdc4-95b948c764cc",
        "reviewNote": null,
        "reviewedAt": null,
        "reviewedBy": null,
        "createdById": "00929f36-57d9-4431-baba-b8aff51295dc",
        "description": null,
        "expenseDate": "2026-11-10",
        "paymentMode": "CASH",
        "reviewedById": null,
        "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c"
      },
      "ip": "127.0.0.1",
      "createdAt": "2026-11-10T05:36:44.438Z",
      "actor": {
        "id": "00929f36-57d9-4431-baba-b8aff51295dc",
        "firstName": "Rep",
        "lastName": null,
        "role": "TEMPLE_ADMIN"
      },
      "temple": {
        "id": "082c84f5-faca-4d78-b896-e9baffba02ce",
        "name": "Report Mandir 003432"
      }
    }
  ],
  "total": 3,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: Your role may not use this route.

### GET `/temples/{templeId}/audit-logs`

Temple audit log (filters: actorId, entityType, action, from, to)

**Access:** Permission `audit.view` at the temple in the path.

**Query**

| Parameter | Type | Notes |
|---|---|---|
| `page` | number | default `1` |
| `pageSize` | number | default `25` |
| `from` | string | e.g. `2026-11-01` |
| `to` | string | e.g. `2026-11-30` |
| `actorId` | uuid |  |
| `entityType` | string | e.g. `Designation` |
| `action` | string | e.g. `designation.permissions_updated` |

**Example request:** `GET /temples/082c84f5…/audit-logs`

**Response 200**

```json
{
  "items": [
    {
      "id": "31d72b31-0c5e-4746-bcd9-b7f3ee8e2423",
      "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
      "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
      "actorId": "00929f36-57d9-4431-baba-b8aff51295dc",
      "action": "hall_booking.direct_created",
      "entityType": "HallBooking",
      "entityId": "ad198c33-a3de-4d1b-9219-1c26e485295f",
      "before": null,
      "after": {
        "id": "ad198c33-a3de-4d1b-9219-1c26e485295f",
        "hall": {
          "name": "Hall A"
        },
        "slot": {
          "name": "Morning"
        },
        "hallId": "0fbfc273-ebff-477f-8d26-c43896d398c0",
        "slotId": "51c38eeb-c087-4dff-aa20-ee51eee94a28",
        "status": "APPROVED",
        "purpose": null,
        "occasion": "OTHER",
        "templeId": "082c84f5-faca-4d78-b896-e9baffba02ce",
        "createdAt": "2026-11-10T05:36:44.629Z",
        "updatedAt": "2026-11-10T05:36:44.629Z",
        "guestCount": null,
        "reviewNote": null,
        "reviewedAt": null,
        "bookingDate": "2026-11-10",
        "contactName": "Walk In",
        "contactPhone": "+919812300000",
        "reviewedById": null,
        "requestedById": "00929f36-57d9-4431-baba-b8aff51295dc",
        "organizationId": "7a928aa9-22bc-4121-a69d-dbb1b442c45c",
        "autoRejectedIds": [],
        "linkedCampaignId": null,
        "offeredDonationAmount": null
      },
      "ip": "127.0.0.1",
      "createdAt": "2026-11-10T05:36:44.663Z",
      "actor": {
        "id": "00929f36-57d9-4431-baba-b8aff51295dc",
        "firstName": "Rep",
        "lastName": null,
        "role": "TEMPLE_ADMIN"
      },
      "temple": {
        "id": "082c84f5-faca-4d78-b896-e9baffba02ce",
        "name": "Report Mandir 003432"
      }
    }
  ],
  "total": 14,
  "page": 1,
  "pageSize": 25
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "Missing permission: audit.view"
- `404 NOT_FOUND`: Temple not in your organisation, or you have no access to it.

---

## Files

| Method | Path | Summary |
|---|---|---|
| POST | `/files` | Upload a file (max 5 MB; JPEG/PNG/WebP, PDF only for bills and ID proofs) |
| GET | `/files/{fileId}/download` | Download a private file (uploader, Super Admin, or the matching temple permission) |

### POST `/files`

Upload a file (max 5 MB; JPEG/PNG/WebP, PDF only for bills and ID proofs)

**Access:** Any logged-in user except `PLATFORM_OWNER`. A devotee may upload only `CAMPAIGN_IMAGE` and `AVATAR`.

**Body** (`multipart/form-data`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `file` | file | yes | JPEG, PNG, WebP or PDF, max 5 MB |
| `purpose` | enum [FilePurpose](#enum-reference) | yes | e.g. `CAMPAIGN_IMAGE` |
| `templeId` | uuid | no | Temple the file belongs to |

**Example request:** `POST /files` with a multipart form (`file`, `purpose`, `templeId?`)

**Response 201**

```json
{
  "id": "f2e2f092-744d-4ac0-8a20-60c0b624bf21",
  "purpose": "CAMPAIGN_IMAGE",
  "url": "/uploads/org/7a928aa9-22bc-4121-a69d-dbb1b442c45c/campaign_image/2026/11/f2e2f092-744d-4ac0-8a20-60c0b624bf21.png",
  "mimeType": "image/png",
  "sizeBytes": 70,
  "isPublic": true,
  "templeId": "962a972c-1fb1-40dc-892a-0a04b27ac76c",
  "createdAt": "2026-11-10T05:37:04.612Z"
}
```

**Errors**

- `400 VALIDATION_FAILED`: A field is missing, malformed or not allowed; `message` is an array.
- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: A devotee tried to upload a purpose other than `CAMPAIGN_IMAGE` or `AVATAR`.
- `413 FILE_TOO_LARGE`: Larger than 5 MB.
- `415 FILE_TYPE_NOT_ALLOWED`: Not JPEG, PNG or WebP (PDF only for bills and ID proofs).

### GET `/files/{fileId}/download`

Download a private file (uploader, Super Admin, or the matching temple permission)

**Access:** The uploader, a `SUPER_ADMIN`, or the temple permission for the purpose: `expense.view` (expense bills), `purchase.view` (purchase bills), `staff.manage` (ID proofs), `asset.view` (asset photos).

**Example request:** `GET /files/7aa48c39…/download`

**Response 200:** the file itself (local storage), or a `302` redirect to a 5-minute signed URL (S3 storage). A public file redirects to its URL.

**Errors**

- `401 UNAUTHORIZED`: No or invalid access token (`TOKEN_REVOKED` when the session was ended).
- `403 PERMISSION_DENIED`: e.g. "You may not download this file"
- `404 NOT_FOUND`: e.g. "File not found"

---

## Health

| Method | Path | Summary |
|---|---|---|
| GET | `/health` | Liveness + database check |

### GET `/health`

Liveness + database check.

**Access:** Public.

**Example request:** `GET /health`

**Response 200**

```json
{
  "ok": true
}
```

---

## Screen → endpoints

A map for the frontend teams. Every screen starts from `GET /auth/me`.

### Super Admin panel

| Screen | Endpoints |
|---|---|
| Login, session | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Organisation dashboard | `GET /org/dashboard` |
| Organisation profile | `GET /org`, `PATCH /org`, `POST /files` (logo) |
| Users | `GET /org/users`, `POST /org/super-admins`, `PATCH /org/users/:id/deactivate`, `PATCH /org/users/:id/reactivate`, `POST /org/users/:id/reset-password` |
| Designations and permissions | `GET /permissions`, `GET /designations`, `POST /designations`, `GET /designations/:id`, `PATCH /designations/:id`, `PUT /designations/:id/permissions`, `PATCH /designations/:id/deactivate`, `PATCH /designations/:id/reactivate` |
| Temples list, add temple | `GET /temples`, `POST /temples` |
| Temple setup | `GET /temples/:templeId`, `PATCH /temples/:templeId`, `PATCH …/publish`, `PATCH …/unpublish`, `PATCH …/deactivate`, `PATCH …/reactivate`, `GET/POST …/admins`, `DELETE …/admins/:userId`, `GET/PUT …/designations` |
| Donation categories (organisation) | `GET /org/donation-categories`, `POST /org/donation-categories`, `PATCH /org/donation-categories/:id` |
| Reports across temples | `GET /org/reports/:report` (`attendance`, `stock`, `stock-movements`, `expenses`, `campaigns`, `hall-bookings`) |
| Audit log | `GET /audit-logs` |
| Any temple screen below | A Super Admin holds every permission at every temple |

### Temple Admin panel

| Screen | Endpoints |
|---|---|
| Temple dashboard | `GET /temples/:templeId/dashboard` |
| Temple profile and gallery | `GET /temples/:templeId`, `PATCH /temples/:templeId`, `POST /files`, `POST …/images`, `DELETE …/images/:imageId`, `PATCH …/publish`, `PATCH …/unpublish` |
| Staff | `GET …/staff`, `POST …/staff`, `GET …/staff/:memberId`, `PATCH …/staff/:memberId`, `PATCH …/staff/:memberId/deactivate`, `PATCH …/staff/:memberId/reactivate`, `GET …/designations` |
| Shifts | `GET …/shifts`, `POST …/shifts`, `PATCH …/shifts/:shiftId` |
| Attendance settings and QR poster | `GET …/attendance/settings`, `PATCH …/attendance/settings`, `GET …/attendance/qr` (`?format=png`), `POST …/attendance/qr/rotate` |
| Attendance register | `GET …/attendance`, `POST …/attendance/manual`, `GET …/attendance/monthly-sheet` (`?format=xlsx`) |
| Leave approvals | `GET …/leaves`, `PATCH …/leaves/:leaveId/approve`, `PATCH …/leaves/:leaveId/reject` |
| Inventory | `GET/POST …/inventory/categories`, `PATCH …/inventory/categories/:id`, `GET/POST …/inventory/items`, `PATCH …/inventory/items/:itemId`, `GET …/inventory/items/:itemId/movements`, `GET/POST …/inventory/movements` |
| Vendors and purchases | `GET/POST …/vendors`, `GET/PATCH …/vendors/:vendorId`, `GET/POST …/purchases`, `GET …/purchases/:purchaseId` |
| Asset register | `GET/POST …/assets`, `GET/PATCH …/assets/:assetId`, `POST …/assets/:assetId/photos`, `DELETE …/assets/:assetId/photos/:photoId`, `GET/POST …/assets/:assetId/verifications` |
| Expenses | `GET/POST …/expense-categories`, `PATCH …/expense-categories/:id`, `GET/POST …/expenses`, `GET/PATCH/DELETE …/expenses/:expenseId`, `PATCH …/expenses/:expenseId/approve`, `PATCH …/expenses/:expenseId/reject` |
| Events | `GET/POST …/events`, `GET/PATCH …/events/:eventId`, `PATCH …/events/:eventId/publish`, `PATCH …/events/:eventId/unpublish`, `GET …/events/:eventId/registrations`, `PATCH …/events/:eventId/registrations/:regId` |
| Campaigns | `GET …/donation-categories`, `POST …/donation-categories`, `PATCH …/donation-categories/:id`, `GET/POST …/campaigns`, `GET/PATCH …/campaigns/:campaignId`, `PATCH …/campaigns/:campaignId/status`, `POST …/campaigns/:campaignId/images`, `DELETE …/campaigns/:campaignId/images/:imageId` |
| Campaign requests from devotees | `GET …/campaign-requests`, `GET …/campaigns/:campaignId`, `PATCH …/campaigns/:campaignId`, `POST …/campaigns/:campaignId/approve`, `POST …/campaigns/:campaignId/reject` |
| Pledges | `GET …/campaigns/:campaignId/pledges`, `PATCH …/pledges/:pledgeId` |
| Halls and slots | `GET/POST …/halls`, `GET/PATCH …/halls/:hallId`, `GET/POST …/halls/:hallId/slots`, `PATCH …/halls/:hallId/slots/:slotId` |
| Hall bookings | `GET …/hall-bookings`, `GET …/halls/:hallId/availability`, `POST …/hall-bookings` (walk-in), `PATCH …/hall-bookings/:bookingId/approve`, `PATCH …/hall-bookings/:bookingId/reject`, `PATCH …/hall-bookings/:bookingId/cancel` |
| Volunteers | `GET/POST …/volunteers`, `PATCH …/volunteers/:id`, `GET …/campaigns/:campaignId/volunteers`, `PATCH …/campaigns/:campaignId/volunteers/:applicationId` |
| Devotees (followers) | `GET …/devotees` |
| Reports | `GET …/reports/attendance`, `…/reports/stock`, `…/reports/stock-movements`, `…/reports/expenses`, `…/reports/campaigns`, `…/reports/hall-bookings` (each with `?format=xlsx`) |
| Audit log | `GET …/audit-logs` |

(`…` stands for `/temples/:templeId`.)

### Staff app

Staff see only the screens their designation's permissions allow (`memberships[].permissions`).

| Screen | Needs | Endpoints |
|---|---|---|
| Login | — | `POST /auth/login`, or `POST /auth/otp/request` + `POST /auth/otp/verify` |
| Home | — | `GET /auth/me`, `GET /temples`, `GET …/dashboard` (`temple.view`) |
| Scan QR to check in / out | `attendance.mark_own` | `POST /attendance/check-in`, `POST /attendance/check-out` |
| My attendance | — | `GET /attendance/me?month=YYYY-MM` |
| My leave | `leave.request` | `POST …/leaves`, `GET …/leaves`, `PATCH …/leaves/:leaveId/cancel` |
| Use stock (pooja, bhojanshala) | `inventory.view`, `stock.out` | `GET …/inventory/items`, `POST …/inventory/movements` |
| Stock adjustments | `stock.adjust` | `POST …/inventory/movements` (`IN_ADJUSTMENT`, `OUT_ADJUSTMENT`) |
| Record a purchase | `purchase.create` | `GET …/vendors`, `GET …/inventory/items`, `POST /files` (bill), `POST …/purchases` |
| Submit an expense | `expense.create` | `GET …/expense-categories`, `POST /files` (bill), `POST …/expenses`, `GET …/expenses`, `PATCH/DELETE …/expenses/:expenseId` |
| Approve expenses | `expense.approve` | `GET …/expenses?status=PENDING`, `PATCH …/expenses/:expenseId/approve`, `PATCH …/expenses/:expenseId/reject` |
| Verify assets | `asset.view`, `asset.verify` | `GET …/assets`, `POST …/assets/:assetId/verifications` |
| Follow up pledges | `pledge.view`, `pledge.manage` | `GET …/campaigns`, `GET …/campaigns/:campaignId/pledges`, `PATCH …/pledges/:pledgeId` |
| Event desk | `event.registrations.manage` | `GET …/events/:eventId/registrations`, `PATCH …/events/:eventId/registrations/:regId` |
| Notifications | — | `GET /me/notifications`, `PATCH /me/notifications/:id/read`, `PATCH /me/notifications/read-all` |

### Devotee pages (logged in)

| Screen | Endpoints |
|---|---|
| Sign up / log in with phone | `POST /auth/otp/request`, `POST /auth/otp/verify` (new numbers send `firstName` and `acceptTerms: true`) |
| My profile | `GET /me/profile`, `PATCH /me/profile`, `POST /files` (avatar) |
| My Temples | `GET /me/temples`, `POST /me/temples/:templeId/follow`, `DELETE /me/temples/:templeId/follow` |
| Start a personal campaign | `POST /files` (images), `POST /me/campaigns` |
| My campaigns | `GET /me/campaigns`, `GET /me/campaigns/:id`, `PATCH /me/campaigns/:id`, `POST /me/campaigns/:id/cancel` |
| My pledges | `GET /me/pledges`, `POST /me/pledges/:id/cancel` |
| Book a hall | public halls and availability (below), `POST /me/hall-bookings`, `GET /me/hall-bookings`, `POST /me/hall-bookings/:id/cancel` |
| Volunteer | `GET /me/volunteer`, `PUT /me/volunteer`, `POST /me/volunteer/temples/:templeId`, `POST /me/volunteer/campaigns/:campaignId`, `POST /me/volunteer/campaigns/:campaignId/withdraw` |
| My event registrations | `GET /me/event-registrations` |
| Notifications | `GET /me/notifications`, `PATCH /me/notifications/:id/read`, `PATCH /me/notifications/read-all` |

### Public website (no login)

| Page | Endpoints |
|---|---|
| Home, temple directory | `GET /public/:orgSlug`, `GET /public/:orgSlug/temples` |
| Temple page | `GET /public/:orgSlug/temples/:templeSlug` |
| Campaign list and campaign page | `GET …/campaigns`, `GET …/campaigns/:campaignSlug` |
| Pledge support | `POST …/campaigns/:campaignSlug/pledges` (send the token too when the visitor is logged in) |
| Events and registration | `GET …/events`, `GET …/events/:eventSlug`, `POST …/events/:eventSlug/registrations` |
| Halls and availability calendar | `GET …/halls`, `GET …/halls/:hallId/availability?month=YYYY-MM` |

(`…` stands for `/public/:orgSlug/temples/:templeSlug`.)
