import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { serializeResponse } from '../../../common/interceptors/decimal-serializer.interceptor';
import { currentRequestContext } from '../../../common/request-context';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { paginate } from '../../../common/utils/pagination';
import { instantRange } from '../../../common/utils/query';
import { TempleAuditLogsQueryDto } from '../dto/audit.dto';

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

/**
 * Fields of a record that only some permissions may see. The audit log stores whole records, so
 * without this, `audit.view` alone would show what the record's own page hides (salaries above all).
 */
const RESTRICTED_FIELDS: Record<string, { fields: string[]; anyOf: string[] }> = {
  TempleMember: {
    fields: ['salaryAmount', 'salaryType', 'emergencyContact', 'idProofType', 'idProofFileId'],
    anyOf: ['staff.manage'],
  },
  Asset: { fields: ['estimatedValue'], anyOf: ['asset.manage', 'report.view'] },
  HallBooking: { fields: ['contactName', 'contactPhone'], anyOf: ['hall.booking.view'] },
  Pledge: { fields: ['name', 'phone', 'email'], anyOf: ['pledge.view'] },
};

function withoutFields(value: unknown, fields: string[]): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const copy: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const field of fields) delete copy[field];
  return copy;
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

  /** Paginated audit log, newest first, with the common filters. */
  async list(scope: Prisma.AuditLogWhereInput, query: TempleAuditLogsQueryDto, permissions?: ReadonlySet<string>) {
    const where: Prisma.AuditLogWhereInput = {
      ...scope,
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.action ? { action: query.action } : {}),
      createdAt: instantRange(query.from, query.to),
    };
    const page = await paginate(
      query,
      (args) =>
        this.prisma.auditLog.findMany({
          where,
          include: {
            actor: { select: { id: true, firstName: true, lastName: true, role: true } },
            temple: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          ...args,
        }),
      () => this.prisma.auditLog.count({ where }),
    );
    // Without `permissions` the caller is the Super Admin, who sees everything.
    if (!permissions) return page;
    return {
      ...page,
      items: page.items.map((row) => {
        const rule = RESTRICTED_FIELDS[row.entityType];
        if (!rule || rule.anyOf.some((key) => permissions.has(key))) return row;
        return { ...row, before: withoutFields(row.before, rule.fields), after: withoutFields(row.after, rule.fields) };
      }),
    };
  }
}
