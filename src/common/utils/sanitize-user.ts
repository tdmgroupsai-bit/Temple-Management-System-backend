import { User } from '@prisma/client';

/** Fields that must never leave the server. */
const SECRET_USER_FIELDS = ['passwordHash', 'tokenVersion'] as const;

export type SafeUser = Omit<User, (typeof SECRET_USER_FIELDS)[number]>;

/** The one place a User row is turned into something safe to return. */
export function sanitizeUser<T extends Partial<User>>(user: T): Omit<T, (typeof SECRET_USER_FIELDS)[number]> {
  const copy: Record<string, unknown> = { ...user };
  for (const field of SECRET_USER_FIELDS) delete copy[field];
  return copy as Omit<T, (typeof SECRET_USER_FIELDS)[number]>;
}
