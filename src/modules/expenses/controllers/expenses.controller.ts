import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequireAnyPermission, RequirePermission } from '../../../common/decorators/require-permission.decorator';
import {
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  ListExpenseCategoriesQueryDto,
  ListExpensesQueryDto,
  ReviewExpenseDto,
  UpdateExpenseCategoryDto,
  UpdateExpenseDto,
} from '../dto/expense.dto';
import { ExpensesService } from '../services/expenses.service';

@ApiTags('expenses')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get('expense-categories')
  @RequirePermission('expense.view')
  @ApiOperation({ summary: 'Expense categories' })
  listCategories(@CurrentTemple() ctx: TempleContext, @Query() query: ListExpenseCategoriesQueryDto) {
    return this.expenses.listCategories(ctx, query);
  }

  @Post('expense-categories')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Create an expense category' })
  createCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateExpenseCategoryDto,
  ) {
    return this.expenses.createCategory(actor, ctx, dto);
  }

  @Patch('expense-categories/:id')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Rename or deactivate an expense category' })
  updateCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseCategoryDto,
  ) {
    return this.expenses.updateCategory(actor, ctx, id, dto);
  }

  @Post('expenses')
  @RequirePermission('expense.create')
  @ApiOperation({ summary: 'Submit an expense (PENDING; approvers are notified)' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateExpenseDto) {
    return this.expenses.create(actor, ctx, dto);
  }

  @Get('expenses')
  @RequireAnyPermission('expense.view', 'expense.create')
  @ApiOperation({ summary: 'All expenses with expense.view, else my own (filters: status, categoryId, from, to)' })
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Query() query: ListExpensesQueryDto,
  ) {
    return this.expenses.list(actor, ctx, query);
  }

  @Get('expenses/:expenseId')
  @RequireAnyPermission('expense.view', 'expense.create')
  @ApiOperation({ summary: 'One expense (own, or any with expense.view)' })
  get(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
  ) {
    return this.expenses.get(actor, ctx, expenseId);
  }

  @Patch('expenses/:expenseId')
  @RequirePermission('expense.create')
  @ApiOperation({ summary: 'Edit my own expense while PENDING' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @Body() dto: UpdateExpenseDto,
  ) {
    return this.expenses.update(actor, ctx, expenseId, dto);
  }

  @Delete('expenses/:expenseId')
  @RequirePermission('expense.create')
  @ApiOperation({ summary: 'Delete my own expense while PENDING' })
  remove(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
  ) {
    return this.expenses.remove(actor, ctx, expenseId);
  }

  @Patch('expenses/:expenseId/approve')
  @RequirePermission('expense.approve')
  @ApiOperation({ summary: 'Approve (never your own: 403 SELF_APPROVAL_NOT_ALLOWED)' })
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @Body() dto: ReviewExpenseDto,
  ) {
    return this.expenses.review(actor, ctx, expenseId, true, dto);
  }

  @Patch('expenses/:expenseId/reject')
  @RequirePermission('expense.approve')
  @ApiOperation({ summary: 'Reject with a reviewNote' })
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @Body() dto: ReviewExpenseDto,
  ) {
    return this.expenses.review(actor, ctx, expenseId, false, dto);
  }
}
