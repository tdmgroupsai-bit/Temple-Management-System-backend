import { OrganizationStatus, TempleMemberType, UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../../src/common/decorators/current-user.decorator';
import { ALL_PERMISSION_KEYS } from '../../src/common/permissions/permission-catalog';
import { PermissionService } from '../../src/common/permissions/permission.service';

const ORG = 'org-1';
const TEMPLE = 'temple-1';

interface World {
  temple: { organizationId: string; isActive: boolean; orgStatus: OrganizationStatus } | null;
  user: { isActive: boolean; isDeleted: boolean };
  member: {
    memberType: TempleMemberType;
    isActive: boolean;
    designation?: { isActive: boolean; enabledAt: string[]; keys: string[] };
  } | null;
}

function world(overrides: Partial<World> = {}): World {
  return {
    temple: { organizationId: ORG, isActive: true, orgStatus: OrganizationStatus.ACTIVE },
    user: { isActive: true, isDeleted: false },
    member: null,
    ...overrides,
  };
}

/** A Prisma stand-in that answers exactly the queries PermissionService makes. */
function fakePrisma(w: World) {
  const calls = { templeMember: 0 };
  const prisma = {
    temple: {
      findUnique: async () =>
        w.temple && {
          organizationId: w.temple.organizationId,
          isActive: w.temple.isActive,
          organization: { status: w.temple.orgStatus },
        },
    },
    user: { findUnique: async () => w.user },
    templeMember: {
      findFirst: async ({ where }: { where: any }) => {
        calls.templeMember++;
        const m = w.member;
        if (!m || m.memberType !== where.memberType || !m.isActive) return null;
        if (where.memberType === TempleMemberType.ADMIN) return { id: 'member-1' };
        const d = m.designation;
        if (!d || !d.isActive || !d.enabledAt.includes(where.templeId)) return null;
        return { designation: { permissions: d.keys.map((key) => ({ permission: { key } })) } };
      },
    },
  };
  return { prisma, calls };
}

const actor = (role: UserRole, organizationId: string | null = ORG): AuthenticatedUser => ({
  userId: 'user-1',
  role,
  organizationId,
});

async function effective(w: World, user: AuthenticatedUser): Promise<string[]> {
  const service = new PermissionService(fakePrisma(w).prisma as any);
  return [...(await service.getEffective(user, TEMPLE))].sort();
}

const ALL = [...ALL_PERMISSION_KEYS].sort();
const pujari = { isActive: true, enabledAt: [TEMPLE], keys: ['inventory.view', 'stock.out'] };
const staff = (designation = pujari, isActive = true) => ({
  memberType: TempleMemberType.STAFF,
  isActive,
  designation,
});
const admin = (isActive = true) => ({ memberType: TempleMemberType.ADMIN, isActive });

describe('effective permissions (§6.3)', () => {
  it('PLATFORM_OWNER has all, in any organisation', async () => {
    expect(await effective(world(), actor(UserRole.PLATFORM_OWNER, null))).toEqual(ALL);
  });

  it('SUPER_ADMIN has all for every temple of their organisation', async () => {
    expect(await effective(world(), actor(UserRole.SUPER_ADMIN))).toEqual(ALL);
  });

  it('SUPER_ADMIN of another organisation has none', async () => {
    expect(await effective(world(), actor(UserRole.SUPER_ADMIN, 'org-2'))).toEqual([]);
  });

  it('TEMPLE_ADMIN has all with an active ADMIN membership', async () => {
    expect(await effective(world({ member: admin() }), actor(UserRole.TEMPLE_ADMIN))).toEqual(ALL);
  });

  it('TEMPLE_ADMIN has none without a membership, or with an inactive one', async () => {
    expect(await effective(world(), actor(UserRole.TEMPLE_ADMIN))).toEqual([]);
    expect(await effective(world({ member: admin(false) }), actor(UserRole.TEMPLE_ADMIN))).toEqual([]);
  });

  it('TEMPLE_ADMIN whose membership is only STAFF type has none', async () => {
    expect(await effective(world({ member: staff() }), actor(UserRole.TEMPLE_ADMIN))).toEqual([]);
  });

  it('STAFF has exactly the permissions of their designation', async () => {
    expect(await effective(world({ member: staff() }), actor(UserRole.STAFF))).toEqual(['inventory.view', 'stock.out']);
  });

  it('STAFF has none when the designation is inactive', async () => {
    const member = staff({ ...pujari, isActive: false });
    expect(await effective(world({ member }), actor(UserRole.STAFF))).toEqual([]);
  });

  it('STAFF has none when the designation is not enabled for this temple', async () => {
    const member = staff({ ...pujari, enabledAt: ['temple-2'] });
    expect(await effective(world({ member }), actor(UserRole.STAFF))).toEqual([]);
  });

  it('STAFF has none with an inactive membership or no membership', async () => {
    expect(await effective(world({ member: staff(pujari, false) }), actor(UserRole.STAFF))).toEqual([]);
    expect(await effective(world(), actor(UserRole.STAFF))).toEqual([]);
  });

  it('DEVOTEE has none', async () => {
    expect(await effective(world({ member: staff() }), actor(UserRole.DEVOTEE))).toEqual([]);
  });

  it.each([
    ['inactive user', world({ member: admin(), user: { isActive: false, isDeleted: false } })],
    ['deleted user', world({ member: admin(), user: { isActive: true, isDeleted: true } })],
    [
      'inactive temple',
      world({
        member: admin(),
        temple: { organizationId: ORG, isActive: false, orgStatus: OrganizationStatus.ACTIVE },
      }),
    ],
    [
      'suspended organisation',
      world({
        member: admin(),
        temple: { organizationId: ORG, isActive: true, orgStatus: OrganizationStatus.SUSPENDED },
      }),
    ],
    [
      'archived organisation',
      world({
        member: admin(),
        temple: { organizationId: ORG, isActive: true, orgStatus: OrganizationStatus.ARCHIVED },
      }),
    ],
    ['unknown temple', world({ member: admin(), temple: null })],
  ])('%s → none, for admins and Super Admins alike', async (_name, w) => {
    expect(await effective(w, actor(UserRole.TEMPLE_ADMIN))).toEqual([]);
    expect(await effective(w, actor(UserRole.SUPER_ADMIN))).toEqual([]);
  });

  it('caches per user and temple, and rbac.changed clears the organisation', async () => {
    const w = world({ member: staff() });
    const { prisma, calls } = fakePrisma(w);
    const service = new PermissionService(prisma as any);
    const user = actor(UserRole.STAFF);

    expect([...(await service.getEffective(user, TEMPLE))]).toContain('stock.out');
    w.member!.designation!.keys = ['inventory.view'];
    expect([...(await service.getEffective(user, TEMPLE))]).toContain('stock.out'); // cached
    expect(calls.templeMember).toBe(1);

    service.handleRbacChanged({ organizationId: 'another-org' });
    expect([...(await service.getEffective(user, TEMPLE))]).toContain('stock.out'); // other org: untouched

    service.handleRbacChanged({ organizationId: ORG });
    expect([...(await service.getEffective(user, TEMPLE))]).toEqual(['inventory.view']);
    expect(calls.templeMember).toBe(2);
  });
});
