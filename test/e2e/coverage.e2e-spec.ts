import { INestApplication } from '@nestjs/common';
import { ApiClient, istDate, ORG, Response, startApp } from './helpers';

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201ba6e9a7b0000000049454e44ae426082',
  'hex',
);

/**
 * Exercises the endpoints the §14 scenarios and the module tour do not reach (mostly edits,
 * single-record reads, rejections and removals), on the seeded demo temple.
 */
describe('remaining endpoints on the seeded temple', () => {
  let app: INestApplication;
  let c: ApiClient;
  let owner: string;
  let sa: string;
  let ta: string;
  let munim: string;
  let kosh: string;
  let rahul: string;
  let T: string;
  const TEMPLE_SLUG = 'shri-parshwanath-jain-mandir';
  const PUBLIC = `/public/${ORG}/temples/${TEMPLE_SLUG}`;

  const ok = (r: Response, status = 200) => {
    expect({ status: r.status, body: r.status === status ? undefined : r.body }).toEqual({ status, body: undefined });
    return r.body;
  };

  async function upload(token: string, purpose: string, templeId?: string) {
    const upload = { purpose, templeId, content: PNG, filename: 'photo.png', contentType: 'image/png' };
    return ok(await c.api('POST', '/files', { token, upload }), 201);
  }

  beforeAll(async () => {
    ({ app, client: c } = await startApp());
    owner = await c.login('owner@platform.local', 'Owner@12345');
    sa = await c.login('superadmin@demojaintrust.org', 'SuperAdmin@123');
    ta = await c.login('admin.parshwanath@demojaintrust.org', 'TempleAdmin@123');
    munim = await c.login('munim@demojaintrust.org', 'Staff@1234');
    kosh = await c.login('kosh@demojaintrust.org', 'Staff@1234');
    rahul = await c.otpLogin('+919999900001');
    const temples = ok(await c.api('GET', '/temples?q=Parshwanath', { token: sa })).items;
    T = `/temples/${temples[0].id}`;
  });

  afterAll(async () => {
    c.saveCapture();
    await app.close();
  });

  it('health, logout, platform organisation read and archive', async () => {
    expect(ok(await c.api('GET', '/health'))).toEqual({ ok: true });

    const session = ok(
      await c.api('POST', '/auth/login', { body: { email: 'kosh@demojaintrust.org', password: 'Staff@1234' } }),
    );
    expect(ok(await c.api('POST', '/auth/logout', { body: { refreshToken: session.refreshToken } }))).toEqual({
      success: true,
    });
    expect((await c.api('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).status).toBe(401);

    const org = ok(
      await c.api('POST', '/platform/organizations', {
        token: owner,
        body: {
          name: 'Coverage Trust',
          contactEmail: 'office@coveragetrust.org',
          superAdmin: { email: 'sa@coveragetrust.org', password: 'SuperAdmin@123', firstName: 'Coverage' },
        },
      }),
      201,
    );
    expect(ok(await c.api('GET', `/platform/organizations/${org.id}`, { token: owner })).slug).toBe('coverage-trust');
    expect(ok(await c.api('DELETE', `/platform/organizations/${org.id}`, { token: owner })).status).toBe('ARCHIVED');
  });

  it('organisation profile, super admins, donation categories', async () => {
    const profile = ok(
      await c.api('PATCH', '/org', {
        token: sa,
        body: { legalName: 'Shri Jain Shwetambar Murtipujak Trust', panNumber: 'AAATS1234K' },
      }),
    );
    expect(profile.panNumber).toBe('AAATS1234K');
    const admin = ok(
      await c.api('POST', '/org/super-admins', {
        token: sa,
        body: { email: 'trustee2@demojaintrust.org', password: 'Trustee@2026', firstName: 'Sanjay', lastName: 'Shah' },
      }),
      201,
    );
    expect(admin.role).toBe('SUPER_ADMIN');

    const orgCategories = ok(await c.api('GET', '/org/donation-categories', { token: sa }));
    expect(orgCategories.total).toBeGreaterThanOrEqual(6);
    const edited = ok(
      await c.api('PATCH', `/org/donation-categories/${orgCategories.items[0].id}`, {
        token: sa,
        body: { description: 'General temple fund' },
      }),
    );
    expect(edited.description).toBe('General temple fund');

    const own = ok(await c.api('POST', `${T}/donation-categories`, { token: ta, body: { name: 'Shikhar Fund' } }), 201);
    expect(
      ok(await c.api('PATCH', `${T}/donation-categories/${own.id}`, { token: ta, body: { sortOrder: 9 } })).sortOrder,
    ).toBe(9);
  });

  it('designations: read, edit, reactivate; temple enabled set', async () => {
    const d = ok(
      await c.api('POST', '/designations', {
        token: sa,
        body: { name: 'Coverage Sevak', permissionKeys: ['leave.request'] },
      }),
      201,
    );
    expect(ok(await c.api('GET', `/designations/${d.id}`, { token: sa })).name).toBe('Coverage Sevak');
    const edited = ok(
      await c.api('PATCH', `/designations/${d.id}`, {
        token: sa,
        body: { description: 'Helps with seva', sortOrder: 20 },
      }),
    );
    expect(edited).toMatchObject({ description: 'Helps with seva', sortOrder: 20 });
    expect(ok(await c.api('PATCH', `/designations/${d.id}/deactivate`, { token: sa })).isActive).toBe(false);
    expect(ok(await c.api('PATCH', `/designations/${d.id}/reactivate`, { token: sa })).isActive).toBe(true);

    const enabled = ok(await c.api('GET', `${T}/designations?pageSize=100`, { token: sa })).items.map((x: any) => x.id);
    const after = ok(
      await c.api('PUT', `${T}/designations`, { token: sa, body: { designationIds: [...enabled, d.id] } }),
    );
    expect(after.total).toBe(enabled.length + 1);
  });

  it('temple: read, unpublish, images, admins', async () => {
    expect(ok(await c.api('GET', T, { token: ta })).slug).toBe(TEMPLE_SLUG);
    expect(ok(await c.api('PATCH', `${T}/unpublish`, { token: ta })).isPublished).toBe(false);
    expect((await c.api('GET', PUBLIC)).status).toBe(404);
    expect(ok(await c.api('PATCH', `${T}/publish`, { token: ta })).isPublished).toBe(true);

    const file = await upload(ta, 'TEMPLE_IMAGE', T.split('/')[2]);
    const image = ok(
      await c.api('POST', `${T}/images`, { token: ta, body: { fileId: file.id, caption: 'Shikhar at sunrise' } }),
      201,
    );
    expect(ok(await c.api('GET', PUBLIC)).images).toHaveLength(1);
    expect(ok(await c.api('DELETE', `${T}/images/${image.id}`, { token: ta }))).toEqual({ deleted: true });

    expect(ok(await c.api('GET', `${T}/admins`, { token: ta })).total).toBe(1);
    const second = ok(
      await c.api('POST', `${T}/admins`, {
        token: sa,
        body: { email: 'admin2.parshwanath@demojaintrust.org', firstName: 'Nirmal', password: 'TempleAdmin@123' },
      }),
      201,
    );
    expect(ok(await c.api('DELETE', `${T}/admins/${second.userId}`, { token: sa }))).toEqual({ removed: true });
  });

  it('staff and shift edits, attendance settings, notifications inbox, leave rejection', async () => {
    const member = ok(await c.api('GET', `${T}/staff?q=munim`, { token: ta })).items[0];
    const edited = ok(
      await c.api('PATCH', `${T}/staff/${member.id}`, {
        token: ta,
        body: { emergencyContact: 'Sunita Shah, +919800000099' },
      }),
    );
    expect(edited.emergencyContact).toBe('Sunita Shah, +919800000099');
    const shifts = ok(await c.api('GET', `${T}/shifts`, { token: ta }));
    expect(shifts.total).toBe(2);
    const evening = shifts.items.find((s: any) => s.name === 'Evening');
    expect(
      ok(await c.api('PATCH', `${T}/shifts/${evening.id}`, { token: ta, body: { endTime: '21:30' } })).endTime,
    ).toBe('21:30');
    expect(ok(await c.api('GET', `${T}/attendance/settings`, { token: ta }))).toMatchObject({
      lateAfterMinutes: 15,
      halfDayAfterHours: 4,
    });

    const leave = ok(
      await c.api('POST', `${T}/leaves`, {
        token: munim,
        body: { fromDate: istDate(100), toDate: istDate(101), type: 'CASUAL', reason: 'Family function' },
      }),
      201,
    );
    const inbox = ok(await c.api('GET', '/me/notifications?unread=true', { token: ta }));
    const notice = inbox.items.find((n: any) => n.templateKey === 'leave.requested');
    expect(notice.body).toContain('Rajendra Shah');
    expect(ok(await c.api('PATCH', `/me/notifications/${notice.id}/read`, { token: ta })).readAt).not.toBeNull();
    expect(ok(await c.api('PATCH', '/me/notifications/read-all', { token: ta })).updated).toBeGreaterThanOrEqual(0);
    const rejected = ok(
      await c.api('PATCH', `${T}/leaves/${leave.id}/reject`, { token: ta, body: { reviewNote: 'Paryushan week' } }),
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewNote: 'Paryushan week' });
  });

  it('inventory: categories, item edit, movements, vendors, purchases', async () => {
    const category = ok(
      await c.api('POST', `${T}/inventory/categories`, { token: ta, body: { name: 'Decoration' } }),
      201,
    );
    expect(
      ok(
        await c.api('PATCH', `${T}/inventory/categories/${category.id}`, {
          token: ta,
          body: { name: 'Decoration and Flowers' },
        }),
      ).name,
    ).toBe('Decoration and Flowers');
    const item = ok(await c.api('GET', `${T}/inventory/items?q=Dhoop`, { token: ta })).items[0];
    expect(
      ok(await c.api('PATCH', `${T}/inventory/items/${item.id}`, { token: ta, body: { reorderLevel: 12.5 } }))
        .reorderLevel,
    ).toBe('12.5');
    const movements = ok(await c.api('GET', `${T}/inventory/movements?type=IN_ADJUSTMENT`, { token: ta }));
    expect(movements.items.every((m: any) => m.type === 'IN_ADJUSTMENT')).toBe(true);

    const vendor = ok(
      await c.api('POST', `${T}/vendors`, {
        token: munim,
        body: { name: 'Rajwada Kirana Stores', contactPerson: 'Mohan', phone: '9826011111' },
      }),
      201,
    );
    expect(vendor.phone).toBe('+919826011111');
    expect(ok(await c.api('GET', `${T}/vendors`, { token: munim })).total).toBe(2);
    expect(ok(await c.api('GET', `${T}/vendors/${vendor.id}`, { token: munim })).name).toBe('Rajwada Kirana Stores');
    expect(
      ok(await c.api('PATCH', `${T}/vendors/${vendor.id}`, { token: munim, body: { address: 'Rajwada, Indore' } }))
        .address,
    ).toBe('Rajwada, Indore');

    const purchases = ok(await c.api('GET', `${T}/purchases`, { token: munim }));
    const seeded = purchases.items.find((p: any) => p.billNumber === 'IPB-1001');
    expect(seeded.totalAmount).toBe('9250.00');
    const detail = ok(await c.api('GET', `${T}/purchases/${seeded.id}`, { token: munim }));
    expect(detail.items).toHaveLength(2);
    expect(detail.movements).toHaveLength(2);
  });

  it('assets: list, edit, photos, verification history', async () => {
    const assets = ok(await c.api('GET', `${T}/assets`, { token: ta }));
    expect(assets.total).toBe(2);
    const asset = assets.items[0];
    expect(
      ok(await c.api('PATCH', `${T}/assets/${asset.id}`, { token: ta, body: { location: 'Strong room' } })).location,
    ).toBe('Strong room');
    const file = await upload(ta, 'ASSET_PHOTO', T.split('/')[2]);
    expect(file.isPublic).toBe(false);
    const photo = ok(
      await c.api('POST', `${T}/assets/${asset.id}/photos`, { token: ta, body: { fileId: file.id } }),
      201,
    );
    expect(ok(await c.api('DELETE', `${T}/assets/${asset.id}/photos/${photo.id}`, { token: ta }))).toEqual({
      deleted: true,
    });
    expect(ok(await c.api('GET', `${T}/assets/${asset.id}/verifications`, { token: ta })).items[0].result).toBe(
      'FOUND',
    );
  });

  it('expenses: categories, own edit and delete, rejection', async () => {
    const category = ok(await c.api('POST', `${T}/expense-categories`, { token: ta, body: { name: 'Printing' } }), 201);
    expect(
      ok(
        await c.api('PATCH', `${T}/expense-categories/${category.id}`, {
          token: ta,
          body: { name: 'Printing and Stationery' },
        }),
      ).name,
    ).toBe('Printing and Stationery');
    const body = {
      categoryId: category.id,
      amount: 750,
      expenseDate: istDate(),
      paidTo: 'Jain Printers',
      paymentMode: 'UPI',
    };
    const draft = ok(await c.api('POST', `${T}/expenses`, { token: munim, body }), 201);
    expect(ok(await c.api('GET', `${T}/expenses/${draft.id}`, { token: munim })).paidTo).toBe('Jain Printers');
    expect(ok(await c.api('PATCH', `${T}/expenses/${draft.id}`, { token: munim, body: { amount: 800 } })).amount).toBe(
      '800.00',
    );
    expect(ok(await c.api('DELETE', `${T}/expenses/${draft.id}`, { token: munim }))).toEqual({ deleted: true });

    const second = ok(await c.api('POST', `${T}/expenses`, { token: munim, body }), 201);
    expect((await c.api('PATCH', `${T}/expenses/${second.id}/reject`, { token: kosh, body: {} })).status).toBe(400);
    const rejected = ok(
      await c.api('PATCH', `${T}/expenses/${second.id}/reject`, { token: kosh, body: { reviewNote: 'Bill missing' } }),
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewNote: 'Bill missing' });
  });

  it('events: read, edit, unpublish; registrations; public event pages', async () => {
    const event = ok(await c.api('GET', `${T}/events`, { token: ta })).items.find(
      (e: any) => e.slug === 'paryushan-mahaparva',
    );
    expect(ok(await c.api('GET', `${T}/events/${event.id}`, { token: ta })).title).toBe('Paryushan Mahaparva');
    expect(
      ok(await c.api('PATCH', `${T}/events/${event.id}`, { token: ta, body: { venue: 'Upashray hall' } })).venue,
    ).toBe('Upashray hall');
    expect(ok(await c.api('PATCH', `${T}/events/${event.id}/unpublish`, { token: ta })).isPublished).toBe(false);
    expect((await c.api('GET', `${PUBLIC}/events/paryushan-mahaparva`)).status).toBe(404);
    expect(ok(await c.api('PATCH', `${T}/events/${event.id}/publish`, { token: ta })).isPublished).toBe(true);

    expect(ok(await c.api('GET', `${PUBLIC}/events`)).items.map((e: any) => e.slug)).toContain('paryushan-mahaparva');
    const page = ok(await c.api('GET', `${PUBLIC}/events/paryushan-mahaparva`));
    expect(page.spotsLeft).toBe(500);
    const registration = ok(
      await c.api('POST', `${PUBLIC}/events/paryushan-mahaparva/registrations`, {
        token: rahul,
        body: { name: 'Rahul Jain', phone: '+919999900001', attendees: 3, asVolunteer: true },
      }),
      201,
    );
    const attended = ok(
      await c.api('PATCH', `${T}/events/${event.id}/registrations/${registration.id}`, {
        token: ta,
        body: { status: 'ATTENDED' },
      }),
    );
    expect(attended.status).toBe('ATTENDED');
  });

  it('halls: read, edit, slots; booking rejection and cancellation; public halls', async () => {
    const halls = ok(await c.api('GET', `${T}/halls`, { token: ta })).items;
    const hall = halls.find((h: any) => h.name === 'Community Hall');
    expect(ok(await c.api('GET', `${T}/halls/${hall.id}`, { token: ta })).capacity).toBe(200);
    expect(
      ok(
        await c.api('PATCH', `${T}/halls/${hall.id}`, {
          token: ta,
          body: { description: 'Air-cooled hall with a stage' },
        }),
      ).description,
    ).toBe('Air-cooled hall with a stage');
    const slots = ok(await c.api('GET', `${T}/halls/${hall.id}/slots`, { token: ta })).items;
    const fullDay = slots.find((s: any) => s.name === 'Full Day');
    expect(
      ok(await c.api('PATCH', `${T}/halls/${hall.id}/slots/${fullDay.id}`, { token: ta, body: { endTime: '22:00' } }))
        .endTime,
    ).toBe('22:00');

    const seeded = ok(await c.api('GET', `${T}/hall-bookings?status=PENDING`, { token: ta })).items.find(
      (b: any) => b.contactName === 'Rahul Jain',
    );
    const rejected = ok(
      await c.api('PATCH', `${T}/hall-bookings/${seeded.id}/reject`, {
        token: ta,
        body: { reason: 'Hall under repair that week' },
      }),
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewNote: 'Hall under repair that week' });

    const request = ok(
      await c.api('POST', '/me/hall-bookings', {
        token: rahul,
        body: {
          hallId: hall.id,
          slotId: fullDay.id,
          bookingDate: istDate(50),
          occasion: 'ANNIVERSARY',
          guestCount: 120,
        },
      }),
      201,
    );
    ok(
      await c.api('PATCH', `${T}/hall-bookings/${request.id}/approve`, {
        token: ta,
        body: { note: 'Confirmed on phone' },
      }),
    );
    const cancelled = ok(
      await c.api('PATCH', `${T}/hall-bookings/${request.id}/cancel`, {
        token: ta,
        body: { reason: 'Trust meeting that day' },
      }),
    );
    expect(cancelled.status).toBe('CANCELLED');

    const publicHalls = ok(await c.api('GET', `${PUBLIC}/halls`));
    expect(publicHalls.items.map((h: any) => h.name)).toEqual(['Bhojanshala Dining Hall', 'Community Hall']);
    expect(publicHalls.items[1].suggestedDonation).toBe('5100.00');
  });

  it('campaigns: list, edit, images, volunteers; my campaigns and volunteering; public list', async () => {
    const campaigns = ok(await c.api('GET', `${T}/campaigns?type=TEMPLE`, { token: ta }));
    const live = campaigns.items.find((x: any) => x.slug === 'jirnoddhar-of-shikhar');
    expect(live).toMatchObject({ status: 'LIVE', goalAmount: '1100000.00', pledgedAmount: '83000.00', pledgeCount: 3 });

    const draft = ok(
      await c.api('POST', `${T}/campaigns`, {
        token: ta,
        body: {
          title: 'Bhojanshala kitchen upgrade',
          story:
            'The bhojanshala serves two hundred people every day and its stoves and vessels need replacing this year.',
          occasion: 'GENERAL',
          startDate: istDate(7),
        },
      }),
      201,
    );
    const edited = ok(
      await c.api('PATCH', `${T}/campaigns/${draft.id}`, {
        token: ta,
        body: { goalAmount: 250000, endDate: istDate(60) },
      }),
    );
    expect(edited.goalAmount).toBe('250000.00');
    const file = await upload(ta, 'CAMPAIGN_IMAGE', T.split('/')[2]);
    const image = ok(
      await c.api('POST', `${T}/campaigns/${draft.id}/images`, { token: ta, body: { fileId: file.id } }),
      201,
    );
    expect(ok(await c.api('DELETE', `${T}/campaigns/${draft.id}/images/${image.id}`, { token: ta }))).toEqual({
      deleted: true,
    });

    expect(ok(await c.api('GET', '/me/campaigns', { token: rahul })).items[0].slug).toBe(
      'rahuls-birthday-for-jeev-daya',
    );
    expect(ok(await c.api('GET', '/me/volunteer', { token: rahul })).profile.skills).toContain('Photography');
    ok(
      await c.api('POST', `/me/volunteer/campaigns/${live.id}`, {
        token: rahul,
        body: { roleNote: 'Photography on site' },
      }),
      201,
    );
    expect(ok(await c.api('GET', `${T}/campaigns/${live.id}/volunteers`, { token: ta })).items[0].status).toBe(
      'APPLIED',
    );
    expect(ok(await c.api('POST', `/me/volunteer/campaigns/${live.id}/withdraw`, { token: rahul })).status).toBe(
      'WITHDRAWN',
    );

    const publicList = ok(await c.api('GET', `${PUBLIC}/campaigns?status=LIVE`));
    expect(publicList.items.map((x: any) => x.slug)).toContain('jirnoddhar-of-shikhar');
    expect(publicList.items.every((x: any) => x.status === 'LIVE')).toBe(true);
  });

  it('no response leaks secret fields', () => {
    expect(c.leaks()).toEqual([]);
  });
});
