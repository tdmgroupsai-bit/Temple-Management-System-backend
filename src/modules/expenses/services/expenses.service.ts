import { Injectable } from '@nestjs/common';
import { ExpenseStatus, FilePurpose, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { toDateOnly } from '../../../common/utils/dates';
import { formatMoney, toDecimal } from '../../../common/utils/money';
import { paginate } from '../../../common/utils/pagination';
import { dateOnlyRange } from '../../../common/utils/query';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { FilesService } from '../../files/services/files.service';
import { NotificationsService } from '../../notifications/services/notifications.service';
import {
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  ListExpenseCategoriesQueryDto,
  ListExpensesQueryDto,
  ReviewExpenseDto,
  UpdateExpenseCategoryDto,
  UpdateExpenseDto,
} from '../dto/expense.dto';

const EXPENSE_INCLUDE = {
  category: { select: { id: true, name: true } },
  billFile: { select: { id: true, url: true, mimeType: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  reviewedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.ExpenseInclude;

type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof EXPENSE_INCLUDE }>;

/** Expenses and expense categories (§10.9, §11.3). */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---- categories -----------------------------------------------------------

  listCategories(ctx: TempleContext, query: ListExpenseCategoriesQueryDto) {
    const where: Prisma.ExpenseCategoryWhereInput = {
      templeId: ctx.temple.id,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };
    return paginate(
      query,
      (args) => this.prisma.expenseCategory.findMany({ where, orderBy: { name: 'asc' }, ...args }),
      () => this.prisma.expenseCategory.count({ where }),
    );
  }

  private async assertCategoryNameFree(templeId: string, name: string, exceptId?: string) {
    const clash = await this.prisma.expenseCategory.findFirst({
      where: { templeId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    });
    if (clash) throw AppException.conflict(ErrorCode.CONFLICT, 'A category with this name already exists');
  }

  async createCategory(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateExpenseCategoryDto) {
    await this.assertCategoryNameFree(ctx.temple.id, dto.name);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.expenseCategory.create({ data: { templeId: ctx.temple.id, name: dto.name } });
      await this.audit.log(
        {
          action: 'expense_category.created',
          entityType: 'ExpenseCategory',
          entityId: row.id,
          after: row,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return row;
    });
  }

  async updateCategory(actor: AuthenticatedUser, ctx: TempleContext, id: string, dto: UpdateExpenseCategoryDto) {
    const before = await this.prisma.expenseCategory.findFirst({ where: { id, templeId: ctx.temple.id } });
    if (!before) throw AppException.notFound('Category not found');
    if (dto.name && dto.name !== before.name) await this.assertCategoryNameFree(ctx.temple.id, dto.name, id);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.expenseCategory.update({ where: { id }, data: dto });
      await this.audit.log(
        {
          action: 'expense_category.updated',
          entityType: 'ExpenseCategory',
          entityId: id,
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

  // ---- expenses -------------------------------------------------------------

  private async getRow(templeId: string, expenseId: string) {
    const row = await this.prisma.expense.findFirst({ where: { id: expenseId, templeId }, include: EXPENSE_INCLUDE });
    if (!row) throw AppException.notFound('Expense not found');
    return row;
  }

  private async assertRefs(ctx: TempleContext, dto: UpdateExpenseDto) {
    if (dto.categoryId) {
      const category = await this.prisma.expenseCategory.findFirst({
        where: { id: dto.categoryId, templeId: ctx.temple.id, isActive: true },
      });
      if (!category)
        throw AppException.badRequest(ErrorCode.BAD_REQUEST, 'categoryId is not an active expense category here');
    }
    if (dto.billFileId) {
      await this.files.assertUsable(
        dto.billFileId,
        ctx.temple.organizationId,
        [FilePurpose.EXPENSE_BILL],
        ctx.temple.id,
      );
    }
  }

  private fields(dto: UpdateExpenseDto) {
    return {
      categoryId: dto.categoryId,
      amount: dto.amount !== undefined ? toDecimal(dto.amount) : undefined,
      expenseDate: dto.expenseDate ? toDateOnly(dto.expenseDate) : undefined,
      paidTo: dto.paidTo,
      paymentMode: dto.paymentMode,
      description: dto.description,
      billFileId: dto.billFileId,
    };
  }

  async create(actor: AuthenticatedUser, ctx: TempleContext, dto: CreateExpenseDto) {
    const temple = ctx.temple;
    await this.assertRefs(ctx, dto);
    const approvers = (await this.permissions.usersWithPermission(temple.id, 'expense.approve')).filter(
      (id) => id !== actor.userId,
    );
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.expense.create({
        data: {
          ...this.fields(dto),
          categoryId: dto.categoryId,
          amount: toDecimal(dto.amount),
          expenseDate: toDateOnly(dto.expenseDate),
          organizationId: temple.organizationId,
          templeId: temple.id,
          createdById: actor.userId,
        },
        include: EXPENSE_INCLUDE,
      });
      await this.audit.log(
        { action: 'expense.created', entityType: 'Expense', entityId: row.id, after: row, actor, templeId: temple.id },
        tx,
      );
      await this.notifications.notifyUsers(
        'expense.submitted',
        temple.organizationId,
        approvers,
        {
          creatorName: displayName(row.createdBy),
          amount: formatMoney(row.amount),
          category: row.category.name,
          templeName: temple.name,
        },
        tx,
      );
      return row;
    });
  }

  /** expense.view sees all; expense.create alone sees own. */
  list(actor: AuthenticatedUser, ctx: TempleContext, query: ListExpensesQueryDto) {
    const where: Prisma.ExpenseWhereInput = {
      templeId: ctx.temple.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      expenseDate: dateOnlyRange(query.from, query.to),
      ...(ctx.permissions.has('expense.view') ? {} : { createdById: actor.userId }),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.expense.findMany({
          where,
          include: EXPENSE_INCLUDE,
          orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
          ...args,
        }),
      () => this.prisma.expense.count({ where }),
    );
  }

  async get(actor: AuthenticatedUser, ctx: TempleContext, expenseId: string) {
    const row = await this.getRow(ctx.temple.id, expenseId);
    if (row.createdById !== actor.userId && !ctx.permissions.has('expense.view'))
      throw AppException.notFound('Expense not found');
    return row;
  }

  /** The creator may edit or delete only while PENDING (§11.3). */
  private assertOwnPending(actor: AuthenticatedUser, row: ExpenseRow) {
    if (row.createdById !== actor.userId) {
      throw AppException.forbidden(
        ErrorCode.PERMISSION_DENIED,
        'Only the person who submitted it can change this expense',
      );
    }
    if (row.status !== ExpenseStatus.PENDING) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        `This expense is ${row.status} and can no longer change`,
      );
    }
  }

  /**
   * Takes the row lock and confirms the expense is still PENDING, inside the caller's transaction.
   * An edit and an approval sent at the same moment then run one after the other, and whichever
   * comes second sees the first one's result instead of overwriting it.
   */
  private async claimPending(tx: Prisma.TransactionClient, expenseId: string): Promise<void> {
    const claimed = await tx.expense.updateMany({
      where: { id: expenseId, status: ExpenseStatus.PENDING },
      data: { status: ExpenseStatus.PENDING },
    });
    if (claimed.count !== 1) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATUS_TRANSITION,
        'This expense was just reviewed or removed; reload and try again',
      );
    }
  }

  async update(actor: AuthenticatedUser, ctx: TempleContext, expenseId: string, dto: UpdateExpenseDto) {
    const before = await this.getRow(ctx.temple.id, expenseId);
    this.assertOwnPending(actor, before);
    await this.assertRefs(ctx, dto);
    return this.prisma.$transaction(async (tx) => {
      await this.claimPending(tx, expenseId);
      const after = await tx.expense.update({
        where: { id: expenseId },
        data: this.fields(dto),
        include: EXPENSE_INCLUDE,
      });
      await this.audit.log(
        {
          action: 'expense.updated',
          entityType: 'Expense',
          entityId: expenseId,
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

  async remove(actor: AuthenticatedUser, ctx: TempleContext, expenseId: string) {
    const before = await this.getRow(ctx.temple.id, expenseId);
    this.assertOwnPending(actor, before);
    await this.prisma.$transaction(async (tx) => {
      await this.claimPending(tx, expenseId);
      await tx.expense.delete({ where: { id: expenseId } });
      await this.audit.log(
        {
          action: 'expense.deleted',
          entityType: 'Expense',
          entityId: expenseId,
          before,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
    });
    return { deleted: true };
  }

  /** Approve or reject; never your own; approved and rejected are final (§11.3). */
  async review(
    actor: AuthenticatedUser,
    ctx: TempleContext,
    expenseId: string,
    approve: boolean,
    dto: ReviewExpenseDto,
  ) {
    if (!approve && !dto.reviewNote?.trim()) {
      throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, ['reviewNote is required to reject']);
    }
    const before = await this.getRow(ctx.temple.id, expenseId);
    if (before.createdById === actor.userId) {
      throw AppException.forbidden(ErrorCode.SELF_APPROVAL_NOT_ALLOWED, 'You cannot review your own expense');
    }
    if (before.status !== ExpenseStatus.PENDING) {
      throw AppException.conflict(ErrorCode.INVALID_STATUS_TRANSITION, `This expense is already ${before.status}`);
    }
    const status = approve ? ExpenseStatus.APPROVED : ExpenseStatus.REJECTED;
    return this.prisma.$transaction(async (tx) => {
      await this.claimPending(tx, expenseId);
      // The reviewer decides on the amount they were shown. If it changed since, they look again.
      const current = await tx.expense.findUniqueOrThrow({ where: { id: expenseId }, select: { amount: true } });
      if (dto.expectedAmount !== undefined && !current.amount.equals(dto.expectedAmount)) {
        throw AppException.conflict(
          ErrorCode.CONFLICT,
          'This expense was changed after you opened it; reload and review it again',
        );
      }
      const after = await tx.expense.update({
        where: { id: expenseId },
        data: { status, reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: dto.reviewNote },
        include: EXPENSE_INCLUDE,
      });
      await this.audit.log(
        {
          action: approve ? 'expense.approved' : 'expense.rejected',
          entityType: 'Expense',
          entityId: expenseId,
          before: { status: before.status },
          after: { status, reviewNote: dto.reviewNote ?? null },
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      await this.notifications.notifyUsers(
        approve ? 'expense.approved' : 'expense.rejected',
        ctx.temple.organizationId,
        [before.createdById],
        { amount: formatMoney(current.amount), category: before.category.name, reviewNote: dto.reviewNote ?? '' },
        tx,
      );
      return after;
    });
  }
}
