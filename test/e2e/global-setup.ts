import { execSync } from 'child_process';
import { PrismaClient } from '@prisma/client';
import { seed } from '../../prisma/seed';
import { applyE2eEnv } from './env';

/** Once per e2e run: rebuild the test database from the migrations and load the §13 seed. */
export default async function globalSetup(): Promise<void> {
  applyE2eEnv();
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'pipe', env: process.env });
  const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
  try {
    await seed(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
