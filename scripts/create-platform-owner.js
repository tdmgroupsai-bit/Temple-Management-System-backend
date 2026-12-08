/* eslint-disable */
/**
 * Creates the first PLATFORM_OWNER account on a fresh production database. That account then
 * creates organisations (and their Super Admins) from the app.
 * The demo seed refuses to run in production because its passwords are public, so use this instead.
 *
 * Inside the running container:
 *   docker compose --env-file .env.production -f docker-compose.prod.yml exec api node scripts/create-platform-owner.js you@example.com "First" "Last"
 *
 * A random password is generated and printed once. Log in and change it straight away.
 * Set OWNER_PASSWORD to choose the password yourself (at least 12 characters).
 * If an active platform owner with this email already exists, nothing is changed.
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const BCRYPT_ROUNDS = 10; // same as src/modules/auth/services/auth.service.ts

async function main() {
  const [rawEmail, firstName = 'Platform', lastName = 'Owner'] = process.argv.slice(2);
  const email = (rawEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: node scripts/create-platform-owner.js <email> [firstName] [lastName]');
    process.exit(1);
  }

  const password = process.env.OWNER_PASSWORD || crypto.randomBytes(15).toString('base64url');
  if (password.length < 12) {
    console.error('OWNER_PASSWORD must be at least 12 characters.');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findFirst({
      where: { organizationId: null, email, role: 'PLATFORM_OWNER', isDeleted: false },
    });
    if (existing) {
      console.log(`A platform owner with email ${email} already exists. Nothing changed.`);
      return;
    }
    await prisma.user.create({
      data: {
        role: 'PLATFORM_OWNER',
        organizationId: null,
        email,
        firstName,
        lastName,
        passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
      },
    });
    console.log(`Platform owner created: ${email}`);
    if (!process.env.OWNER_PASSWORD) {
      console.log(`Temporary password (shown once): ${password}`);
      console.log('Log in and change it now.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
