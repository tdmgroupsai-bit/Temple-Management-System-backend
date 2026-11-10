import { Prisma } from '@prisma/client';

/** The user fields other admins may see (never secrets). */
export const USER_SUMMARY_SELECT = {
  id: true,
  role: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  isActive: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

export function displayName(user: { firstName: string; lastName?: string | null }): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

/** "Rahul J." style public display name (§10.15). */
export function shortDisplayName(user: { firstName: string; lastName?: string | null }): string {
  return user.lastName ? `${user.firstName} ${user.lastName.charAt(0).toUpperCase()}.` : user.firstName;
}
