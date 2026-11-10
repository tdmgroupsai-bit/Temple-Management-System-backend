import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { paginate } from '../../../common/utils/pagination';
import { AuditService } from '../../audit/services/audit.service';
import {
  CreateDonationCategoryDto,
  ListDonationCategoriesQueryDto,
  UpdateDonationCategoryDto,
} from '../dto/campaign.dto';

/**
 * Donation categories (§8.1): `templeId = null` is organisation-wide. Postgres treats NULLs as
 * distinct in unique indexes, so name uniqueness is also checked here.
 */
@Injectable()
export class DonationCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Org-wide (templeId null) or one temple's categories; with `includeOrgWide`, both. */
  list(organizationId: string, templeId: string | null, query: ListDonationCategoriesQueryDto, includeOrgWide = false) {
    const where: Prisma.DonationCategoryWhereInput = {
      organizationId,
      ...(templeId && includeOrgWide ? { OR: [{ templeId: null }, { templeId }] } : { templeId }),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.donationCategory.findMany({
          where,
          orderBy: [{ templeId: { sort: 'asc', nulls: 'first' } }, { sortOrder: 'asc' }, { name: 'asc' }],
          ...args,
        }),
      () => this.prisma.donationCategory.count({ where }),
      (row) => ({ ...row, scope: row.templeId ? 'TEMPLE' : 'ORGANIZATION' }),
    );
  }

  private async assertNameFree(organizationId: string, templeId: string | null, name: string, exceptId?: string) {
    const clash = await this.prisma.donationCategory.findFirst({
      where: {
        organizationId,
        templeId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A donation category with this name already exists');
  }

  async create(
    actor: AuthenticatedUser,
    organizationId: string,
    templeId: string | null,
    dto: CreateDonationCategoryDto,
  ) {
    await this.assertNameFree(organizationId, templeId, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.donationCategory.create({ data: { ...dto, organizationId, templeId } });
      await this.audit.log(
        {
          action: 'donation_category.created',
          entityType: 'DonationCategory',
          entityId: row.id,
          after: row,
          actor,
          organizationId,
          templeId,
        },
        tx,
      );
      return row;
    });
  }

  async update(
    actor: AuthenticatedUser,
    organizationId: string,
    templeId: string | null,
    id: string,
    dto: UpdateDonationCategoryDto,
  ) {
    const before = await this.prisma.donationCategory.findFirst({ where: { id, organizationId, templeId } });
    if (!before) throw AppException.notFound('Donation category not found');
    if (dto.name && dto.name !== before.name) await this.assertNameFree(organizationId, templeId, dto.name, id);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.donationCategory.update({ where: { id }, data: dto });
      await this.audit.log(
        {
          action: 'donation_category.updated',
          entityType: 'DonationCategory',
          entityId: id,
          before,
          after,
          actor,
          organizationId,
          templeId,
        },
        tx,
      );
      return after;
    });
  }

  /** A campaign's category must be active and either org-wide or the campaign temple's own. */
  async assertUsable(organizationId: string, templeId: string, categoryId: string): Promise<void> {
    const category = await this.prisma.donationCategory.findFirst({
      where: { id: categoryId, organizationId, isActive: true, OR: [{ templeId: null }, { templeId }] },
    });
    if (!category)
      throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'categoryId is not an active donation category here');
  }
}
