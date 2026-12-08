import { ThrottlerModuleOptions } from '@nestjs/throttler';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Global limit: 100 requests per minute per IP (§12.1). In-memory store (single instance). */
export const throttlerOptions: ThrottlerModuleOptions = {
  throttlers: [{ name: 'default', ttl: MINUTE, limit: 100 }],
  errorMessage: 'Too many requests; please try again later',
  // e2e tests and load tests can switch throttling off. Never in production: there the switch is
  // ignored (and main.ts refuses to start with it set).
  skipIf: () => process.env.THROTTLE_DISABLED === 'true' && process.env.NODE_ENV !== 'production',
};

/** Stricter per-route limits, used with @Throttle(). */
export const THROTTLE = {
  /** Same as the global limit; used to opt one route out of a stricter controller-wide limit. */
  general: { default: { limit: 100, ttl: MINUTE } },
  /** /auth/login, /auth/refresh, /auth/otp/verify… */
  auth: { default: { limit: 20, ttl: MINUTE } },
  /** /auth/otp/request: 10 per IP per hour (§9). */
  otpRequest: { default: { limit: 10, ttl: HOUR } },
  /** Public website writes (event registrations). */
  publicWrite: { default: { limit: 10, ttl: MINUTE } },
  /** File uploads: 20 per minute per IP. */
  upload: { default: { limit: 20, ttl: MINUTE } },
  /** Public pledges: 5 per hour per IP (§11.5). */
  pledge: { default: { limit: 5, ttl: HOUR } },
};
