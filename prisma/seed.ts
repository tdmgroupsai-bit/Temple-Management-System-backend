import { Logger } from '@nestjs/common';
import {
  AssetCategory,
  AttendanceMethod,
  CampaignOccasion,
  CampaignStatus,
  CampaignType,
  FollowSource,
  HallBookingStatus,
  ItemUnit,
  JainSect,
  PaymentMode,
  Prisma,
  PrismaClient,
  StockMovementType,
  SubscriptionPlan,
  TempleMemberType,
  User,
  UserRole,
  VerificationResult,
  VolunteerStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createPresetDesignations } from '../src/common/permissions/designation-presets';
import { PERMISSION_CATALOG, PERMISSION_SCOPE } from '../src/common/permissions/permission-catalog';
import { addDays, toDateOnly, todayStr } from '../src/common/utils/dates';
import { toSlug } from '../src/common/utils/slug';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INVENTORY_CATEGORIES } from '../src/modules/temples/temple-defaults';

/**
 * Demo data (§13). Idempotent: every record is looked up by a natural key first and only created
 * when missing, so running it again changes nothing (and keeps edits made through the API).
 */
const logger = new Logger('Seed');
const BCRYPT_ROUNDS = 10;
const D = (v: number | string) => new Prisma.Decimal(v);

export const SEED_CREDENTIALS = [
  { role: 'PLATFORM_OWNER', login: 'owner@platform.local', secret: 'Owner@12345' },
  { role: 'SUPER_ADMIN', login: 'superadmin@demojaintrust.org', secret: 'SuperAdmin@123' },
  { role: 'TEMPLE_ADMIN (Parshwanath)', login: 'admin.parshwanath@demojaintrust.org', secret: 'TempleAdmin@123' },
  { role: 'TEMPLE_ADMIN (Adinath)', login: 'admin.adinath@demojaintrust.org', secret: 'TempleAdmin@123' },
  { role: 'STAFF Munim Saab', login: 'munim@demojaintrust.org', secret: 'Staff@1234' },
  { role: 'STAFF Bhandari', login: 'bhandari@demojaintrust.org', secret: 'Staff@1234' },
  { role: 'STAFF Koshadhyaksh', login: 'kosh@demojaintrust.org', secret: 'Staff@1234' },
  { role: 'STAFF Mukhya Pujari', login: '+919900000001', secret: 'OTP' },
  { role: 'STAFF Pujari', login: '+919900000002', secret: 'OTP' },
  { role: 'DEVOTEE Rahul Jain', login: '+919999900001', secret: 'OTP' },
];

export async function seed(prisma: PrismaClient): Promise<void> {
  // ---- permissions (same as the boot-time sync) ------------------------------
  for (const p of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label, group: p.group, scope: PERMISSION_SCOPE },
      create: { key: p.key, label: p.label, group: p.group, scope: PERMISSION_SCOPE },
    });
  }

  const hash = (password: string) => bcrypt.hash(password, BCRYPT_ROUNDS);
  async function ensureUser(where: Prisma.UserWhereInput, create: Prisma.UserUncheckedCreateInput): Promise<User> {
    return (await prisma.user.findFirst({ where })) ?? prisma.user.create({ data: create });
  }

  // ---- platform owner, organisation, super admin ----------------------------
  await ensureUser(
    { organizationId: null, email: 'owner@platform.local' },
    {
      role: UserRole.PLATFORM_OWNER,
      email: 'owner@platform.local',
      passwordHash: await hash('Owner@12345'),
      firstName: 'Platform',
      lastName: 'Owner',
    },
  );
  const org = await prisma.organization.upsert({
    where: { slug: 'demo-jain-trust' },
    update: {},
    create: {
      name: 'Shri Jain Shwetambar Trust (Demo)',
      slug: 'demo-jain-trust',
      contactEmail: 'office@demojaintrust.org',
      contactPhone: '+917312345678',
      city: 'Indore',
      state: 'Madhya Pradesh',
      isDemo: true,
      plan: SubscriptionPlan.PRO,
      maxTemples: 10,
      maxStaff: 200,
    },
  });
  const orgId = org.id;
  const superAdmin = await ensureUser(
    { organizationId: orgId, email: 'superadmin@demojaintrust.org' },
    {
      organizationId: orgId,
      role: UserRole.SUPER_ADMIN,
      email: 'superadmin@demojaintrust.org',
      passwordHash: await hash('SuperAdmin@123'),
      firstName: 'Trust',
      lastName: 'Adhyaksh',
    },
  );

  // ---- designations (8 presets) ---------------------------------------------
  const designations = await createPresetDesignations(prisma, orgId);

  // ---- org donation categories ----------------------------------------------
  const categoryNames = [
    'Sadharan (General)',
    'Jirnoddhar (Renovation)',
    'Bhojanshala',
    'Jeev Daya',
    'Pooja and Abhishek',
    'Sadhu-Sadhvi Vaiyavacch',
  ];
  const categories = new Map<string, string>();
  for (const [index, name] of categoryNames.entries()) {
    const row =
      (await prisma.donationCategory.findFirst({ where: { organizationId: orgId, templeId: null, name } })) ??
      (await prisma.donationCategory.create({ data: { organizationId: orgId, name, sortOrder: index + 1 } }));
    categories.set(name, row.id);
  }

  // ---- temples ---------------------------------------------------------------
  async function ensureTemple(
    data: Omit<Prisma.TempleUncheckedCreateInput, 'organizationId' | 'slug'> & { name: string },
  ) {
    const slug = toSlug(data.name);
    const existing = await prisma.temple.findUnique({
      where: { organizationId_slug: { organizationId: orgId, slug } },
    });
    if (existing) return existing;
    return prisma.temple.create({
      data: {
        ...data,
        organizationId: orgId,
        slug,
        attendanceSetting: { create: {} },
        designations: { create: [...designations.values()].map((designationId) => ({ designationId })) },
        inventoryCategories: { create: DEFAULT_INVENTORY_CATEGORIES.map((name) => ({ name })) },
        expenseCategories: { create: DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name })) },
      },
    });
  }
  const t1 = await ensureTemple({
    name: 'Shri Parshwanath Jain Mandir',
    sect: JainSect.SHWETAMBAR,
    mulnayakBhagwan: 'Bhagwan Parshwanath',
    description: 'A historic Shwetambar temple in the heart of Indore with a carved marble shikhar.',
    trustName: 'Shri Jain Shwetambar Trust',
    addressLine: 'Itwaria Bazar',
    city: 'Indore',
    state: 'Madhya Pradesh',
    pincode: '452002',
    latitude: 22.7196,
    longitude: 75.8577,
    mapUrl: 'https://maps.google.com/?q=22.7196,75.8577',
    phone: '+917312345601',
    darshanTimings: [
      { label: 'Morning darshan', from: '05:30', to: '12:00' },
      { label: 'Evening darshan', from: '16:00', to: '21:00' },
    ],
    isPublished: true,
  });
  const t2 = await ensureTemple({
    name: 'Shri Adinath Digambar Jain Mandir',
    sect: JainSect.DIGAMBAR,
    mulnayakBhagwan: 'Bhagwan Adinath',
    description: 'A peaceful Digambar temple near Rajwada.',
    city: 'Indore',
    state: 'Madhya Pradesh',
    pincode: '452004',
    darshanTimings: [{ label: 'Darshan', from: '06:00', to: '20:00' }],
    isPublished: true,
  });

  // ---- temple admins ---------------------------------------------------------
  async function ensureMember(
    templeId: string,
    userId: string,
    data: Partial<Prisma.TempleMemberUncheckedCreateInput>,
  ) {
    return prisma.templeMember.upsert({
      where: { templeId_userId: { templeId, userId } },
      update: {},
      create: { organizationId: orgId, templeId, userId, memberType: TempleMemberType.STAFF, ...data },
    });
  }
  for (const [temple, email, firstName] of [
    [t1, 'admin.parshwanath@demojaintrust.org', 'Ashok'],
    [t2, 'admin.adinath@demojaintrust.org', 'Prakash'],
  ] as const) {
    const admin = await ensureUser(
      { organizationId: orgId, email },
      {
        organizationId: orgId,
        role: UserRole.TEMPLE_ADMIN,
        email,
        passwordHash: await hash('TempleAdmin@123'),
        firstName,
        lastName: 'Jain',
        createdById: superAdmin.id,
      },
    );
    await ensureMember(temple.id, admin.id, { memberType: TempleMemberType.ADMIN });
  }

  // ---- shifts ------------------------------------------------------------------
  const shifts = new Map<string, string>();
  for (const temple of [t1, t2]) {
    for (const [name, startTime, endTime] of [
      ['Morning', '05:30', '12:30'],
      ['Evening', '16:00', '21:00'],
    ]) {
      const shift = await prisma.shift.upsert({
        where: { templeId_name: { templeId: temple.id, name } },
        update: {},
        create: { templeId: temple.id, name, startTime, endTime },
      });
      shifts.set(`${temple.id}:${name}`, shift.id);
    }
  }
  const morning = shifts.get(`${t1.id}:Morning`)!;

  // ---- staff (temple 1) --------------------------------------------------------
  const staffSpecs = [
    {
      designation: 'Munim Saab',
      firstName: 'Rajendra',
      lastName: 'Shah',
      email: 'munim@demojaintrust.org',
      code: 'EMP-001',
    },
    { designation: 'Mukhya Pujari', firstName: 'Suresh', lastName: 'Sharma', phone: '+919900000001', code: 'EMP-002' },
    { designation: 'Pujari', firstName: 'Mahesh', lastName: 'Joshi', phone: '+919900000002', code: 'EMP-003' },
    {
      designation: 'Bhandari',
      firstName: 'Dinesh',
      lastName: 'Jain',
      email: 'bhandari@demojaintrust.org',
      code: 'EMP-004',
    },
    {
      designation: 'Koshadhyaksh',
      firstName: 'Vimal',
      lastName: 'Kothari',
      email: 'kosh@demojaintrust.org',
      code: 'EMP-005',
    },
  ];
  const staffUsers = new Map<string, User>();
  const staffMembers = new Map<string, string>();
  for (const spec of staffSpecs) {
    const where = spec.email
      ? { organizationId: orgId, email: spec.email }
      : { organizationId: orgId, phone: spec.phone };
    const user = await ensureUser(where, {
      organizationId: orgId,
      role: UserRole.STAFF,
      email: spec.email,
      phone: spec.phone,
      phoneVerified: !!spec.phone,
      passwordHash: spec.email ? await hash('Staff@1234') : undefined,
      firstName: spec.firstName,
      lastName: spec.lastName,
      createdById: superAdmin.id,
    });
    const member = await ensureMember(t1.id, user.id, {
      designationId: designations.get(spec.designation),
      employeeCode: spec.code,
      joinedOn: toDateOnly('2024-04-01'),
      salaryType: 'MONTHLY',
      salaryAmount: D(15000),
      defaultShiftId: morning,
    });
    staffUsers.set(spec.designation, user);
    staffMembers.set(spec.designation, member.id);
  }

  // ---- inventory, vendor, purchase (temple 1) --------------------------------
  const invCategories = new Map(
    (await prisma.inventoryCategory.findMany({ where: { templeId: t1.id } })).map((c) => [c.name, c.id]),
  );
  const bhandari = staffUsers.get('Bhandari')!;
  const items = new Map<string, string>();
  for (const spec of [
    { name: 'Kesar', unit: ItemUnit.GRAM, reorder: 50, opening: 100, category: 'Pooja Samagri' },
    { name: 'Chandan', unit: ItemUnit.GRAM, reorder: null, opening: 500, category: 'Pooja Samagri' },
    { name: 'Ghee', unit: ItemUnit.LITRE, reorder: 10, opening: 8, category: 'Bhojanshala Ration' },
    { name: 'Dhoop', unit: ItemUnit.PACKET, reorder: null, opening: 40, category: 'Pooja Samagri' },
    { name: 'Chawal', unit: ItemUnit.KG, reorder: 25, opening: 100, category: 'Bhojanshala Ration' },
  ]) {
    let item = await prisma.inventoryItem.findUnique({
      where: { templeId_name: { templeId: t1.id, name: spec.name } },
    });
    if (!item) {
      item = await prisma.inventoryItem.create({
        data: {
          organizationId: orgId,
          templeId: t1.id,
          categoryId: invCategories.get(spec.category)!,
          name: spec.name,
          unit: spec.unit,
          reorderLevel: spec.reorder !== null ? D(spec.reorder) : null,
          currentQuantity: D(spec.opening),
          movements: {
            create: {
              organizationId: orgId,
              templeId: t1.id,
              type: StockMovementType.IN_ADJUSTMENT,
              quantity: D(spec.opening),
              balanceAfter: D(spec.opening),
              note: 'Opening stock',
              performedById: bhandari.id,
            },
          },
        },
      });
    }
    items.set(spec.name, item.id);
  }
  const vendor = await prisma.vendor.upsert({
    where: { templeId_name: { templeId: t1.id, name: 'Indore Pooja Bhandar' } },
    update: {},
    create: {
      templeId: t1.id,
      name: 'Indore Pooja Bhandar',
      contactPerson: 'Suresh Agrawal',
      phone: '+919826000000',
      gstNumber: '23ABCDE1234F1Z5',
    },
  });
  if (!(await prisma.purchase.findFirst({ where: { templeId: t1.id, billNumber: 'IPB-1001' } }))) {
    const lines = [
      { itemId: items.get('Kesar')!, quantity: D(20), unitPrice: D(300) },
      { itemId: items.get('Ghee')!, quantity: D(5), unitPrice: D(650) },
    ].map((l) => ({ ...l, amount: l.quantity.times(l.unitPrice) }));
    await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: {
          organizationId: orgId,
          templeId: t1.id,
          vendorId: vendor.id,
          purchaseDate: toDateOnly(addDays(todayStr(), -3)),
          billNumber: 'IPB-1001',
          paymentMode: PaymentMode.UPI,
          totalAmount: lines.reduce((s, l) => s.plus(l.amount), D(0)),
          createdById: bhandari.id,
          items: { create: lines },
        },
      });
      for (const line of lines) {
        const item = await tx.inventoryItem.update({
          where: { id: line.itemId },
          data: { currentQuantity: { increment: line.quantity } },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: orgId,
            templeId: t1.id,
            itemId: line.itemId,
            type: StockMovementType.IN_PURCHASE,
            quantity: line.quantity,
            balanceAfter: item.currentQuantity,
            purchaseId: purchase.id,
            note: 'Bill IPB-1001',
            performedById: bhandari.id,
          },
        });
      }
    });
  }

  // ---- assets ------------------------------------------------------------------
  for (const spec of [
    {
      code: 'AST-0001',
      name: 'Silver chhatra',
      category: AssetCategory.SILVER,
      weight: 1250.5,
      value: 125000,
      location: 'Garbhagriha',
    },
    {
      code: 'AST-0002',
      name: 'Brass deepak set',
      category: AssetCategory.BRASS_COPPER,
      weight: 3400,
      value: 18000,
      location: 'Rang mandap',
    },
  ]) {
    if (await prisma.asset.findUnique({ where: { templeId_assetCode: { templeId: t1.id, assetCode: spec.code } } }))
      continue;
    await prisma.asset.create({
      data: {
        organizationId: orgId,
        templeId: t1.id,
        assetCode: spec.code,
        name: spec.name,
        category: spec.category,
        weightGrams: D(spec.weight),
        estimatedValue: D(spec.value),
        location: spec.location,
        custodianMemberId: staffMembers.get('Bhandari'),
        verifications: {
          create: { result: VerificationResult.FOUND, note: 'Annual verification', verifiedById: superAdmin.id },
        },
      },
    });
  }

  // ---- halls -----------------------------------------------------------------
  async function ensureHall(
    name: string,
    capacity: number,
    suggested: number | null,
    slots: [string, string, string][],
  ) {
    const hall = await prisma.hall.upsert({
      where: { templeId_name: { templeId: t1.id, name } },
      update: {},
      create: {
        templeId: t1.id,
        name,
        capacity,
        suggestedDonation: suggested !== null ? D(suggested) : null,
        amenities: ['Fans', 'Drinking water'],
      },
    });
    const slotIds = new Map<string, string>();
    for (const [slotName, startTime, endTime] of slots) {
      const slot = await prisma.hallSlot.upsert({
        where: { hallId_name: { hallId: hall.id, name: slotName } },
        update: {},
        create: { hallId: hall.id, name: slotName, startTime, endTime },
      });
      slotIds.set(slotName, slot.id);
    }
    return { hall, slotIds };
  }
  const community = await ensureHall('Community Hall', 200, 5100, [
    ['Morning', '08:00', '13:00'],
    ['Evening', '16:00', '21:00'],
    ['Full Day', '08:00', '21:00'],
  ]);
  await ensureHall('Bhojanshala Dining Hall', 120, null, [
    ['Lunch', '11:00', '15:00'],
    ['Dinner', '18:00', '22:00'],
  ]);

  // ---- event -----------------------------------------------------------------
  const nextYear = Number(todayStr().slice(0, 4)) + 1;
  await prisma.event.upsert({
    where: { templeId_slug: { templeId: t1.id, slug: 'paryushan-mahaparva' } },
    update: {},
    create: {
      organizationId: orgId,
      templeId: t1.id,
      title: 'Paryushan Mahaparva',
      slug: 'paryushan-mahaparva',
      description: 'Eight days of pratikraman, pravachan and tapasya. Everyone is welcome.',
      startsAt: new Date(`${nextYear}-08-28T00:30:00.000Z`),
      endsAt: new Date(`${nextYear}-09-04T15:30:00.000Z`),
      venue: 'Main mandap',
      registrationEnabled: true,
      maxRegistrations: 500,
      isPublished: true,
      createdById: superAdmin.id,
    },
  });

  // ---- devotee Rahul -----------------------------------------------------------
  const rahul = await ensureUser(
    { organizationId: orgId, phone: '+919999900001' },
    {
      organizationId: orgId,
      role: UserRole.DEVOTEE,
      phone: '+919999900001',
      phoneVerified: true,
      firstName: 'Rahul',
      lastName: 'Jain',
    },
  );
  await prisma.devoteeProfile.upsert({
    where: { userId: rahul.id },
    update: {},
    create: {
      userId: rahul.id,
      city: 'Indore',
      preferredLanguage: 'hi',
      whatsappOptIn: true,
      termsAcceptedAt: new Date(),
    },
  });
  await prisma.templeFollow.upsert({
    where: { userId_templeId: { userId: rahul.id, templeId: t1.id } },
    update: {},
    create: { userId: rahul.id, templeId: t1.id, source: FollowSource.FOLLOWED },
  });
  await prisma.volunteerProfile.upsert({
    where: { userId: rahul.id },
    update: {},
    create: { userId: rahul.id, skills: ['Photography', 'Crowd management'], availability: 'Weekends' },
  });
  await prisma.templeVolunteer.upsert({
    where: { templeId_volunteerProfileId: { templeId: t1.id, volunteerProfileId: rahul.id } },
    update: {},
    create: { templeId: t1.id, volunteerProfileId: rahul.id, status: VolunteerStatus.ACTIVE, joinedAt: new Date() },
  });

  // ---- campaigns + pledges -----------------------------------------------------
  const story =
    'Our 150-year-old shikhar needs restoration before the monsoon. The carved stone has cracked in several places and water now seeps into the garbhagriha. Your support will restore it for the next generations.';
  let templeCampaign = await prisma.campaign.findUnique({
    where: { templeId_slug: { templeId: t1.id, slug: 'jirnoddhar-of-shikhar' } },
  });
  if (!templeCampaign) {
    const pledges = [
      { name: 'Sunita Shah', phone: '+919812345678', amount: 51000, isAnonymous: false, message: 'Anumodana' },
      { name: 'Mehta Parivar', phone: '+919812345679', amount: 21000, isAnonymous: false, message: null },
      { name: 'A devotee', phone: '+919812345680', amount: 11000, isAnonymous: true, message: 'Jai Jinendra' },
    ];
    templeCampaign = await prisma.campaign.create({
      data: {
        organizationId: orgId,
        templeId: t1.id,
        type: CampaignType.TEMPLE,
        occasion: CampaignOccasion.GENERAL,
        title: 'Jirnoddhar of Shikhar',
        slug: 'jirnoddhar-of-shikhar',
        story,
        categoryId: categories.get('Jirnoddhar (Renovation)'),
        goalAmount: D(1100000),
        suggestedAmounts: [1100, 5100, 11000, 21000, 51000],
        startDate: toDateOnly(addDays(todayStr(), -10)),
        endDate: toDateOnly(addDays(todayStr(), 80)),
        status: CampaignStatus.LIVE,
        isFeatured: true,
        createdById: superAdmin.id,
        pledgedAmount: D(pledges.reduce((s, p) => s + p.amount, 0)),
        pledgeCount: pledges.length,
        statusHistory: {
          create: [
            { toStatus: CampaignStatus.DRAFT, changedById: superAdmin.id, note: 'Created' },
            { fromStatus: CampaignStatus.DRAFT, toStatus: CampaignStatus.LIVE, changedById: superAdmin.id },
          ],
        },
        pledges: {
          create: pledges.map((p) => ({
            organizationId: orgId,
            templeId: t1.id,
            name: p.name,
            phone: p.phone,
            amount: D(p.amount),
            isAnonymous: p.isAnonymous,
            message: p.message,
          })),
        },
      },
    });
  }
  if (
    !(await prisma.campaign.findUnique({
      where: { templeId_slug: { templeId: t1.id, slug: 'rahuls-birthday-for-jeev-daya' } },
    }))
  ) {
    await prisma.campaign.create({
      data: {
        organizationId: orgId,
        templeId: t1.id,
        type: CampaignType.PERSONAL,
        occasion: CampaignOccasion.BIRTHDAY,
        title: "Rahul's birthday for Jeev Daya",
        slug: 'rahuls-birthday-for-jeev-daya',
        story:
          'For my birthday this year I want to feed birds and animals at the panjrapole. Please join me in this act of compassion.',
        categoryId: categories.get('Jeev Daya'),
        goalAmount: D(51000),
        suggestedAmounts: [501, 1100, 2100],
        startDate: toDateOnly(addDays(todayStr(), 5)),
        endDate: toDateOnly(addDays(todayStr(), 35)),
        status: CampaignStatus.PENDING_APPROVAL,
        createdById: rahul.id,
        statusHistory: {
          create: { toStatus: CampaignStatus.PENDING_APPROVAL, changedById: rahul.id, note: 'Submitted' },
        },
      },
    });
  }

  // ---- hall booking request ------------------------------------------------------
  const evening = community.slotIds.get('Evening')!;
  if (!(await prisma.hallBooking.findFirst({ where: { requestedById: rahul.id, hallId: community.hall.id } }))) {
    await prisma.hallBooking.create({
      data: {
        organizationId: orgId,
        templeId: t1.id,
        hallId: community.hall.id,
        slotId: evening,
        bookingDate: toDateOnly(addDays(todayStr(), 30)),
        occasion: CampaignOccasion.BIRTHDAY,
        purpose: 'Birthday swamivatsalya',
        guestCount: 150,
        requestedById: rahul.id,
        contactName: 'Rahul Jain',
        contactPhone: '+919999900001',
        offeredDonationAmount: D(5100),
        status: HallBookingStatus.PENDING,
      },
    });
  }

  // ---- one manual attendance record so dashboards are not empty -------------------
  await prisma.attendanceRecord.upsert({
    where: {
      templeMemberId_date: {
        templeMemberId: staffMembers.get('Munim Saab')!,
        date: toDateOnly(addDays(todayStr(), -1)),
      },
    },
    update: {},
    create: {
      organizationId: orgId,
      templeId: t1.id,
      templeMemberId: staffMembers.get('Munim Saab')!,
      date: toDateOnly(addDays(todayStr(), -1)),
      status: 'PRESENT',
      method: AttendanceMethod.MANUAL,
      markedById: superAdmin.id,
      note: 'Seed data',
    },
  });
}

async function main() {
  // The demo data comes with published passwords. On a live server it is loaded only on purpose.
  if (process.env.NODE_ENV === 'production' && process.env.SEED_DEMO !== 'true') {
    logger.error('Refusing to load demo data with NODE_ENV=production (its passwords are public).');
    logger.error('To do it anyway set SEED_DEMO=true, then change every password straight away.');
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaClient();
  try {
    await seed(prisma);
    logger.log('Seed complete. Demo organisation slug: demo-jain-trust');
    logger.log('Credentials (OTP logins: request a code; with OTP_DEV_MODE=true it is returned as devCode):');
    for (const c of SEED_CREDENTIALS) logger.log(`  ${c.role.padEnd(28)} ${c.login.padEnd(38)} ${c.secret}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    logger.error(error);
    process.exitCode = 1;
  });
}
