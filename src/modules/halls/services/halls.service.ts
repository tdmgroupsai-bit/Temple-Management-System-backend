import { Injectable } from '@nestjs/common';
import { FilePurpose, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { toDecimal } from '../../../common/utils/money';
import { paginate, PaginationQueryDto } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import { FilesService } from '../../files/services/files.service';
import { CreateHallDto, CreateSlotDto, ListHallsQueryDto, UpdateHallDto, UpdateSlotDto } from '../dto/hall.dto';

export const HALL_INCLUDE = {
  coverImage: { select: { id: true, url: true } },
  slots: { orderBy: { startTime: 'asc' } },
} satisfies Prisma.HallInclude;

/** Halls and their bookable slots (§10.12). */
@Injectable()
export class HallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
  ) {}

  async getHall(templeId: string, hallId: string) {
    const hall = await this.prisma.hall.findFirst({ where: { id: hallId, templeId }, include: HALL_INCLUDE });
    if (!hall) throw AppException.notFound('Hall not found');
    return hall;
  }

  private async assertNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.hall.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A hall with this name already exists');
  }

  private data(dto: UpdateHallDto) {
    return {
      ...dto,
      suggestedDonation: dto.suggestedDonation !== undefined ? toDecimal(dto.suggestedDonation) : undefined,
    };
  }

  list(ctx: TempleContext, query: ListHallsQueryDto) {
    const where: Prisma.HallWhereInput = {
      templeId: ctx.temple.id,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.hall.findMany({ where, include: HALL_INCLUDE, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.hall.count({ where }),
    );
  }

  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateHallDto) {
    await this.assertNameFree(ctx.temple.id, dto.name);
    if (dto.coverImageFileId) {
      await this.files.assertUsable(
        dto.coverImageFileId,
        ctx.temple.organizationId,
        [FilePurpose.HALL_IMAGE],
        ctx.temple.id,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const hall = await tx.hall.create({
        data: { ...this.data(dto), name: dto.name, templeId: ctx.temple.id },
        include: HALL_INCLUDE,
      });
      await this.audit.log(
        { action: 'hall.created', entityType: 'Hall', entityId: hall.id, after: hall, actor, templeId: ctx.temple.id },
        tx,
      );
      return hall;
    });
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, hallId: string, dto: UpdateHallDto) {
    const before = await this.getHall(ctx.temple.id, hallId);
    if (dto.name && dto.name !== before.name) await this.assertNameFree(ctx.temple.id, dto.name, hallId);
    if (dto.coverImageFileId) {
      await this.files.assertUsable(
        dto.coverImageFileId,
        ctx.temple.organizationId,
        [FilePurpose.HALL_IMAGE],
        ctx.temple.id,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.hall.update({ where: { id: hallId }, data: this.data(dto), include: HALL_INCLUDE });
      await this.audit.log(
        { action: 'hall.updated', entityType: 'Hall', entityId: hallId, before, after, actor, templeId: ctx.temple.id },
        tx,
      );
      return after;
    });
  }

  async listSlots(ctx: TempleContext, hallId: string, query: PaginationQueryDto) {
    await this.getHall(ctx.temple.id, hallId);
    const where: Prisma.HallSlotWhereInput = { hallId };
    return paginate(
      query,
      (args) => this.prisma.hallSlot.findMany({ where, orderBy: { startTime: 'asc' }, ...args }),
      () => this.prisma.hallSlot.count({ where }),
    );
  }

  private async assertSlotNameFree(hallId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.hallSlot.findFirst({
      where: { hallId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A slot with this name already exists');
  }

  async createSlot(actor: AuthenticatedUser, ctx: TempleContext, hallId: string, dto: CreateSlotDto) {
    await this.getHall(ctx.temple.id, hallId);
    await this.assertSlotNameFree(hallId, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const slot = await tx.hallSlot.create({ data: { ...dto, hallId } });
      await this.audit.log(
        {
          action: 'hall.slot_created',
          entityType: 'HallSlot',
          entityId: slot.id,
          after: slot,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return slot;
    });
  }

  async updateSlot(actor: AuthenticatedUser, ctx: TempleContext, hallId: string, slotId: string, dto: UpdateSlotDto) {
    await this.getHall(ctx.temple.id, hallId);
    const before = await this.prisma.hallSlot.findFirst({ where: { id: slotId, hallId } });
    if (!before) throw AppException.notFound('Slot not found');
    if (dto.name && dto.name !== before.name) await this.assertSlotNameFree(hallId, dto.name, slotId);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.hallSlot.update({ where: { id: slotId }, data: dto });
      await this.audit.log(
        {
          action: 'hall.slot_updated',
          entityType: 'HallSlot',
          entityId: slotId,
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
