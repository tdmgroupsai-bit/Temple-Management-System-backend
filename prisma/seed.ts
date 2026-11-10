import { Logger } from '@nestjs/common';
import { PrismaClient, SubscriptionPlan, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

// Interim seed (Stage 1): platform owner, demo organisation and its Super Admin.
const prisma = new PrismaClient();
const logger = new Logger('Seed');
const SALT_ROUNDS = 10;

async function upsertUser(data: {
  organizationId: string | null;
  role: UserRole;
  email: string;
  password: string;
  firstName: string;
  lastName?: string;
}) {
  const existing = await prisma.user.findFirst({ where: { organizationId: data.organizationId, email: data.email } });
  const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
  const fields = {
    role: data.role,
    passwordHash,
    firstName: data.firstName,
    lastName: data.lastName,
    isActive: true,
    isDeleted: false,
  };
  if (existing) return prisma.user.update({ where: { id: existing.id }, data: fields });
  return prisma.user.create({ data: { ...fields, organizationId: data.organizationId, email: data.email } });
}

async function main() {
  await upsertUser({
    organizationId: null,
    role: UserRole.PLATFORM_OWNER,
    email: 'owner@platform.local',
    password: 'Owner@12345',
    firstName: 'Platform',
    lastName: 'Owner',
  });

  const organization = await prisma.organization.upsert({
    where: { slug: 'demo-jain-trust' },
    update: {},
    create: {
      name: 'Shri Jain Shwetambar Trust (Demo)',
      slug: 'demo-jain-trust',
      contactEmail: 'office@demojaintrust.org',
      isDemo: true,
      plan: SubscriptionPlan.PRO,
      maxTemples: 10,
      maxStaff: 200,
    },
  });

  await upsertUser({
    organizationId: organization.id,
    role: UserRole.SUPER_ADMIN,
    email: 'superadmin@demojaintrust.org',
    password: 'SuperAdmin@123',
    firstName: 'Trust',
    lastName: 'Admin',
  });

  logger.log('Seed complete. Credentials:');
  logger.log('  PLATFORM_OWNER  owner@platform.local / Owner@12345');
  logger.log('  SUPER_ADMIN     superadmin@demojaintrust.org / SuperAdmin@123 (org slug demo-jain-trust)');
}

main()
  .catch((error) => {
    logger.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
