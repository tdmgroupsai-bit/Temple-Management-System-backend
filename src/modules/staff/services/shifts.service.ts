import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import { CreateShiftDto, UpdateShiftDto } from '../dto/staff.dto';

/** Work shifts per temple ("HH:mm", temple local time). */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.shift.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A shift with this name already exists');
  }

  list(ctx: TempleContext, query: PaginationQueryDto) {
    const where: Prisma.ShiftWhereInput = { templeId: ctx.temple.id };
    return paginate(
      query,
      (args) => this.prisma.shift.findMany({ where, orderBy: { startTime: 'asc' }, ...args }),
      () => this.prisma.shift.count({ where }),
    );
  }

  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateShiftDto) {
    await this.assertNameFree(ctx.temple.id, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const shift = await tx.shift.create({ data: { ...dto, templeId: ctx.temple.id } });
      await this.audit.log(
        {
          action: 'shift.created',
          entityType: 'Shift',
          entityId: shift.id,
          after: shift,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return shift;
    });
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, shiftId: string, dto: UpdateShiftDto) {
    const before = await this.prisma.shift.findFirst({ where: { id: shiftId, templeId: ctx.temple.id } });
    if (!before) throw AppException.notFound('Shift not found');
    if (dto.name && dto.name !== before.name) await this.assertNameFree(ctx.temple.id, dto.name, shiftId);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.shift.update({ where: { id: shiftId }, data: dto });
      await this.audit.log(
        {
          action: 'shift.updated',
          entityType: 'Shift',
          entityId: shiftId,
          before,
          after,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return after;
    });
  }
}
