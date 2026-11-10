import { Prisma } from '@prisma/client';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';

/** 409 when the email or phone already belongs to another account in the organisation. */
export async function assertContactFree(
  client: Prisma.TransactionClient,
  organizationId: string,
  contact: { email?: string | null; phone?: string | null },
  exceptUserId?: string,
): Promise<void> {
  const notSelf = exceptUserId ? { id: { not: exceptUserId } } : {};
  if (contact.email && (await client.user.findFirst({ where: { organizationId, email: contact.email, ...notSelf } }))) {
    throw AppException.conflict(ErrorCode.CONFLICT, 'This email is already used by another account');
  }
  if (contact.phone && (await client.user.findFirst({ where: { organizationId, phone: contact.phone, ...notSelf } }))) {
    throw AppException.conflict(ErrorCode.CONFLICT, 'This phone number is already used by another account');
  }
}
