import { INestApplication } from '@nestjs/common';
import { AttendanceJobsService } from '../../src/modules/attendance/services/attendance-jobs.service';
import { AuthCleanupJob } from '../../src/modules/auth/services/auth-cleanup.job';
import { CampaignJobsService } from '../../src/modules/campaigns/services/campaign-jobs.service';
import { HallJobsService } from '../../src/modules/halls/services/hall-jobs.service';
import { LowStockJob } from '../../src/modules/inventory/services/low-stock.job';
import { NotificationWorkerService } from '../../src/modules/notifications/services/notification-worker.service';
import { ApiClient, istDate, ORG, startApp } from './helpers';

/** The §14 e2e scenarios, run against the §13 seed. */
describe('Phase 1 e2e scenarios (§14)', () => {
  let app: INestApplication;
  let c: ApiClient;
  let sa: string;
  let ta: string;
  let T1: string;
  let T2: string;
  const story = 'For my birthday this year I want to feed birds and animals at the panjrapole. Please join me.';

  beforeAll(async () => {
    ({ app, client: c } = await startApp());
    sa = await c.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
    ta = await c.login('admin.parshwanath@demojaintrust.org', 'TempleAdmin@123');
    const temples = (await c.api('GET', '/temples?pageSize=100', { token: sa })).body.items;
    T1 = temples.find((t: any) => t.slug === 'shri-parshwanath-jain-mandir').id;
    T2 = temples.find((t: any) => t.slug === 'shri-adinath-digambar-jain-mandir').id;
  });

  afterAll(async () => {
    c.saveCapture();
    await app.close();
  });

  it('1. password login and OTP signup; /auth/me returns memberships and permissions', async () => {
    const login = await c.api('POST', '/auth/login', {
      body: { email: 'munim@demojaintrust.org', password: 'Staff@1234' },
    });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('STAFF');
    const me = await c.api('GET', '/auth/me', { token: login.body.accessToken });
    expect(me.status).toBe(200);
    expect(me.body.organization.slug).toBe(ORG);
    expect(me.body.memberships).toHaveLength(1);
    expect(me.body.memberships[0]).toMatchObject({
      templeId: T1,
      memberType: 'STAFF',
      designation: { name: 'Munim Saab' },
    });
    expect(me.body.memberships[0].permissions).toEqual(expect.arrayContaining(['expense.create', 'purchase.create']));
    expect(me.body.memberships[0].permissions).not.toContain('expense.approve');

    const refreshed = await c.api('POST', '/auth/refresh', { body: { refreshToken: login.body.refreshToken } });
    expect(refreshed.status).toBe(200);
    const reused = await c.api('POST', '/auth/refresh', { body: { refreshToken: login.body.refreshToken } });
    expect(reused.status).toBe(401);

    const otp = await c.api('POST', '/auth/otp/request', { body: { orgSlug: ORG, phone: '9811100001' } });
    expect(otp.status).toBe(200);
    const verify = await c.api('POST', '/auth/otp/verify', {
      body: {
        orgSlug: ORG,
        phone: '9811100001',
        code: otp.body.devCode,
        firstName: 'Kavita',
        lastName: 'Shah',
        acceptTerms: true,
      },
    });
    expect(verify.status).toBe(200);
    expect(verify.body.user).toMatchObject({ role: 'DEVOTEE', phone: '+919811100001', phoneVerified: true });
    const devoteeMe = await c.api('GET', '/auth/me', { token: verify.body.accessToken });
    expect(devoteeMe.body).toMatchObject({ memberships: [], isVolunteer: false, organization: { slug: ORG } });
  });

  it('2. removing stock.out from Pujari applies without logging in again; re-adding restores it', async () => {
    const pujari = await c.otpLogin('+919900000002');
    const designation = (await c.api('GET', '/designations?q=pujari', { token: sa })).body.items.find(
      (d: any) => d.name === 'Pujari',
    );
    const original: string[] = designation.permissionKeys;
    const kesar = (await c.api('GET', `/temples/${T1}/inventory/items?q=Kesar`, { token: pujari })).body.items[0];
    const out = { itemId: kesar.id, type: 'OUT_USAGE', quantity: 1, note: 'Daily pooja' };

    expect((await c.api('POST', `/temples/${T1}/inventory/movements`, { token: pujari, body: out })).status).toBe(201);
    const removed = await c.api('PUT', `/designations/${designation.id}/permissions`, {
      token: sa,
      body: { permissionKeys: original.filter((k) => k !== 'stock.out') },
    });
    expect(removed.status).toBe(200);
    const denied = await c.api('POST', `/temples/${T1}/inventory/movements`, { token: pujari, body: out });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('PERMISSION_DENIED');

    await c.api('PUT', `/designations/${designation.id}/permissions`, {
      token: sa,
      body: { permissionKeys: original },
    });
    expect((await c.api('POST', `/temples/${T1}/inventory/movements`, { token: pujari, body: out })).status).toBe(201);
  });

  it('3. a designation not enabled for the temple cannot be assigned; deactivating one in use is 409', async () => {
    const sevak = await c.api('POST', '/designations', {
      token: sa,
      body: { name: 'Sevak', permissionKeys: ['leave.request'] },
    });
    expect(sevak.status).toBe(201);
    const staff = await c.api('POST', `/temples/${T1}/staff`, {
      token: ta,
      body: { firstName: 'Naresh', phone: '+919811100002', designationId: sevak.body.id },
    });
    expect(staff.status).toBe(400);
    expect(staff.body.code).toBe('DESIGNATION_NOT_ENABLED');

    const munim = (await c.api('GET', '/designations?q=munim', { token: sa })).body.items[0];
    const deactivate = await c.api('PATCH', `/designations/${munim.id}/deactivate`, { token: sa });
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.code).toBe('DESIGNATION_IN_USE');
  });

  it('4. staff of Temple 1 calling Temple 2 routes get 404', async () => {
    const munim = await c.login('munim@demojaintrust.org', 'Staff@1234');
    for (const path of [`/temples/${T2}`, `/temples/${T2}/expenses`, `/temples/${T2}/inventory/items`]) {
      const r = await c.api('GET', path, { token: munim });
      expect(r.status).toBe(404);
      expect(r.body.code).toBe('NOT_FOUND');
    }
  });

  it('5. expenses: nobody approves their own; Koshadhyaksh approves (200)', async () => {
    const munim = await c.login('munim@demojaintrust.org', 'Staff@1234');
    const kosh = await c.login('kosh@demojaintrust.org', 'Staff@1234');
    const category = (await c.api('GET', `/temples/${T1}/expense-categories`, { token: munim })).body.items[0];
    const body = { categoryId: category.id, amount: 1500, expenseDate: istDate(), paymentMode: 'CASH' };
    const expense = await c.api('POST', `/temples/${T1}/expenses`, { token: munim, body });
    expect(expense.status).toBe(201);
    expect(expense.body.amount).toBe('1500.00');
    expect(
      (await c.api('PATCH', `/temples/${T1}/expenses/${expense.body.id}/approve`, { token: munim, body: {} })).status,
    ).toBe(403);

    const own = await c.api('POST', `/temples/${T1}/expenses`, { token: ta, body });
    const self = await c.api('PATCH', `/temples/${T1}/expenses/${own.body.id}/approve`, { token: ta, body: {} });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');

    const approved = await c.api('PATCH', `/temples/${T1}/expenses/${expense.body.id}/approve`, {
      token: kosh,
      body: {},
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('APPROVED');
  });

  it('6. personal campaign: request → approve → public page → pledge totals → creator sees pledges without phone', async () => {
    const devotee = await c.otpLogin('+919811100003', { firstName: 'Ankit', lastName: 'Mehta', acceptTerms: true });
    const created = await c.api('POST', '/me/campaigns', {
      token: devotee,
      body: {
        templeId: T1,
        title: "Ankit's birthday seva",
        story,
        occasion: 'BIRTHDAY',
        goalAmount: 21000,
        startDate: istDate(),
        acceptTerms: true,
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('PENDING_APPROVAL');

    const approved = await c.api('POST', `/temples/${T1}/campaigns/${created.body.id}/approve`, {
      token: ta,
      body: {},
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('LIVE');

    const page = `/public/${ORG}/temples/shri-parshwanath-jain-mandir/campaigns/${created.body.slug}`;
    const before = await c.api('GET', page);
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ startedBy: 'Started by Ankit M.', pledgedAmount: '0.00', pledgeCount: 0 });

    const pledge = await c.api('POST', `${page}/pledges`, {
      body: { name: 'Sunita Shah', phone: '9812300001', amount: 2100 },
    });
    expect(pledge.status).toBe(201);
    const after = await c.api('GET', page);
    expect(after.body).toMatchObject({ pledgedAmount: '2100.00', pledgeCount: 1, progressPercent: 10 });

    const mine = await c.api('GET', `/me/campaigns/${created.body.id}`, { token: devotee });
    expect(mine.body.pledges).toHaveLength(1);
    expect(mine.body.pledges[0]).toMatchObject({ name: 'Sunita Shah', amount: '2100.00' });
    expect(mine.body.pledges[0].phone).toBeUndefined();
    expect(mine.body.pledges[0].email).toBeUndefined();
  });

  it('7. hall booking: one approved, the competing request auto-rejected, a third gets 409 HALL_SLOT_TAKEN', async () => {
    const hall = (await c.api('GET', `/temples/${T1}/halls`, { token: ta })).body.items.find(
      (h: any) => h.name === 'Community Hall',
    );
    const slot = hall.slots.find((s: any) => s.name === 'Morning');
    const body = { hallId: hall.id, slotId: slot.id, bookingDate: istDate(40), occasion: 'BIRTHDAY', guestCount: 100 };
    const a = await c.otpLogin('+919811100004', { firstName: 'Asha', acceptTerms: true });
    const b = await c.otpLogin('+919811100005', { firstName: 'Bina', acceptTerms: true });
    const d = await c.otpLogin('+919811100006', { firstName: 'Deepa', acceptTerms: true });

    const first = await c.api('POST', '/me/hall-bookings', { token: a, body });
    const second = await c.api('POST', '/me/hall-bookings', { token: b, body });
    expect([first.status, second.status]).toEqual([201, 201]);

    const approve = await c.api('PATCH', `/temples/${T1}/hall-bookings/${first.body.id}/approve`, {
      token: ta,
      body: {},
    });
    expect(approve.status).toBe(200);
    expect(approve.body.status).toBe('APPROVED');
    const loser = (await c.api('GET', '/me/hall-bookings', { token: b })).body.items[0];
    expect(loser).toMatchObject({ id: second.body.id, status: 'REJECTED', reviewNote: 'Slot already booked' });

    const third = await c.api('POST', '/me/hall-bookings', { token: d, body });
    expect(third.status).toBe(409);
    expect(third.body.code).toBe('HALL_SLOT_TAKEN');
  });

  it('8. a purchase creates stock movements and updates quantities; out beyond stock is 409', async () => {
    const bhandari = await c.login('bhandari@demojaintrust.org', 'Staff@1234');
    const chawal = (await c.api('GET', `/temples/${T1}/inventory/items?q=Chawal`, { token: bhandari })).body.items[0];
    const purchase = await c.api('POST', `/temples/${T1}/purchases`, {
      token: bhandari,
      body: {
        purchaseDate: istDate(),
        paymentMode: 'CASH',
        billNumber: 'E2E-1',
        items: [{ itemId: chawal.id, quantity: 10.5, unitPrice: 52 }],
      },
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.totalAmount).toBe('546.00');
    const ledger = (await c.api('GET', `/temples/${T1}/inventory/items/${chawal.id}/movements`, { token: bhandari }))
      .body.items;
    expect(ledger[0]).toMatchObject({ type: 'IN_PURCHASE', quantity: '10.5', purchaseId: purchase.body.id });
    const updated = (await c.api('GET', `/temples/${T1}/inventory/items?q=Chawal`, { token: bhandari })).body.items[0];
    expect(Number(updated.currentQuantity)).toBeCloseTo(Number(chawal.currentQuantity) + 10.5, 3);

    const tooMuch = await c.api('POST', `/temples/${T1}/inventory/movements`, {
      token: bhandari,
      body: { itemId: chawal.id, type: 'OUT_BHOJANSHALA', quantity: 100000 },
    });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.code).toBe('INSUFFICIENT_STOCK');
  });

  it('9. attendance: QR check-in, second check-in 409, out of the geo-fence 403', async () => {
    const settings = await c.api('PATCH', `/temples/${T1}/attendance/settings`, {
      token: ta,
      body: { geoFenceEnabled: true, geoFenceRadiusM: 200 },
    });
    expect(settings.status).toBe(200);
    const { payload } = (await c.api('GET', `/temples/${T1}/attendance/qr`, { token: ta })).body;
    const mukhya = await c.otpLogin('+919900000001');
    const near = { qrPayload: payload, latitude: 22.7197, longitude: 75.8578 };

    const first = await c.api('POST', '/attendance/check-in', { token: mukhya, body: near });
    expect(first.status).toBe(201);
    expect(['PRESENT', 'LATE']).toContain(first.body.status);
    const second = await c.api('POST', '/attendance/check-in', { token: mukhya, body: near });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ALREADY_CHECKED_IN');

    const pujari = await c.otpLogin('+919900000002');
    const far = await c.api('POST', '/attendance/check-in', { token: pujari, body: { ...near, latitude: 22.8 } });
    expect(far.status).toBe(403);
    expect(far.body.code).toBe('OUT_OF_RANGE');
    await c.api('PATCH', `/temples/${T1}/attendance/settings`, { token: ta, body: { geoFenceEnabled: false } });
  });

  it('10. suspending an organisation or deactivating a user kills existing access tokens', async () => {
    const owner = await c.login('owner@platform.local', 'Owner@12345');
    const org = await c.api('POST', '/platform/organizations', {
      token: owner,
      body: {
        name: 'E2E Suspension Trust',
        contactEmail: 'office@e2etrust.org',
        superAdmin: { email: 'sa@e2etrust.org', password: 'SuperAdmin@123', firstName: 'E2E' },
      },
    });
    expect(org.status).toBe(201);
    const token = await c.login('sa@e2etrust.org', 'SuperAdmin@123');
    expect((await c.api('GET', '/auth/me', { token })).status).toBe(200);
    // A new organisation starts with the 8 starter designations (§6.5).
    const presets = await c.api('GET', '/designations?pageSize=100', { token });
    expect(presets.body.total).toBe(8);
    expect(presets.body.items.every((d: any) => d.isSystem)).toBe(true);

    const suspended = await c.api('PATCH', `/platform/organizations/${org.body.id}/suspend`, {
      token: owner,
      body: { reason: 'e2e' },
    });
    expect(suspended.body.status).toBe('SUSPENDED');
    const revoked = await c.api('GET', '/auth/me', { token });
    expect(revoked.status).toBe(401);
    expect(revoked.body.code).toBe('TOKEN_REVOKED');
    const relogin = await c.api('POST', '/auth/login', {
      body: { email: 'sa@e2etrust.org', password: 'SuperAdmin@123' },
    });
    expect(relogin.status).toBe(403);
    expect(relogin.body.code).toBe('ORG_SUSPENDED');

    const mukhya = await c.otpLogin('+919900000001');
    const me = (await c.api('GET', '/auth/me', { token: mukhya })).body.user;
    expect((await c.api('PATCH', `/org/users/${me.id}/deactivate`, { token: sa })).status).toBe(200);
    const dead = await c.api('GET', '/auth/me', { token: mukhya });
    expect(dead.status).toBe(401);
    expect(dead.body.code).toBe('TOKEN_REVOKED');
    await c.api('PATCH', `/org/users/${me.id}/reactivate`, { token: sa });
  });

  it('11. an unknown field in any body is 400 VALIDATION_FAILED', async () => {
    const munim = await c.login('munim@demojaintrust.org', 'Staff@1234');
    const category = (await c.api('GET', `/temples/${T1}/expense-categories`, { token: munim })).body.items[0];
    const cases = [
      c.api('POST', '/auth/login', {
        body: { email: 'munim@demojaintrust.org', password: 'Staff@1234', role: 'SUPER_ADMIN' },
      }),
      c.api('POST', `/temples/${T1}/expenses`, {
        token: munim,
        body: { categoryId: category.id, amount: 10, expenseDate: istDate(), status: 'APPROVED' },
      }),
      c.api('PATCH', '/me/profile', { token: munim, body: { city: 'Indore', role: 'SUPER_ADMIN' } }),
      c.api(
        'PATCH',
        `/temples/${T1}/inventory/items/${(await c.api('GET', `/temples/${T1}/inventory/items`, { token: munim })).body.items[0].id}`,
        {
          token: ta,
          body: { currentQuantity: 9999 },
        },
      ),
    ];
    for (const r of await Promise.all(cases)) {
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('VALIDATION_FAILED');
      expect(Array.isArray(r.body.message)).toBe(true);
    }
  });

  it('scheduled jobs are idempotent (§12.4)', async () => {
    // Absent marking for a past date: the second run finds nothing left to mark.
    const attendance = app.get(AttendanceJobsService);
    expect(await attendance.markAbsent(istDate(-3))).toBeGreaterThan(0);
    expect(await attendance.markAbsent(istDate(-3))).toBe(0);

    // Low-stock digest: one per temple per day.
    const bhandari = await c.login('bhandari@demojaintrust.org', 'Staff@1234');
    const ghee = (await c.api('GET', `/temples/${T1}/inventory/items?q=Ghee`, { token: bhandari })).body.items[0];
    const take = Number(ghee.currentQuantity) - 5;
    await c.api('POST', `/temples/${T1}/inventory/movements`, {
      token: bhandari,
      body: { itemId: ghee.id, type: 'OUT_BHOJANSHALA', quantity: take },
    });
    const lowStock = app.get(LowStockJob);
    expect(await lowStock.sendDigests()).toBeGreaterThan(0);
    expect(await lowStock.sendDigests()).toBe(0);

    // Campaign status: SCHEDULED → LIVE once its start date arrives, LIVE → CLOSED after its end date.
    const base = { story, occasion: 'GENERAL' };
    const scheduled = (
      await c.api('POST', `/temples/${T1}/campaigns`, {
        token: ta,
        body: { ...base, title: 'Starts tomorrow', startDate: istDate(1) },
      })
    ).body;
    await c.api('PATCH', `/temples/${T1}/campaigns/${scheduled.id}/status`, { token: ta, body: { action: 'PUBLISH' } });
    const ending = (
      await c.api('POST', `/temples/${T1}/campaigns`, {
        token: ta,
        body: { ...base, title: 'Ends tomorrow', startDate: istDate(), endDate: istDate(1) },
      })
    ).body;
    await c.api('PATCH', `/temples/${T1}/campaigns/${ending.id}/status`, { token: ta, body: { action: 'PUBLISH' } });
    const campaigns = app.get(CampaignJobsService);
    const firstRun = await campaigns.updateStatuses(istDate(2));
    expect(firstRun.started).toBeGreaterThan(0);
    expect(firstRun.closed).toBeGreaterThan(0);
    expect(await campaigns.updateStatuses(istDate(2))).toEqual({ started: 0, closed: 0 });
    const statuses = await Promise.all(
      [scheduled.id, ending.id].map(
        async (id) => (await c.api('GET', `/temples/${T1}/campaigns/${id}`, { token: ta })).body.status,
      ),
    );
    expect(statuses).toEqual(['LIVE', 'CLOSED']);

    // Hall bookings: past APPROVED → COMPLETED once.
    const hall = (await c.api('GET', `/temples/${T1}/halls`, { token: ta })).body.items.find(
      (h: any) => h.name === 'Bhojanshala Dining Hall',
    );
    await c.api('POST', `/temples/${T1}/hall-bookings`, {
      token: ta,
      body: {
        hallId: hall.id,
        slotId: hall.slots[0].id,
        bookingDate: istDate(),
        occasion: 'OTHER',
        contactName: 'Walk In',
        contactPhone: '9812300009',
      },
    });
    const halls = app.get(HallJobsService);
    expect(await halls.completePast(istDate(1))).toBeGreaterThan(0);
    expect(await halls.completePast(istDate(1))).toBe(0);

    // Cleanup and the notification worker can run again without effect.
    const cleanup = app.get(AuthCleanupJob);
    await cleanup.cleanup();
    expect(await cleanup.cleanup()).toEqual({ otpCodes: 0, refreshTokens: 0 });
    const worker = app.get(NotificationWorkerService);
    for (let i = 0; i < 20 && (await worker.processPending()).sent > 0; i++);
    expect(await worker.processPending()).toEqual({ sent: 0, failed: 0 });
  });

  it('no response contains passwordHash, tokenVersion, OTP hashes or refresh token hashes (§17)', () => {
    expect(c.exchanges.length).toBeGreaterThan(50);
    expect(c.leaks()).toEqual([]);
  });
});
