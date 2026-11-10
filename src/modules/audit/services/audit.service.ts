import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { serializeResponse } from '../../../common/interceptors/decimal-serializer.interceptor';
import { currentRequestContext } from '../../../common/request-context';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';

export interface AuditEntry {
  /** `entity.verb` in snake case, e.g. "designation.permissions_updated" (§11.12). */
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  actor?: AuthenticatedUser | null;
  organizationId?: string | null;
  templeId?: string | null;
}

/** JSON-safe copy for before/after: Decimals as strings, dates ISO, secrets removed. */
function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return serializeResponse(value) as Prisma.InputJsonValue;
}

/** Writes the single audit trail (§11.12). Pass `tx` to write inside the caller's transaction. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: toJson(entry.before),
        after: toJson(entry.after),
        actorId: entry.actor?.userId ?? null,
        organizationId: entry.organizationId ?? entry.actor?.organizationId ?? null,
        templeId: entry.templeId ?? null,
        ip: currentRequestContext()?.ip ?? null,
      },
    });
  }
}
