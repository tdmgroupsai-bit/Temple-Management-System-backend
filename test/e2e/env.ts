import * as os from 'os';
import * as path from 'path';

/**
 * E2E environment (runs before every e2e file and in the global setup). The tests always use
 * TEST_DATABASE_URL (default: the local jain_temple_test database on port 5432), never DATABASE_URL.
 */
export function applyE2eEnv(): void {
  try {
    process.loadEnvFile();
  } catch {
    // no .env: defaults below
  }
  const testDb =
    process.env.TEST_DATABASE_URL ??
    'postgresql://jain_temple:jain_temple@localhost:5432/jain_temple_test?schema=public';
  // The tests sign the platform owner in through the normal login, which needs no owner key.
  delete process.env.PLATFORM_OWNER_LOGIN_KEY;
  Object.assign(process.env, {
    DATABASE_URL: testDb,
    NODE_ENV: 'test',
    THROTTLE_DISABLED: 'true',
    OTP_DEV_MODE: 'true',
    JWT_ACCESS_SECRET: 'e2e-secret',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    STORAGE_DRIVER: 'local',
    UPLOAD_DIR: path.join(os.tmpdir(), 'jain-temple-e2e-uploads'),
    SMS_PROVIDER: 'log',
    SMTP_HOST: '',
    WHATSAPP_PHONE_NUMBER_ID: '',
    WHATSAPP_ACCESS_TOKEN: '',
    PUBLIC_WEB_BASE_URL: 'http://localhost:5173',
  });
}

applyE2eEnv();
