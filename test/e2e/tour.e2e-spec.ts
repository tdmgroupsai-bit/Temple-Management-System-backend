/* eslint-disable @typescript-eslint/no-unused-vars */
import { INestApplication } from '@nestjs/common';
import { ApiClient, findSecretKeys, startApp } from './helpers';

/**
 * Broad end-to-end tour of every module (one flow per build stage). Each flow uses soft checks and
 * reports all failed checks at the end. Flows create their own temples and users, so they do not
 * depend on each other or on the §14 scenarios.
 */
describe('module tour', () => {
  let app: INestApplication;
  let http: ApiClient;

  beforeAll(async () => {
    ({ app, client: http } = await startApp());
  });

  afterAll(async () => {
    http.saveCapture();
    await app.close();
  });

  async function flow(run: () => Promise<void>) {
    const start = http.failures.length;
    await run();
    expect(http.failures.slice(start)).toEqual([]);
  }

  it('auth, OTP, files, notifications, sessions, platform organisations', () =>
    flow(async () => {
      const owner = await http.login('owner@platform.local', 'Owner@12345');
      let sa = await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123');

      let r = await http.api('GET', '/auth/me', { token: sa });
      http.check(
        'me (super admin)',
        r.status === 200 && r.body.organization?.slug === 'demo-jain-trust' && Array.isArray(r.body.memberships),
        r.body,
      );
      http.check('me has no secrets', findSecretKeys(r.body).size === 0, [...findSecretKeys(r.body)]);

      r = await http.api('POST', '/auth/login', { body: { email: 'superadmin@demojaintrust.org', password: 'wrong' } });
      http.check(
        'wrong password 401 INVALID_CREDENTIALS',
        r.status === 401 && r.body.code === 'INVALID_CREDENTIALS',
        r.body,
      );

      r = await http.api('POST', '/auth/login', { body: { email: 'x@y.z', password: 'a', extra: 1 } });
      http.check(
        'unknown field 400 VALIDATION_FAILED',
        r.status === 400 && r.body.code === 'VALIDATION_FAILED' && Array.isArray(r.body.message),
        r.body,
      );

      // OTP signup
      const phone = '98' + String(Date.now()).slice(-8);
      r = await http.api('POST', '/auth/otp/request', { body: { orgSlug: 'demo-jain-trust', phone } });
      http.check('otp request returns devCode', r.status === 200 && /^\d{6}$/.test(r.body.devCode), r.body);
      const code = r.body.devCode;
      r = await http.api('POST', '/auth/otp/verify', {
        body: { orgSlug: 'demo-jain-trust', phone, code: code === '000000' ? '111111' : '000000' },
      });
      http.check('wrong otp 400 OTP_INVALID', r.status === 400 && r.body.code === 'OTP_INVALID', r.body);
      r = await http.api('POST', '/auth/otp/verify', { body: { orgSlug: 'demo-jain-trust', phone, code } });
      http.check('signup without names 400', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);
      r = await http.api('POST', '/auth/otp/verify', {
        body: { orgSlug: 'demo-jain-trust', phone, code, firstName: 'Smoke', acceptTerms: true },
      });
      http.check(
        'otp signup creates DEVOTEE',
        r.status === 200 && r.body.user.role === 'DEVOTEE' && r.body.user.phone === `+91${phone}`,
        r.body,
      );
      const devotee = r.body.accessToken;
      r = await http.api('POST', '/auth/otp/verify', {
        body: { orgSlug: 'demo-jain-trust', phone, code, firstName: 'Smoke', acceptTerms: true },
      });
      http.check('used otp rejected', r.status === 400, r.body);

      // Files
      const png = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201ba6e9a7b0000000049454e44ae426082',
        'hex',
      );
      r = await http.api('POST', '/files', {
        token: devotee,
        upload: { purpose: 'CAMPAIGN_IMAGE', content: png, filename: 'x.png', contentType: 'image/png' },
      });
      http.check(
        'devotee uploads campaign image',
        r.status === 201 && r.body.isPublic === true && r.body.url.startsWith('/uploads/'),
        r.body,
      );
      http.check('file response hides storageKey', r.body.storageKey === undefined, r.body);
      const publicUrl = r.body.url;
      r = await http.api('GET', publicUrl);
      http.check('public file served at /uploads', r.status === 200, r.status);
      r = await http.api('POST', '/files', {
        token: devotee,
        upload: { purpose: 'EXPENSE_BILL', content: png, filename: 'x.png', contentType: 'image/png' },
      });
      http.check('devotee cannot upload expense bill', r.status === 403 && r.body.code === 'PERMISSION_DENIED', r.body);
      r = await http.api('POST', '/files', {
        token: devotee,
        upload: {
          purpose: 'CAMPAIGN_IMAGE',
          content: Buffer.from('hello world'),
          filename: 'x.png',
          contentType: 'image/png',
        },
      });
      http.check('fake png rejected 415', r.status === 415 && r.body.code === 'FILE_TYPE_NOT_ALLOWED', r.body);
      r = await http.api('POST', '/files', {
        token: sa,
        upload: {
          purpose: 'EXPENSE_BILL',
          content: Buffer.from('%PDF-1.4 test'),
          filename: 'bill.pdf',
          contentType: 'application/pdf',
        },
      });
      http.check('super admin uploads private pdf bill', r.status === 201 && r.body.isPublic === false, r.body);
      const privateId = r.body.id;
      r = await http.api('GET', `/files/${privateId}/download`, { token: devotee });
      http.check('devotee cannot download private bill', r.status === 403, r.body);
      r = await http.api('GET', `/files/${privateId}/download`, { token: sa });
      http.check('super admin downloads private bill', r.status === 200 && r.body === '<application/pdf>', r.status);
      r = await http.api('GET', '/files/00000000-0000-0000-0000-000000000000/download', { token: sa });
      http.check('unknown file 404 NOT_FOUND', r.status === 404 && r.body.code === 'NOT_FOUND', r.body);

      // Notifications inbox
      r = await http.api('GET', '/me/notifications?unread=true', { token: devotee });
      http.check('inbox paginated', r.status === 200 && Array.isArray(r.body.items) && r.body.pageSize === 25, r.body);
      r = await http.api('GET', '/me/notifications', { token: owner });
      http.check('platform owner has no /me', r.status === 403, r.body);

      // change-password ends other sessions
      r = await http.api('POST', '/auth/change-password', {
        token: sa,
        body: { currentPassword: 'SuperAdmin@123', newPassword: 'SuperAdmin@123' },
      });
      http.check('change-password returns tokens', r.status === 200 && r.body.accessToken, r.body);
      const newSa = r.body.accessToken;
      r = await http.api('GET', '/auth/me', { token: sa });
      http.check(
        'old token after password change 401 TOKEN_REVOKED',
        r.status === 401 && r.body.code === 'TOKEN_REVOKED',
        r.body,
      );
      sa = newSa;

      // Suspend kills tokens
      const orgs = await http.api('GET', '/platform/organizations?search=demo', { token: owner });
      http.check('platform org list paginated', orgs.status === 200 && orgs.body.total >= 1, orgs.body);
      const orgId = orgs.body.items[0].id;
      r = await http.api('PATCH', `/platform/organizations/${orgId}/suspend`, {
        token: owner,
        body: { reason: 'smoke test' },
      });
      http.check('suspend org', r.status === 200 && r.body.status === 'SUSPENDED', r.body);
      r = await http.api('GET', '/auth/me', { token: sa });
      http.check('token after suspend 401 TOKEN_REVOKED', r.status === 401 && r.body.code === 'TOKEN_REVOKED', r.body);
      r = await http.api('POST', '/auth/login', {
        body: { email: 'superadmin@demojaintrust.org', password: 'SuperAdmin@123' },
      });
      http.check(
        'login while suspended 403 ORG_SUSPENDED',
        r.status === 403 && r.body.code === 'ORG_SUSPENDED',
        r.body,
      );
      r = await http.api('PATCH', `/platform/organizations/${orgId}/reactivate`, { token: owner, body: {} });
      http.check('reactivate org', r.status === 200 && r.body.status === 'ACTIVE', r.body);
      r = await http.api('DELETE', `/platform/organizations/${orgId}`, { token: owner });
      http.check('demo org cannot be archived', r.status === 403, r.body);
      r = await http.api('GET', '/platform/organizations', {
        token: await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123'),
      });
      http.check('super admin cannot use /platform', r.status === 403, r.body);
    }));

  it('designations, temples, admins, staff, shifts, org users, plan limits', () =>
    flow(async () => {
      const owner = await http.login('owner@platform.local', 'Owner@12345');
      const sa = await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
      const stamp = String(Date.now()).slice(-6);

      let r = await http.api('GET', '/permissions', { token: sa });
      http.check(
        'permissions grouped',
        r.status === 200 && r.body.items.length === 12 && r.body.items.some((g: any) => g.group === 'Inventory'),
        r.body,
      );

      r = await http.api('POST', '/designations', {
        token: sa,
        body: {
          name: `Pujari ${stamp}`,
          permissionKeys: ['attendance.mark_own', 'leave.request', 'inventory.view', 'stock.out'],
        },
      });
      http.check(
        'create designation',
        r.status === 201 && r.body.permissionKeys.length === 4 && r.body.memberCount === 0,
        r.body,
      );
      const pujari = r.body;
      r = await http.api('POST', '/designations', {
        token: sa,
        body: { name: `Bad ${stamp}`, permissionKeys: ['nope.key'] },
      });
      http.check('unknown permission key 400', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);
      r = await http.api('POST', '/designations', { token: sa, body: { name: `Pujari ${stamp}` } });
      http.check('duplicate designation name 409', r.status === 409, r.body);

      r = await http.api('POST', '/temples', {
        token: sa,
        body: {
          name: `Smoke Mandir ${stamp}`,
          city: 'Indore',
          sect: 'SHWETAMBAR',
          latitude: 22.7196,
          longitude: 75.8577,
          darshanTimings: [{ label: 'Morning', from: '05:30', to: '12:00' }],
        },
      });
      http.check(
        'create temple',
        r.status === 201 && r.body.slug.startsWith('smoke-mandir') && Array.isArray(r.body.darshanTimings),
        r.body,
      );
      const t1 = r.body;
      r = await http.api('POST', '/temples', { token: sa, body: { name: `Second Mandir ${stamp}` } });
      const t2 = r.body;
      r = await http.api('GET', `/temples/${t1.id}/designations`, { token: sa });
      http.check(
        'new temple enables active designations',
        r.status === 200 && r.body.items.some((d: any) => d.id === pujari.id),
        r.body,
      );

      // designation created AFTER temples is not enabled
      r = await http.api('POST', '/designations', {
        token: sa,
        body: { name: `Later ${stamp}`, permissionKeys: ['leave.request'] },
      });
      const later = r.body;

      // temple admin
      const taEmail = `ta${stamp}@demojaintrust.org`;
      r = await http.api('POST', `/temples/${t1.id}/admins`, {
        token: sa,
        body: { email: taEmail, firstName: 'Ashok', password: 'TempleAdmin@123' },
      });
      http.check('add temple admin (new user)', r.status === 201 && r.body.user.email === taEmail, r.body);
      const ta = await http.login(taEmail, 'TempleAdmin@123');
      r = await http.api('GET', '/auth/me', { token: ta });
      http.check(
        'temple admin me: ADMIN membership with all perms',
        r.body.memberships?.[0]?.memberType === 'ADMIN' && r.body.memberships[0].permissions.length === 41,
        r.body,
      );
      r = await http.api('DELETE', `/temples/${t1.id}/admins/${r.body.user.id}`, { token: sa });
      http.check(
        'cannot remove last admin 409 LAST_TEMPLE_ADMIN',
        r.status === 409 && r.body.code === 'LAST_TEMPLE_ADMIN',
        r.body,
      );
      r = await http.api('GET', `/temples/${t2.id}`, { token: ta });
      http.check('temple admin of T1 gets 404 on T2', r.status === 404, r.body);

      // shifts + staff
      r = await http.api('POST', `/temples/${t1.id}/shifts`, {
        token: ta,
        body: { name: 'Morning', startTime: '05:30', endTime: '12:30' },
      });
      http.check('create shift', r.status === 201, r.body);
      const shift = r.body;
      r = await http.api('POST', `/temples/${t1.id}/shifts`, {
        token: ta,
        body: { name: 'Morning', startTime: '06:00', endTime: '12:00' },
      });
      http.check('duplicate shift 409', r.status === 409, r.body);
      const staffPhone = `+9199${stamp}01`;
      r = await http.api('POST', `/temples/${t1.id}/staff`, {
        token: ta,
        body: {
          firstName: 'Ramesh',
          phone: staffPhone,
          designationId: pujari.id,
          defaultShiftId: shift.id,
          salaryType: 'MONTHLY',
          salaryAmount: 12000.5,
          joinedOn: '2026-04-01',
        },
      });
      http.check(
        'create staff',
        r.status === 201 &&
          r.body.salaryAmount === '12000.50' &&
          r.body.joinedOn === '2026-04-01' &&
          r.body.designation.id === pujari.id,
        r.body,
      );
      const member = r.body;
      r = await http.api('POST', `/temples/${t1.id}/staff`, {
        token: ta,
        body: { firstName: 'X', designationId: later.id, phone: `+9199${stamp}02` },
      });
      http.check(
        'designation not enabled 400 DESIGNATION_NOT_ENABLED',
        r.status === 400 && r.body.code === 'DESIGNATION_NOT_ENABLED',
        r.body,
      );
      r = await http.api('POST', `/temples/${t1.id}/staff`, {
        token: ta,
        body: { firstName: 'X', designationId: pujari.id, email: `x${stamp}@a.org` },
      });
      http.check('email without phone needs password', r.status === 400, r.body);
      r = await http.api('POST', `/temples/${t1.id}/staff`, {
        token: ta,
        body: { firstName: 'X', designationId: pujari.id },
      });
      http.check('email or phone required', r.status === 400, r.body);

      const staff = await http.otpLogin(staffPhone);
      r = await http.api('GET', '/auth/me', { token: staff });
      const perms = r.body.memberships?.[0]?.permissions ?? [];
      http.check(
        'staff me shows designation perms',
        r.body.user.role === 'STAFF' && perms.includes('stock.out') && perms.length === 4,
        r.body,
      );
      r = await http.api('GET', `/temples/${t1.id}/staff`, { token: staff });
      http.check(
        'staff without staff.view 403 PERMISSION_DENIED',
        r.status === 403 && r.body.code === 'PERMISSION_DENIED' && /staff\.view/.test(r.body.message),
        r.body,
      );
      r = await http.api('GET', `/temples/${t2.id}/shifts`, { token: staff });
      http.check('staff of T1 on T2 → 404', r.status === 404, r.body);
      r = await http.api('GET', `/temples/${t1.id}/staff/${member.id}`, { token: sa });
      http.check('super admin sees salary', r.body.salaryAmount === '12000.50', r.body);

      // permission change applies without relogin
      r = await http.api('PUT', `/designations/${pujari.id}/permissions`, {
        token: sa,
        body: { permissionKeys: ['attendance.mark_own', 'leave.request', 'inventory.view', 'staff.view'] },
      });
      http.check(
        'replace permissions',
        r.status === 200 && r.body.permissionKeys.includes('staff.view') && r.body.memberCount === 1,
        r.body,
      );
      r = await http.api('GET', `/temples/${t1.id}/staff`, { token: staff });
      http.check('staff gains staff.view immediately', r.status === 200 && r.body.total === 1, r.body);
      http.check(
        'no salary without staff.manage',
        r.body.items?.[0] && !('salaryAmount' in r.body.items[0]),
        r.body.items?.[0],
      );

      r = await http.api('PATCH', `/designations/${pujari.id}/deactivate`, { token: sa });
      http.check(
        'deactivate held designation 409 DESIGNATION_IN_USE',
        r.status === 409 && r.body.code === 'DESIGNATION_IN_USE',
        r.body,
      );
      r = await http.api('PUT', `/temples/${t1.id}/designations`, { token: sa, body: { designationIds: [] } });
      http.check(
        'drop held designation from temple 409',
        r.status === 409 && r.body.code === 'DESIGNATION_IN_USE',
        r.body,
      );
      r = await http.api('PATCH', `/designations/${later.id}/deactivate?reassignTo=${pujari.id}`, { token: sa });
      http.check('deactivate unused designation', r.status === 200 && r.body.isActive === false, r.body);

      // org users
      r = await http.api('GET', '/org/users?role=STAFF', { token: sa });
      http.check('org users list', r.status === 200 && r.body.total >= 1 && findSecretKeys(r.body).size === 0, r.body);
      r = await http.api('POST', `/org/users/${member.userId}/reset-password`, { token: sa });
      http.check('reset password needs email', r.status === 400, r.body);
      r = await http.api(
        'POST',
        `/org/users/${(await http.api('GET', '/auth/me', { token: ta })).body.user.id}/reset-password`,
        { token: sa },
      );
      http.check(
        'reset password returns temp',
        r.status === 201 && /^\w{4}-\w{4}-\w{4}$/.test(r.body.temporaryPassword),
        r.body,
      );
      r = await http.api('GET', '/auth/me', { token: ta });
      http.check('temple admin token dead after reset', r.status === 401 && r.body.code === 'TOKEN_REVOKED', r.body);

      // staff deactivate → user deactivated, token dies
      r = await http.api('PATCH', `/temples/${t1.id}/staff/${member.id}/deactivate`, { token: sa });
      http.check('deactivate staff', r.status === 200 && r.body.isActive === false, r.body);
      r = await http.api('GET', '/auth/me', { token: staff });
      http.check('deactivated staff token 401', r.status === 401 && r.body.code === 'TOKEN_REVOKED', r.body);
      r = await http.api('PATCH', `/temples/${t1.id}/staff/${member.id}/reactivate`, { token: sa });
      http.check('reactivate staff', r.status === 200 && r.body.isActive === true, r.body);

      // publish + plan limit
      r = await http.api('PATCH', `/temples/${t1.id}/publish`, { token: sa });
      http.check('publish', r.status === 200 && r.body.isPublished === true, r.body);
      const orgId = (await http.api('GET', '/org', { token: sa })).body.id;
      const count = (await http.api('GET', '/temples?isActive=true', { token: sa })).body.total;
      await http.api('PATCH', `/platform/organizations/${orgId}`, { token: owner, body: { maxTemples: count } });
      r = await http.api('POST', '/temples', { token: sa, body: { name: `Over limit ${stamp}` } });
      http.check('plan limit 403 PLAN_LIMIT_REACHED', r.status === 403 && r.body.code === 'PLAN_LIMIT_REACHED', r.body);
      await http.api('PATCH', `/platform/organizations/${orgId}`, { token: owner, body: { maxTemples: 10 } });
      r = await http.api('PATCH', `/temples/${t2.id}/deactivate`, { token: sa });
      http.check('deactivate temple', r.status === 200 && r.body.isActive === false, r.body);
      r = await http.api('PATCH', `/temples/${t2.id}/reactivate`, { token: sa });
      http.check('reactivate inactive temple (role route)', r.status === 200 && r.body.isActive === true, r.body);
      r = await http.api('PATCH', `/temples/${t1.id}`, { token: ta, body: { slug: 'hacked' } });
      http.check('non-super-admin cannot change slug', r.status === 401 || r.status === 403, r.body);
    }));

  it('attendance, leaves, inventory, purchases, assets, expenses, events', () =>
    flow(async () => {
      const sa = await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
      const s = String(Date.now()).slice(-6);
      const mk = async (name: any, keys: any) =>
        (await http.api('POST', '/designations', { token: sa, body: { name: `${name} ${s}`, permissionKeys: keys } }))
          .body;
      const base = ['attendance.mark_own', 'leave.request'];
      const pujariD = await mk('Pujari', [...base, 'inventory.view', 'stock.out']);
      const munimD = await mk('Munim', [
        ...base,
        'expense.create',
        'expense.view',
        'purchase.create',
        'purchase.view',
        'inventory.view',
      ]);
      const koshD = await mk('Kosh', [...base, 'expense.view', 'expense.approve', 'asset.view']);
      const t = (
        await http.api('POST', '/temples', {
          token: sa,
          body: { name: `Ops Mandir ${s}`, latitude: 22.7196, longitude: 75.8577 },
        })
      ).body;
      const T = `/temples/${t.id}`;
      const taEmail = `ta5${s}@demojaintrust.org`;
      await http.api('POST', `${T}/admins`, {
        token: sa,
        body: { email: taEmail, firstName: 'Ops', password: 'TempleAdmin@123' },
      });
      const ta = await http.login(taEmail, 'TempleAdmin@123');
      const shift = (
        await http.api('POST', `${T}/shifts`, {
          token: ta,
          body: { name: 'Morning', startTime: '00:00', endTime: '23:59' },
        })
      ).body;
      const addStaff = async (name: any, d: any, extra: any) =>
        (await http.api('POST', `${T}/staff`, { token: ta, body: { firstName: name, designationId: d.id, ...extra } }))
          .body;
      const pPhone = `+9188${s}01`,
        p2Phone = `+9188${s}02`;
      await addStaff('Pujari', pujariD, { phone: pPhone, defaultShiftId: shift.id });
      const p2 = await addStaff('Pujari2', pujariD, { phone: p2Phone });
      await addStaff('Munim', munimD, { email: `munim${s}@x.org`, password: 'Staff@1234' });
      await addStaff('Kosh', koshD, { email: `kosh${s}@x.org`, password: 'Staff@1234' });
      const pujari = await http.otpLogin(pPhone);
      const pujari2 = await http.otpLogin(p2Phone);
      const munim = await http.login(`munim${s}@x.org`, 'Staff@1234');
      const kosh = await http.login(`kosh${s}@x.org`, 'Staff@1234');

      // ---- attendance
      let r = await http.api('PATCH', `${T}/attendance/settings`, {
        token: ta,
        body: { geoFenceEnabled: true, geoFenceRadiusM: 200, halfDayAfterHours: 4 },
      });
      http.check('geo-fence on', r.status === 200 && r.body.geoFenceEnabled && r.body.qrToken === undefined, r.body);
      const qr = (await http.api('GET', `${T}/attendance/qr`, { token: ta })).body.payload;
      http.check('qr payload', /^JTA:/.test(qr), qr);
      r = await http.api('GET', `${T}/attendance/qr?format=png`, { token: ta });
      http.check('qr png', r.status === 200, r.status);
      r = await http.api('POST', '/attendance/check-in', {
        token: pujari,
        body: { qrPayload: qr, latitude: 22.7197, longitude: 75.8578 },
      });
      http.check(
        'check-in',
        r.status === 201 && ['PRESENT', 'LATE'].includes(r.body.status) && r.body.method === 'QR',
        r.body,
      );
      r = await http.api('POST', '/attendance/check-in', {
        token: pujari,
        body: { qrPayload: qr, latitude: 22.7197, longitude: 75.8578 },
      });
      http.check(
        'second check-in 409 ALREADY_CHECKED_IN',
        r.status === 409 && r.body.code === 'ALREADY_CHECKED_IN',
        r.body,
      );
      r = await http.api('POST', '/attendance/check-in', {
        token: pujari2,
        body: { qrPayload: qr, latitude: 22.8, longitude: 75.8577 },
      });
      http.check(
        'out of range 403 OUT_OF_RANGE with distance',
        r.status === 403 && r.body.code === 'OUT_OF_RANGE' && /\d+ m/.test(r.body.message),
        r.body,
      );
      r = await http.api('POST', '/attendance/check-in', { token: pujari2, body: { qrPayload: qr } });
      http.check('geo-fence needs coordinates', r.status === 400, r.body);
      r = await http.api('POST', '/attendance/check-out', {
        token: pujari2,
        body: { qrPayload: qr, latitude: 22.7197, longitude: 75.8578 },
      });
      http.check(
        'check-out without check-in 409 NOT_CHECKED_IN',
        r.status === 409 && r.body.code === 'NOT_CHECKED_IN',
        r.body,
      );
      r = await http.api('POST', '/attendance/check-out', {
        token: pujari,
        body: { qrPayload: qr, latitude: 22.7197, longitude: 75.8578 },
      });
      http.check(
        'check-out → HALF_DAY (worked < 4h)',
        r.status === 200 && r.body.status === 'HALF_DAY' && r.body.checkOutAt,
        r.body,
      );
      r = await http.api('POST', '/attendance/check-in', { token: pujari, body: { qrPayload: 'JTA:bogus' } });
      http.check('invalid QR 400 INVALID_QR', r.status === 400 && r.body.code === 'INVALID_QR', r.body);
      await http.api('POST', `${T}/attendance/qr/rotate`, { token: ta });
      r = await http.api('POST', '/attendance/check-in', {
        token: pujari2,
        body: { qrPayload: qr, latitude: 22.7197, longitude: 75.8578 },
      });
      http.check('rotated QR: old payload invalid', r.status === 400 && r.body.code === 'INVALID_QR', r.body);
      r = await http.api('POST', `${T}/attendance/manual`, {
        token: ta,
        body: { templeMemberId: p2.id, date: '2026-11-01', status: 'PRESENT' },
      });
      http.check('manual needs note', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);
      r = await http.api('POST', `${T}/attendance/manual`, {
        token: ta,
        body: { templeMemberId: p2.id, date: '2026-11-01', status: 'PRESENT', note: 'Forgot phone' },
      });
      http.check(
        'manual entry',
        r.status === 201 && r.body.method === 'MANUAL' && r.body.date === '2026-11-01',
        r.body,
      );
      r = await http.api('GET', `${T}/attendance/monthly-sheet?month=2026-11`, { token: ta });
      http.check(
        'monthly sheet',
        r.status === 200 && r.body.days.length === 30 && r.body.rows.some((row: any) => row.days['2026-11-01'] === 'P'),
        r.body,
      );
      r = await http.api('GET', `${T}/attendance/monthly-sheet?month=2026-11&format=xlsx`, { token: ta });
      http.check('monthly sheet xlsx', r.status === 200, r.status);
      r = await http.api('GET', '/attendance/me', { token: pujari });
      http.check('my attendance', r.status === 200 && r.body.total >= 1 && r.body.items[0].temple?.id === t.id, r.body);

      // ---- leaves
      r = await http.api('POST', `${T}/leaves`, {
        token: pujari2,
        body: { fromDate: '2027-01-10', toDate: '2027-01-12', type: 'CASUAL' },
      });
      http.check('request leave', r.status === 201 && r.body.status === 'PENDING', r.body);
      const leave = r.body;
      r = await http.api('POST', `${T}/leaves`, {
        token: pujari2,
        body: { fromDate: '2027-01-12', toDate: '2027-01-13', type: 'SICK' },
      });
      http.check('overlap 409 LEAVE_OVERLAP', r.status === 409 && r.body.code === 'LEAVE_OVERLAP', r.body);
      r = await http.api('PATCH', `${T}/leaves/${leave.id}/approve`, { token: pujari });
      http.check('staff without leave.approve 403', r.status === 403 && r.body.code === 'PERMISSION_DENIED', r.body);
      r = await http.api('PATCH', `${T}/leaves/${leave.id}/reject`, { token: ta, body: {} });
      http.check('reject needs reviewNote', r.status === 400, r.body);
      r = await http.api('PATCH', `${T}/leaves/${leave.id}/approve`, { token: ta, body: {} });
      http.check('approve leave', r.status === 200 && r.body.status === 'APPROVED', r.body);
      r = await http.api('GET', `${T}/attendance?from=2027-01-10&to=2027-01-12&memberId=${p2.id}`, { token: ta });
      http.check(
        'approve wrote 3 ON_LEAVE records',
        r.body.total === 3 && r.body.items.every((x: any) => x.status === 'ON_LEAVE'),
        r.body,
      );
      r = await http.api('GET', `${T}/leaves`, { token: pujari });
      http.check('leave list: own only without leave.approve', r.status === 200 && r.body.total === 0, r.body);
      r = await http.api('PATCH', `${T}/leaves/${leave.id}/cancel`, { token: pujari2 });
      http.check('cancel future approved leave', r.status === 200 && r.body.status === 'CANCELLED', r.body);
      r = await http.api('GET', `${T}/attendance?from=2027-01-10&to=2027-01-12&memberId=${p2.id}`, { token: ta });
      http.check('cancel removed ON_LEAVE records', r.body.total === 0, r.body);
      const own = (
        await http.api('POST', `${T}/leaves`, {
          token: ta,
          body: { fromDate: '2027-02-01', toDate: '2027-02-01', type: 'OTHER' },
        })
      ).body;
      r = await http.api('PATCH', `${T}/leaves/${own.id}/approve`, { token: ta, body: {} });
      http.check(
        'self approval 403 SELF_APPROVAL_NOT_ALLOWED',
        r.status === 403 && r.body.code === 'SELF_APPROVAL_NOT_ALLOWED',
        r.body,
      );

      // ---- inventory
      const cats = (await http.api('GET', `${T}/inventory/categories`, { token: ta })).body;
      http.check('default inventory categories', cats.total === 5, cats);
      r = await http.api('POST', `${T}/inventory/items`, {
        token: ta,
        body: { categoryId: cats.items[0].id, name: 'Kesar', unit: 'GRAM', reorderLevel: 50, openingStock: 100 },
      });
      http.check(
        'item with opening stock',
        r.status === 201 && r.body.currentQuantity === '100' && r.body.reorderLevel === '50',
        r.body,
      );
      const kesar = r.body;
      r = await http.api('POST', `${T}/inventory/items`, {
        token: ta,
        body: { categoryId: cats.items[0].id, name: 'Ghee', unit: 'LITRE', currentQuantity: 5 },
      });
      http.check('currentQuantity not writable', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);
      const ghee = (
        await http.api('POST', `${T}/inventory/items`, {
          token: ta,
          body: { categoryId: cats.items[0].id, name: 'Ghee', unit: 'LITRE', reorderLevel: 10 },
        })
      ).body;
      r = await http.api('POST', `${T}/inventory/movements`, {
        token: pujari,
        body: { itemId: kesar.id, type: 'OUT_USAGE', quantity: 60.5 },
      });
      http.check('stock out', r.status === 201 && r.body.balanceAfter === '39.5', r.body);
      r = await http.api('POST', `${T}/inventory/movements`, {
        token: pujari,
        body: { itemId: kesar.id, type: 'OUT_USAGE', quantity: 40 },
      });
      http.check(
        'out beyond stock 409 INSUFFICIENT_STOCK',
        r.status === 409 && r.body.code === 'INSUFFICIENT_STOCK',
        r.body,
      );
      r = await http.api('POST', `${T}/inventory/movements`, {
        token: pujari,
        body: { itemId: kesar.id, type: 'IN_ADJUSTMENT', quantity: 1, note: 'x' },
      });
      http.check('pujari cannot adjust 403', r.status === 403 && r.body.code === 'PERMISSION_DENIED', r.body);
      r = await http.api('POST', `${T}/inventory/movements`, {
        token: ta,
        body: { itemId: kesar.id, type: 'IN_ADJUSTMENT', quantity: 1 },
      });
      http.check('adjustment needs note', r.status === 400, r.body);
      r = await http.api('POST', `${T}/inventory/movements`, {
        token: ta,
        body: { itemId: kesar.id, type: 'IN_PURCHASE', quantity: 1 },
      });
      http.check('IN_PURCHASE only via purchases', r.status === 400, r.body);
      r = await http.api('GET', `${T}/inventory/items?lowStock=true`, { token: ta });
      http.check(
        'low stock filter',
        r.status === 200 &&
          r.body.items.some((i: any) => i.id === kesar.id) &&
          r.body.items.some((i: any) => i.id === ghee.id),
        r.body,
      );
      r = await http.api('POST', `${T}/purchases`, {
        token: munim,
        body: {
          purchaseDate: '2026-11-08',
          paymentMode: 'UPI',
          billNumber: 'B-1',
          items: [
            { itemId: kesar.id, quantity: 20, unitPrice: 640 },
            { itemId: ghee.id, quantity: 2.5, unitPrice: 555.55 },
          ],
        },
      });
      http.check(
        'purchase totals computed',
        r.status === 201 && r.body.totalAmount === '14188.88' && r.body.items.length === 2,
        r.body,
      );
      r = await http.api('GET', `${T}/inventory/items/${kesar.id}/movements`, { token: munim });
      http.check(
        'ledger newest first',
        r.status === 200 && r.body.items[0].type === 'IN_PURCHASE' && r.body.items[0].balanceAfter === '59.5',
        r.body,
      );
      r = await http.api('GET', `${T}/inventory/items`, { token: munim });
      http.check(
        'ghee quantity 2.5',
        r.body.items.find((i: any) => i.id === ghee.id)?.currentQuantity === '2.5',
        r.body.items,
      );

      // ---- assets
      r = await http.api('POST', `${T}/assets`, {
        token: ta,
        body: { name: 'Silver chhatra', category: 'SILVER', weightGrams: 1250.5, estimatedValue: 125000 },
      });
      http.check(
        'asset AST-0001',
        r.status === 201 && r.body.assetCode === 'AST-0001' && r.body.estimatedValue === '125000.00',
        r.body,
      );
      const asset = r.body;
      r = await http.api('POST', `${T}/assets`, {
        token: ta,
        body: { name: 'Brass deepak set', category: 'BRASS_COPPER' },
      });
      http.check('asset AST-0002', r.body.assetCode === 'AST-0002', r.body);
      r = await http.api('GET', `${T}/assets/${asset.id}`, { token: kosh });
      http.check(
        'estimatedValue hidden without asset.manage/report.view',
        r.status === 200 && !('estimatedValue' in r.body),
        r.body,
      );
      r = await http.api('POST', `${T}/assets/${asset.id}/verifications`, {
        token: ta,
        body: { result: 'MISSING', note: 'Not in locker' },
      });
      http.check('verification MISSING → status MISSING', r.status === 201 && r.body.assetStatus === 'MISSING', r.body);

      // ---- expenses
      const ecats = (await http.api('GET', `${T}/expense-categories`, { token: munim })).body;
      http.check('default expense categories', ecats.total === 8, ecats);
      r = await http.api('POST', `${T}/expenses`, {
        token: munim,
        body: { categoryId: ecats.items[0].id, amount: 4820.5, expenseDate: '2026-11-05', paymentMode: 'CASH' },
      });
      http.check(
        'submit expense',
        r.status === 201 && r.body.status === 'PENDING' && r.body.amount === '4820.50',
        r.body,
      );
      const exp = r.body;
      r = await http.api('PATCH', `${T}/expenses/${exp.id}/approve`, { token: munim, body: {} });
      http.check('munim cannot approve (no expense.approve)', r.status === 403, r.body);
      r = await http.api('PATCH', `${T}/expenses/${exp.id}/approve`, { token: kosh, body: {} });
      http.check('kosh approves', r.status === 200 && r.body.status === 'APPROVED', r.body);
      r = await http.api('PATCH', `${T}/expenses/${exp.id}`, { token: munim, body: { amount: 1 } });
      http.check('approved expense is final', r.status === 409 && r.body.code === 'INVALID_STATUS_TRANSITION', r.body);
      const ownExp = (
        await http.api('POST', `${T}/expenses`, {
          token: ta,
          body: { categoryId: ecats.items[0].id, amount: 10, expenseDate: '2026-11-05' },
        })
      ).body;
      r = await http.api('PATCH', `${T}/expenses/${ownExp.id}/approve`, { token: ta, body: {} });
      http.check(
        'expense self approval 403 SELF_APPROVAL_NOT_ALLOWED',
        r.status === 403 && r.body.code === 'SELF_APPROVAL_NOT_ALLOWED',
        r.body,
      );
      r = await http.api('GET', `${T}/expenses`, { token: munim });
      http.check('munim with expense.view sees all', r.body.total === 2, r.body);

      // ---- events
      r = await http.api('POST', `${T}/events`, {
        token: ta,
        body: {
          title: 'Paryushan Mahaparva',
          startsAt: '2027-08-28T00:30:00.000Z',
          registrationEnabled: true,
          maxRegistrations: 2,
        },
      });
      http.check(
        'create event',
        r.status === 201 && r.body.slug === 'paryushan-mahaparva' && r.body.registrationCount === 0,
        r.body,
      );
      const ev = r.body;
      r = await http.api('POST', `${T}/events`, {
        token: ta,
        body: { title: 'Paryushan Mahaparva', startsAt: '2027-08-28T00:30:00.000Z' },
      });
      http.check('slug suffix', r.body.slug === 'paryushan-mahaparva-2', r.body);
      r = await http.api('PATCH', `${T}/events/${ev.id}/publish`, { token: ta });
      http.check('publish event', r.body.isPublished === true, r.body);
      r = await http.api('GET', `${T}/events?when=upcoming`, { token: ta });
      http.check('upcoming events', r.body.total === 2, r.body);
    }));

  it('donation categories, campaigns, pledges, halls, volunteers, follows, public website', () =>
    flow(async () => {
      const sa = await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
      const s = String(Date.now()).slice(-6);
      const ORG = 'demo-jain-trust';
      const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const plusDays = (n: any) => new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);
      const story =
        'This is a heartfelt story about why we are raising support for this sacred cause at our temple today.';

      const t = (
        await http.api('POST', '/temples', { token: sa, body: { name: `Community Mandir ${s}`, city: 'Indore' } })
      ).body;
      const T = `/temples/${t.id}`;
      await http.api('PATCH', `${T}/publish`, { token: sa });
      const taEmail = `ta6${s}@demojaintrust.org`;
      await http.api('POST', `${T}/admins`, {
        token: sa,
        body: { email: taEmail, firstName: 'Comm', password: 'TempleAdmin@123' },
      });
      const ta = await http.login(taEmail, 'TempleAdmin@123');

      // donation categories
      let r = await http.api('POST', '/org/donation-categories', { token: sa, body: { name: `Jeev Daya ${s}` } });
      http.check('org donation category', r.status === 201 && r.body.templeId === null, r.body);
      const orgCat = r.body;
      r = await http.api('POST', '/org/donation-categories', { token: sa, body: { name: `jeev daya ${s}` } });
      http.check('org category name unique (case-insensitive, NULL temple)', r.status === 409, r.body);
      r = await http.api('POST', `${T}/donation-categories`, { token: ta, body: { name: 'Shikhar Fund' } });
      http.check('temple donation category', r.status === 201 && r.body.templeId === t.id, r.body);
      r = await http.api('GET', `${T}/donation-categories`, { token: ta });
      http.check(
        'temple sees org-wide + own categories',
        r.body.items.some((c: any) => c.id === orgCat.id) && r.body.items.some((c: any) => c.name === 'Shikhar Fund'),
        r.body,
      );

      // temple campaign
      r = await http.api('POST', `${T}/campaigns`, {
        token: ta,
        body: {
          title: 'Jirnoddhar of Shikhar',
          story,
          occasion: 'GENERAL',
          goalAmount: 1100000,
          startDate: today,
          categoryId: orgCat.id,
          suggestedAmounts: [501, 1100],
        },
      });
      http.check(
        'temple campaign DRAFT',
        r.status === 201 &&
          r.body.status === 'DRAFT' &&
          r.body.goalAmount === '1100000.00' &&
          r.body.statusHistory.length === 1,
        r.body,
      );
      const tc = r.body;
      r = await http.api('POST', `${T}/campaigns`, {
        token: ta,
        body: { title: 'Bad', story: 'short', occasion: 'GENERAL', startDate: '2020-01-01' },
      });
      http.check('campaign validation 400', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);
      r = await http.api('POST', `${T}/campaigns`, {
        token: ta,
        body: { title: 'Too long campaign', story, occasion: 'GENERAL', startDate: today, endDate: plusDays(400) },
      });
      http.check('endDate > 365 days 400', r.status === 400, r.body);
      r = await http.api('PATCH', `${T}/campaigns/${tc.id}/status`, { token: ta, body: { action: 'RESUME' } });
      http.check('DRAFT → RESUME 409', r.status === 409 && r.body.code === 'INVALID_STATUS_TRANSITION', r.body);
      r = await http.api('PATCH', `${T}/campaigns/${tc.id}/status`, { token: ta, body: { action: 'PUBLISH' } });
      http.check('publish → LIVE', r.status === 200 && r.body.status === 'LIVE', r.body);

      // devotees
      const rahulPhone = `+9177${s}01`,
        priyaPhone = `+9177${s}02`,
        amitPhone = `+9177${s}03`;
      const rahul = await http.otpLogin(rahulPhone, { firstName: 'Rahul', lastName: 'Jain', acceptTerms: true });
      const priya = await http.otpLogin(priyaPhone, { firstName: 'Priya', acceptTerms: true });
      const amit = await http.otpLogin(amitPhone, { firstName: 'Amit', acceptTerms: true });

      // personal campaign
      const pBody = {
        templeId: t.id,
        title: "Rahul's birthday for Jeev Daya",
        story,
        occasion: 'BIRTHDAY',
        goalAmount: 51000,
        startDate: today,
        acceptTerms: true,
        allowAnonymous: true,
      };
      r = await http.api('POST', '/me/campaigns', { token: rahul, body: { ...pBody, acceptTerms: false } });
      http.check('acceptTerms must be true', r.status === 400, r.body);
      r = await http.api('POST', '/me/campaigns', { token: rahul, body: pBody });
      http.check(
        'personal campaign PENDING_APPROVAL',
        r.status === 201 && r.body.status === 'PENDING_APPROVAL',
        r.body,
      );
      const pc = r.body;
      await http.api('POST', '/me/campaigns', { token: rahul, body: { ...pBody, title: 'Second request title' } });
      await http.api('POST', '/me/campaigns', { token: rahul, body: { ...pBody, title: 'Third request title' } });
      r = await http.api('POST', '/me/campaigns', { token: rahul, body: { ...pBody, title: 'Fourth request title' } });
      http.check(
        '4th pending 429 TOO_MANY_PENDING_REQUESTS',
        r.status === 429 && r.body.code === 'TOO_MANY_PENDING_REQUESTS',
        r.body,
      );
      r = await http.api('GET', `${T}/campaign-requests`, { token: ta });
      http.check('campaign requests oldest first', r.body.total === 3 && r.body.items[0].id === pc.id, r.body);
      r = await http.api('GET', `/public/${ORG}/temples/${t.slug}/campaigns/${pc.slug}`);
      http.check('pending campaign not public', r.status === 404, r.body);
      r = await http.api('POST', `${T}/campaigns/${pc.id}/approve`, { token: ta, body: { note: 'Anumodana' } });
      http.check('approve → LIVE', r.status === 200 && r.body.status === 'LIVE', r.body);
      r = await http.api('GET', `/public/${ORG}/temples/${t.slug}/campaigns/${pc.slug}`);
      http.check(
        'public page shows it with "Started by Rahul J."',
        r.status === 200 && r.body.startedBy === 'Started by Rahul J.' && r.body.share.url.includes(pc.slug),
        r.body,
      );
      http.check(
        'public page has no user ids',
        r.body.createdById === undefined && r.body.createdBy === undefined,
        r.body,
      );

      // pledges
      const pledgeUrl = `/public/${ORG}/temples/${t.slug}/campaigns/${pc.slug}/pledges`;
      r = await http.api('POST', pledgeUrl, {
        body: { name: 'Sunita Shah', phone: '9812345678', amount: 1100, message: 'Anumodana' },
      });
      http.check(
        'guest pledge',
        r.status === 201 && r.body.campaign.pledgedAmount === '1100.00' && r.body.campaign.pledgeCount === 1,
        r.body,
      );
      r = await http.api('POST', pledgeUrl, { body: { name: 'Sunita Shah', phone: '+919812345678', amount: 500 } });
      http.check(
        'same phone within 10 min 409 DUPLICATE_PLEDGE',
        r.status === 409 && r.body.code === 'DUPLICATE_PLEDGE',
        r.body,
      );
      r = await http.api('POST', pledgeUrl, {
        token: priya,
        body: { name: 'Priya', phone: priyaPhone, amount: 2100, isAnonymous: true },
      });
      http.check('logged-in anonymous pledge', r.status === 201 && r.body.campaign.pledgedAmount === '3200.00', r.body);
      r = await http.api('GET', `/me/campaigns/${pc.id}`, { token: rahul });
      http.check(
        'creator sees pledges without phone/email; anonymous hidden',
        r.status === 200 &&
          r.body.pledges.length === 2 &&
          r.body.pledges.every((p: any) => p.phone === undefined && p.email === undefined) &&
          r.body.pledges.some((p: any) => p.name === 'Anonymous'),
        r.body,
      );
      r = await http.api('GET', `/public/${ORG}/temples/${t.slug}/campaigns/${pc.slug}`);
      http.check(
        'donor wall + progress',
        r.body.donorWall.length === 2 &&
          r.body.donorWall.some((d: any) => d.name === 'Anonymous') &&
          r.body.progressPercent > 6 &&
          r.body.donorWall.every((d: any) => d.phone === undefined),
        r.body,
      );
      r = await http.api('GET', `${T}/campaigns/${pc.id}/pledges`, { token: ta });
      http.check(
        'temple sees pledge contacts',
        r.body.items.every((p: any) => p.phone),
        r.body,
      );
      const sunita = r.body.items.find((p: any) => p.name === 'Sunita Shah');
      r = await http.api('PATCH', `${T}/pledges/${sunita.id}`, {
        token: ta,
        body: { status: 'REMINDED', note: 'Called' },
      });
      http.check('pledge REMINDED', r.status === 200 && r.body.status === 'REMINDED' && r.body.remindedAt, r.body);
      r = await http.api('PATCH', `${T}/pledges/${sunita.id}`, { token: ta, body: { status: 'CANCELLED' } });
      http.check('pledge CANCELLED', r.status === 200 && r.body.status === 'CANCELLED', r.body);
      r = await http.api('GET', `${T}/campaigns/${pc.id}`, { token: ta });
      http.check('cancel decremented totals', r.body.pledgedAmount === '2100.00' && r.body.pledgeCount === 1, r.body);
      r = await http.api('GET', '/me/pledges', { token: priya });
      const priyaPledge = r.body.items[0];
      r = await http.api('POST', `/me/pledges/${priyaPledge.id}/cancel`, { token: priya });
      http.check('devotee cancels own pledge', r.status === 200 && r.body.status === 'CANCELLED', r.body);
      r = await http.api('POST', `/public/${ORG}/temples/${t.slug}/campaigns/${tc.slug}/pledges`, {
        body: { name: 'X', phone: '9800000077', amount: 0.5 },
      });
      http.check('pledge amount min 1', r.status === 400, r.body);

      // edit locks after approval
      r = await http.api('PATCH', `/me/campaigns/${pc.id}`, {
        token: rahul,
        body: { title: 'New title for campaign' },
      });
      http.check(
        'title locked after approval 400 FIELD_LOCKED',
        r.status === 400 && r.body.code === 'FIELD_LOCKED',
        r.body,
      );
      r = await http.api('PATCH', `/me/campaigns/${pc.id}`, { token: rahul, body: { story: story + ' Updated.' } });
      http.check('story editable after approval', r.status === 200 && r.body.story.endsWith('Updated.'), r.body);

      // reject + resubmit + cancel
      const requests = (await http.api('GET', `${T}/campaign-requests`, { token: ta })).body.items;
      r = await http.api('POST', `${T}/campaigns/${requests[0].id}/reject`, { token: ta, body: {} });
      http.check('reject needs reason', r.status === 400, r.body);
      r = await http.api('POST', `${T}/campaigns/${requests[0].id}/reject`, {
        token: ta,
        body: { reason: 'Please add more detail' },
      });
      http.check('reject', r.body.status === 'REJECTED' && r.body.rejectionReason === 'Please add more detail', r.body);
      r = await http.api('PATCH', `/me/campaigns/${requests[0].id}`, {
        token: rahul,
        body: { story: story + ' More detail added.' },
      });
      http.check('edit rejected → resubmitted', r.status === 200 && r.body.status === 'PENDING_APPROVAL', r.body);
      r = await http.api('POST', `/me/campaigns/${requests[1].id}/cancel`, { token: rahul });
      http.check('cancel pending', r.status === 200 && r.body.status === 'CANCELLED', r.body);
      r = await http.api('POST', `/me/campaigns/${pc.id}/cancel`, { token: rahul });
      http.check('cannot cancel LIVE', r.status === 409, r.body);
      await http.api('PATCH', T, { token: ta, body: { allowPersonalCampaigns: false } });
      r = await http.api('POST', '/me/campaigns', { token: amit, body: pBody });
      http.check(
        'personal campaigns disabled 403',
        r.status === 403 && r.body.code === 'PERSONAL_CAMPAIGNS_DISABLED',
        r.body,
      );
      await http.api('PATCH', T, { token: ta, body: { allowPersonalCampaigns: true } });
      r = await http.api('PATCH', `${T}/campaigns/${pc.id}/status`, { token: ta, body: { action: 'PAUSE' } });
      http.check('pause personal', r.body.status === 'PAUSED', r.body);
      r = await http.api('POST', pledgeUrl, { body: { name: 'Late', phone: '9800000088', amount: 100 } });
      http.check(
        'pledge on paused 409 CAMPAIGN_NOT_LIVE',
        r.status === 409 && r.body.code === 'CAMPAIGN_NOT_LIVE',
        r.body,
      );
      await http.api('PATCH', `${T}/campaigns/${pc.id}/status`, { token: ta, body: { action: 'RESUME' } });

      // halls
      r = await http.api('POST', `${T}/halls`, {
        token: ta,
        body: { name: 'Community Hall', capacity: 200, suggestedDonation: 5100, amenities: ['Stage'] },
      });
      http.check('create hall', r.status === 201 && r.body.suggestedDonation === '5100.00', r.body);
      const hall = r.body;
      const slot = (
        await http.api('POST', `${T}/halls/${hall.id}/slots`, {
          token: ta,
          body: { name: 'Evening', startTime: '16:00', endTime: '21:00' },
        })
      ).body;
      const bDate = plusDays(30);
      const bBody = { hallId: hall.id, slotId: slot.id, bookingDate: bDate, occasion: 'BIRTHDAY', guestCount: 150 };
      r = await http.api('POST', '/me/hall-bookings', { token: rahul, body: { ...bBody, guestCount: 500 } });
      http.check('guestCount over capacity 400', r.status === 400, r.body);
      r = await http.api('POST', '/me/hall-bookings', { token: rahul, body: { ...bBody, bookingDate: today } });
      http.check('today not allowed for devotee 400', r.status === 400, r.body);
      r = await http.api('POST', '/me/hall-bookings', { token: rahul, body: { ...bBody, linkedCampaignId: pc.id } });
      http.check(
        'rahul requests',
        r.status === 201 &&
          r.body.status === 'PENDING' &&
          r.body.contactName === 'Rahul Jain' &&
          r.body.contactPhone === rahulPhone,
        r.body,
      );
      const b1 = r.body;
      r = await http.api('POST', '/me/hall-bookings', { token: rahul, body: bBody });
      http.check('one pending per devotee per slot 409', r.status === 409, r.body);
      r = await http.api('POST', '/me/hall-bookings', { token: priya, body: bBody });
      http.check('priya requests same slot', r.status === 201, r.body);
      const b2 = r.body;
      r = await http.api('GET', `${T}/hall-bookings?status=PENDING`, { token: ta });
      http.check(
        'pending rows have hasConflict',
        r.body.items.length === 2 && r.body.items.every((b: any) => b.hasConflict === true),
        r.body,
      );
      r = await http.api('GET', `${T}/halls/${hall.id}/availability?month=${bDate.slice(0, 7)}`, { token: ta });
      const day = r.body.days.find((d: any) => d.date === bDate);
      http.check(
        'availability pendingCount 2',
        day.slots[0].status === 'AVAILABLE' && day.slots[0].pendingCount === 2,
        day,
      );
      r = await http.api('PATCH', `${T}/hall-bookings/${b1.id}/approve`, { token: ta, body: {} });
      http.check('approve rahul', r.status === 200 && r.body.status === 'APPROVED', r.body);
      r = await http.api('GET', '/me/hall-bookings', { token: priya });
      http.check(
        'priya auto-rejected "Slot already booked"',
        r.body.items[0].status === 'REJECTED' && r.body.items[0].reviewNote === 'Slot already booked',
        r.body,
      );
      r = await http.api('POST', '/me/hall-bookings', { token: amit, body: bBody });
      http.check('third request 409 HALL_SLOT_TAKEN', r.status === 409 && r.body.code === 'HALL_SLOT_TAKEN', r.body);
      r = await http.api('POST', `${T}/hall-bookings`, {
        token: ta,
        body: { ...bBody, contactName: 'Walk In', contactPhone: '9812300000' },
      });
      http.check('direct booking on taken slot 409', r.status === 409 && r.body.code === 'HALL_SLOT_TAKEN', r.body);
      r = await http.api(
        'GET',
        `/public/${ORG}/temples/${t.slug}/halls/${hall.id}/availability?month=${bDate.slice(0, 7)}`,
      );
      const pday = r.body.days.find((d: any) => d.date === bDate);
      http.check(
        'public availability BOOKED, no pendingCount',
        pday.slots[0].status === 'BOOKED' && pday.slots[0].pendingCount === undefined,
        pday,
      );
      r = await http.api('POST', `/me/hall-bookings/${b1.id}/cancel`, { token: rahul });
      http.check('cancel future approved booking', r.status === 200 && r.body.status === 'CANCELLED', r.body);

      // volunteers
      r = await http.api('POST', `/me/volunteer/temples/${t.id}`, { token: amit });
      http.check('apply without profile 400', r.status === 400, r.body);
      await http.api('PUT', '/me/volunteer', { token: amit, body: { skills: ['Cooking'], availability: 'Weekends' } });
      r = await http.api('POST', `/me/volunteer/temples/${t.id}`, { token: amit });
      http.check('apply → PENDING', r.status === 201 && r.body.status === 'PENDING', r.body);
      const tv = r.body;
      r = await http.api('PATCH', `${T}/volunteers/${tv.id}`, { token: ta, body: { status: 'ACTIVE' } });
      http.check('approve volunteer', r.status === 200 && r.body.status === 'ACTIVE' && r.body.joinedAt, r.body);
      r = await http.api('POST', `/me/volunteer/campaigns/${tc.id}`, {
        token: amit,
        body: { roleNote: 'Registration desk' },
      });
      http.check('campaign application APPLIED', r.status === 201 && r.body.status === 'APPLIED', r.body);
      const app = r.body;
      r = await http.api('PATCH', `${T}/campaigns/${tc.id}/volunteers/${app.id}`, {
        token: ta,
        body: { status: 'APPROVED' },
      });
      http.check('approve application', r.status === 200 && r.body.status === 'APPROVED', r.body);
      r = await http.api('POST', `${T}/volunteers`, {
        token: ta,
        body: { phone: `+9177${s}09`, firstName: 'Neha', skills: ['Photography'] },
      });
      http.check(
        'temple adds volunteer by phone',
        r.status === 201 && r.body.status === 'ACTIVE' && r.body.volunteer.user.firstName === 'Neha',
        r.body,
      );
      r = await http.api('GET', `${T}/volunteers?skill=Cooking`, { token: ta });
      http.check('volunteer skill filter', r.body.total === 1, r.body);

      // follows + devotees
      r = await http.api('GET', '/me/temples', { token: rahul });
      http.check(
        'my temples (auto-followed via CAMPAIGN)',
        r.body.items.some(
          (f: any) => f.temple.id === t.id && f.source === 'CAMPAIGN' && f.myLiveCampaigns.length === 1,
        ),
        r.body,
      );
      r = await http.api('DELETE', `/me/temples/${t.id}/follow`, { token: rahul });
      http.check('unfollow', r.status === 200, r.body);
      r = await http.api('POST', `/me/temples/${t.id}/follow`, { token: rahul });
      http.check('follow', r.status === 201 && r.body.source === 'FOLLOWED', r.body);
      r = await http.api('GET', `${T}/devotees`, { token: ta });
      const priyaRow = r.body.items.find((d: any) => d.phone === priyaPhone);
      http.check(
        'devotees list with pledge stats',
        r.status === 200 && r.body.total >= 4 && priyaRow && priyaRow.pledgeCount === 0,
        r.body,
      );
      r = await http.api('GET', '/me/profile', { token: rahul });
      http.check('me profile lazily created', r.status === 200 && r.body.profile.termsAcceptedAt, r.body);
      r = await http.api('PATCH', '/me/profile', {
        token: rahul,
        body: { city: 'Indore', preferredLanguage: 'hi', dateOfBirth: '1992-08-14', whatsappOptIn: true },
      });
      http.check(
        'update profile',
        r.body.profile.preferredLanguage === 'hi' && r.body.profile.dateOfBirth === '1992-08-14',
        r.body,
      );

      // events
      const ev = (
        await http.api('POST', `${T}/events`, {
          token: ta,
          body: {
            title: 'Paryushan Mahaparva',
            startsAt: `${plusDays(60)}T00:30:00.000Z`,
            registrationEnabled: true,
            maxRegistrations: 2,
          },
        })
      ).body;
      await http.api('PATCH', `${T}/events/${ev.id}/publish`, { token: ta });
      const regUrl = `/public/${ORG}/temples/${t.slug}/events/${ev.slug}/registrations`;
      r = await http.api('POST', regUrl, { token: rahul, body: { name: 'Rahul', phone: rahulPhone, attendees: 2 } });
      http.check('register', r.status === 201 && r.body.status === 'REGISTERED', r.body);
      r = await http.api('POST', regUrl, { body: { name: 'Rahul', phone: rahulPhone, attendees: 1 } });
      http.check('duplicate phone 409', r.status === 409, r.body);
      r = await http.api('POST', regUrl, {
        token: priya,
        body: { name: 'Priya', phone: priyaPhone, attendees: 1, asVolunteer: true },
      });
      http.check('asVolunteer without profile 400', r.status === 400, r.body);
      await http.api('POST', regUrl, { body: { name: 'Guest', phone: '9800000123', attendees: 1 } });
      r = await http.api('POST', regUrl, { body: { name: 'Late', phone: '9800000124', attendees: 1 } });
      http.check('full 409 EVENT_FULL', r.status === 409 && r.body.code === 'EVENT_FULL', r.body);
      r = await http.api('GET', '/me/event-registrations', { token: rahul });
      http.check('my event registrations', r.body.total === 1, r.body);
      r = await http.api('GET', `${T}/events/${ev.id}/registrations`, { token: ta });
      http.check(
        'temple sees registrations with asVolunteer',
        r.body.total === 2 && 'asVolunteer' in r.body.items[0],
        r.body,
      );

      // public
      r = await http.api('GET', `/public/${ORG}`);
      http.check('public org', r.status === 200 && r.body.slug === ORG && r.body.id === undefined, r.body);
      r = await http.api('GET', `/public/${ORG}/temples?city=indore`);
      http.check('public temples', r.status === 200 && r.body.items.some((x: any) => x.slug === t.slug), r.body);
      r = await http.api('GET', `/public/${ORG}/temples/${t.slug}`);
      http.check(
        'public temple profile',
        r.status === 200 &&
          r.body.liveCampaigns.length >= 2 &&
          r.body.halls.length === 1 &&
          r.body.upcomingEvents.length === 1,
        r.body,
      );
      http.check('public profile no secrets', findSecretKeys(r.body).size === 0, r.body);
      r = await http.api('GET', `/public/nope-org/temples`);
      http.check('unknown org 404', r.status === 404, r.body);
    }));

  it('dashboards, reports, Excel exports, audit logs', () =>
    flow(async () => {
      const sa = await http.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
      const s = String(Date.now()).slice(-6);
      const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const month = today.slice(0, 7);
      const viewerD = (
        await http.api('POST', '/designations', {
          token: sa,
          body: { name: `Viewer ${s}`, permissionKeys: ['report.view', 'temple.view', 'inventory.view'] },
        })
      ).body;
      const t = (await http.api('POST', '/temples', { token: sa, body: { name: `Report Mandir ${s}` } })).body;
      const T = `/temples/${t.id}`;
      const taEmail = `ta7${s}@demojaintrust.org`;
      await http.api('POST', `${T}/admins`, {
        token: sa,
        body: { email: taEmail, firstName: 'Rep', password: 'TempleAdmin@123' },
      });
      const ta = await http.login(taEmail, 'TempleAdmin@123');
      await http.api('POST', `${T}/staff`, {
        token: ta,
        body: { firstName: 'Viewer', designationId: viewerD.id, phone: `+9166${s}01` },
      });
      const viewer = await http.otpLogin(`+9166${s}01`);
      const members = (await http.api('GET', `${T}/staff`, { token: ta })).body.items;

      // activity
      await http.api('POST', `${T}/attendance/manual`, {
        token: ta,
        body: { templeMemberId: members[0].id, date: today, status: 'PRESENT', note: 'test' },
      });
      const cat = (await http.api('GET', `${T}/inventory/categories`, { token: ta })).body.items[0];
      const item = (
        await http.api('POST', `${T}/inventory/items`, {
          token: ta,
          body: { categoryId: cat.id, name: 'Ghee', unit: 'LITRE', reorderLevel: 10, openingStock: 5 },
        })
      ).body;
      await http.api('POST', `${T}/purchases`, {
        token: ta,
        body: { purchaseDate: today, paymentMode: 'CASH', items: [{ itemId: item.id, quantity: 2, unitPrice: 600 }] },
      });
      const ecat = (await http.api('GET', `${T}/expense-categories`, { token: ta })).body.items[0];
      const exp = (
        await http.api('POST', `${T}/expenses`, {
          token: ta,
          body: { categoryId: ecat.id, amount: 1500, expenseDate: today },
        })
      ).body;
      await http.api('PATCH', `${T}/expenses/${exp.id}/approve`, { token: sa, body: {} });
      await http.api('POST', `${T}/expenses`, {
        token: ta,
        body: { categoryId: ecat.id, amount: 99, expenseDate: today },
      });
      const c = (
        await http.api('POST', `${T}/campaigns`, {
          token: ta,
          body: {
            title: 'Report Campaign',
            story: 'A long enough story for the campaign so the validation passes nicely here.',
            occasion: 'GENERAL',
            goalAmount: 10000,
            startDate: today,
          },
        })
      ).body;
      await http.api('PATCH', `${T}/campaigns/${c.id}/status`, { token: ta, body: { action: 'PUBLISH' } });
      const hall = (await http.api('POST', `${T}/halls`, { token: ta, body: { name: 'Hall A' } })).body;
      const slot = (
        await http.api('POST', `${T}/halls/${hall.id}/slots`, {
          token: ta,
          body: { name: 'Morning', startTime: '08:00', endTime: '13:00' },
        })
      ).body;
      await http.api('POST', `${T}/hall-bookings`, {
        token: ta,
        body: {
          hallId: hall.id,
          slotId: slot.id,
          bookingDate: today,
          occasion: 'OTHER',
          contactName: 'Walk In',
          contactPhone: '9812300000',
        },
      });

      // dashboards
      let r = await http.api('GET', `${T}/dashboard`, { token: ta });
      http.check(
        'temple dashboard (admin: all sections)',
        r.status === 200 &&
          r.body.attendance.present === 1 &&
          r.body.pending.expenses === 1 &&
          r.body.lowStockCount === 1 &&
          r.body.liveCampaigns.length === 1,
        r.body,
      );
      r = await http.api('GET', `${T}/dashboard`, { token: viewer });
      http.check(
        'dashboard sections by permission',
        r.status === 200 &&
          r.body.attendance === undefined &&
          r.body.pending === undefined &&
          r.body.lowStockCount === 1 &&
          r.body.liveCampaigns === undefined,
        r.body,
      );
      r = await http.api('GET', '/org/dashboard', { token: sa });
      const row = r.body.temples?.find((x: any) => x.templeId === t.id);
      http.check(
        'org dashboard',
        r.status === 200 &&
          row &&
          row.staffCount === 1 &&
          row.todayAttendancePercent === 100 &&
          row.pendingApprovals === 1 &&
          row.liveCampaigns === 1 &&
          r.body.totals.temples >= 1,
        r.body,
      );
      r = await http.api('GET', '/org/dashboard', { token: ta });
      http.check('org dashboard is super admin only', r.status === 403, r.body);

      // reports
      r = await http.api('GET', `${T}/reports/attendance?month=${month}`, { token: ta });
      http.check(
        'attendance report',
        r.status === 200 && r.body.rows.length === 1 && r.body.rows[0].P === 1 && r.body.rows[0].templeId === t.id,
        r.body,
      );
      r = await http.api('GET', `${T}/reports/stock`, { token: ta });
      http.check(
        'stock report with last purchase value',
        r.status === 200 &&
          r.body.rows[0].currentQuantity === '7' &&
          r.body.rows[0].lastPurchasePrice === '600.00' &&
          r.body.rows[0].stockValue === '4200.00' &&
          r.body.summary.totalValue === '4200.00',
        r.body,
      );
      r = await http.api('GET', `${T}/reports/stock-movements?from=${today}&to=${today}`, { token: ta });
      http.check(
        'stock movements report',
        r.status === 200 && r.body.rows.length === 2 && r.body.summary.countByType.IN_PURCHASE === 1,
        r.body,
      );
      r = await http.api('GET', `${T}/reports/expenses?groupBy=category`, { token: ta });
      http.check(
        'expenses report approved only by default',
        r.status === 200 &&
          r.body.summary.count === 1 &&
          r.body.summary.total === '1500.00' &&
          r.body.rows[0].total === '1500.00',
        r.body,
      );
      r = await http.api('GET', `${T}/reports/expenses?groupBy=month&status=ALL`, { token: ta });
      http.check(
        'expenses report all statuses by month',
        r.body.summary.count === 2 && r.body.rows[0].group === month,
        r.body,
      );
      r = await http.api('GET', `${T}/reports/campaigns`, { token: ta });
      http.check(
        'campaigns report',
        r.status === 200 && r.body.rows[0].goalAmount === '10000.00' && r.body.rows[0].status === 'LIVE',
        r.body,
      );
      r = await http.api('GET', `${T}/reports/hall-bookings`, { token: ta });
      http.check(
        'hall bookings report',
        r.status === 200 && r.body.rows[0].APPROVED === 1 && r.body.bookings.length === 1,
        r.body,
      );
      for (const name of ['attendance', 'stock', 'stock-movements', 'expenses', 'campaigns', 'hall-bookings']) {
        r = await http.api('GET', `${T}/reports/${name}?format=xlsx`, { token: ta });
        http.check(`${name} xlsx`, r.status === 200, r.status);
      }
      r = await http.api('GET', `${T}/reports/stock`, { token: viewer });
      http.check('viewer can view report', r.status === 200, r.body);
      r = await http.api('GET', `${T}/reports/stock?format=xlsx`, { token: viewer });
      http.check('xlsx without report.export 403', r.status === 403 && r.body.code === 'PERMISSION_DENIED', r.body);
      r = await http.api('GET', `${T}/reports/expenses?groupBy=week`, { token: ta });
      http.check('bad report filter 400', r.status === 400 && r.body.code === 'VALIDATION_FAILED', r.body);

      // org reports
      r = await http.api('GET', '/org/reports/campaigns', { token: sa });
      http.check(
        'org campaigns report with templeId',
        r.status === 200 && r.body.rows.some((x: any) => x.templeId === t.id && x.templeName === t.name),
        r.body,
      );
      r = await http.api('GET', `/org/reports/expenses?groupBy=month&status=ALL&from=${today}`, { token: sa });
      http.check('org expenses report filters', r.status === 200 && r.body.filters.groupBy === 'month', r.body);
      r = await http.api('GET', '/org/reports/stock?format=xlsx', { token: sa });
      http.check('org stock xlsx', r.status === 200, r.status);
      r = await http.api('GET', '/org/reports/nope', { token: sa });
      http.check('unknown org report 400', r.status === 400, r.body);
      r = await http.api('GET', '/org/reports/stock?bogus=1', { token: sa });
      http.check(
        'unknown org report filter 400 VALIDATION_FAILED',
        r.status === 400 && r.body.code === 'VALIDATION_FAILED',
        r.body,
      );

      // audit
      r = await http.api('GET', `/audit-logs?templeId=${t.id}&entityType=Expense`, { token: sa });
      http.check(
        'org audit logs filtered',
        r.status === 200 && r.body.total >= 3 && r.body.items.every((x: any) => x.entityType === 'Expense'),
        r.body,
      );
      r = await http.api('GET', `/audit-logs?action=expense.approved`, { token: sa });
      http.check(
        'audit by action',
        r.body.items.some((x: any) => x.entityId === exp.id && x.actor.role === 'SUPER_ADMIN' && x.ip),
        r.body,
      );
      r = await http.api('GET', `${T}/audit-logs`, { token: ta });
      http.check(
        'temple audit logs',
        r.status === 200 && r.body.total > 5 && r.body.items.every((x: any) => x.templeId === t.id),
        r.body,
      );
      r = await http.api('GET', `${T}/audit-logs`, { token: viewer });
      http.check('temple audit needs audit.view', r.status === 403, r.body);
    }));

  it('no response leaks secret fields', () => {
    expect(http.leaks()).toEqual([]);
  });
});
