/* eslint-disable */
/**
 * Makes sure the platform owner account exists. Runs on every API container start (see
 * scripts/docker-entrypoint.sh), after the migrations.
 *
 * - The email is fixed here in the code (PLATFORM_OWNER_EMAIL below).
 * - The password is never in the code: it comes from PLATFORM_OWNER_PASSWORD in .env.production
 *   on the server (at least 12 characters).
 * - Only creates the account when it is missing. An existing account, and its password (for example
 *   one changed later in the app), is never touched. Once the account exists, PLATFORM_OWNER_PASSWORD
 *   can be removed from .env.production.
 * - Never stops the server from starting: problems are only logged.
 *
 * By hand:  node scripts/bootstrap-platform-owner.js
 */
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

// The platform owner's login email. Change it here (or set PLATFORM_OWNER_EMAIL on the server).
const PLATFORM_OWNER_EMAIL = 'tdmgroupsai@gmail.com';
const FIRST_NAME = 'Platform';
const LAST_NAME = 'Owner';
const BCRYPT_ROUNDS = 10; // same as src/modules/auth/services/auth.service.ts

const log = (msg) => console.log(`[platform-owner] ${msg}`);

async function main() {
  const email = (process.env.PLATFORM_OWNER_EMAIL || PLATFORM_OWNER_EMAIL).trim().toLowerCase();
  const password = process.env.PLATFORM_OWNER_PASSWORD || '';

  if (email.startsWith('change_me') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    log(`Skipped: set a real email in scripts/bootstrap-platform-owner.js (now "${email}").`);
    return;
  }

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findFirst({
      where: { organizationId: null, email, role: 'PLATFORM_OWNER', isDeleted: false },
    });
    if (existing) {
      log(`${email} already exists. Nothing changed.`);
      return;
    }
    if (password.length < 12) {
      log(`Not created: set PLATFORM_OWNER_PASSWORD (at least 12 characters) in .env.production, then restart.`);
      return;
    }
    await prisma.user.create({
      data: {
        role: 'PLATFORM_OWNER',
        organizationId: null,
        email,
        firstName: FIRST_NAME,
        lastName: LAST_NAME,
        passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
      },
    });
    log(`Created ${email}. Sign in with the password from PLATFORM_OWNER_PASSWORD.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  log(`Failed (the API starts anyway): ${err && err.message ? err.message : err}`);
});
