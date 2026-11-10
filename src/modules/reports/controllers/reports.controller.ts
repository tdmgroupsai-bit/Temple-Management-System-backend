import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiProduces, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { validateQuery } from '../../../common/utils/validate-query';
import {
  AttendanceReportQueryDto,
  CampaignsReportQueryDto,
  ExpensesReportQueryDto,
  HallBookingsReportQueryDto,
  REPORT_NAMES,
  ReportName,
  StockMovementsReportQueryDto,
  StockReportQueryDto,
} from '../dto/report.dto';
import { DashboardsService } from '../services/dashboards.service';
import { ReportsService } from '../services/reports.service';

const QUERY_DTO: Record<ReportName, new () => object> = {
  attendance: AttendanceReportQueryDto,
  stock: StockReportQueryDto,
  'stock-movements': StockMovementsReportQueryDto,
  expenses: ExpensesReportQueryDto,
  campaigns: CampaignsReportQueryDto,
  'hall-bookings': HallBookingsReportQueryDto,
};

function assertExport(ctx: TempleContext, format?: string) {
  if (format === 'xlsx' && !ctx.permissions.has('report.export')) {
    throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Missing permission: report.export');
  }
}

@ApiTags('reports')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class TempleReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboards: DashboardsService,
  ) {}

  private run(name: ReportName, ctx: TempleContext, query: { format?: string }) {
    assertExport(ctx, query.format);
    return this.reports.run(name, { organizationId: ctx.temple.organizationId, templeId: ctx.temple.id }, query);
  }

  @Get('dashboard')
  @RequirePermission('temple.view')
  @ApiOperation({
    summary: 'Today: attendance, pending counts, low stock, live campaigns, events (sections by permission)',
  })
  dashboard(@CurrentTemple() ctx: TempleContext) {
    return this.dashboards.temple(ctx);
  }

  @Get('reports/attendance')
  @RequirePermission('report.view')
  @ApiProduces('application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Attendance totals per staff member for ?month (?format=xlsx needs report.export)' })
  attendance(@CurrentTemple() ctx: TempleContext, @Query() query: AttendanceReportQueryDto) {
    return this.run('attendance', ctx, query);
  }

  @Get('reports/stock')
  @RequirePermission('report.view')
  @ApiOperation({ summary: 'Current stock and value at the last purchase price' })
  stock(@CurrentTemple() ctx: TempleContext, @Query() query: StockReportQueryDto) {
    return this.run('stock', ctx, query);
  }

  @Get('reports/stock-movements')
  @RequirePermission('report.view')
  @ApiOperation({ summary: 'Stock movements ?from&to&type' })
  stockMovements(@CurrentTemple() ctx: TempleContext, @Query() query: StockMovementsReportQueryDto) {
    return this.run('stock-movements', ctx, query);
  }

  @Get('reports/expenses')
  @RequirePermission('report.view')
  @ApiOperation({ summary: 'Expenses ?from&to&groupBy=category|month (approved only by default)' })
  expenses(@CurrentTemple() ctx: TempleContext, @Query() query: ExpensesReportQueryDto) {
    return this.run('expenses', ctx, query);
  }

  @Get('reports/campaigns')
  @RequirePermission('report.view')
  @ApiOperation({ summary: 'Per campaign: goal, pledged, pledge count, status' })
  campaigns(@CurrentTemple() ctx: TempleContext, @Query() query: CampaignsReportQueryDto) {
    return this.run('campaigns', ctx, query);
  }

  @Get('reports/hall-bookings')
  @RequirePermission('report.view')
  @ApiOperation({ summary: 'Hall bookings ?from&to by hall and status' })
  hallBookings(@CurrentTemple() ctx: TempleContext, @Query() query: HallBookingsReportQueryDto) {
    return this.run('hall-bookings', ctx, query);
  }
}

@ApiTags('reports')
@ApiBearerAuth('access-token')
@Roles(UserRole.SUPER_ADMIN)
@Controller('org')
export class OrgReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboards: DashboardsService,
  ) {}

  @Get('dashboard')
  @ApiOperation({
    summary: 'Per temple: staff, attendance %, pending approvals, low stock, live campaigns, pledged; plus totals',
  })
  dashboard(@CurrentUser() actor: AuthenticatedUser) {
    return this.dashboards.organization(actor.organizationId!);
  }

  @Get('reports/:report')
  @ApiParam({ name: 'report', enum: REPORT_NAMES })
  @ApiOperation({
    summary: 'Any temple report across all temples (rows carry templeId); same filters as the temple route',
  })
  report(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('report') report: string,
    @Query() raw: Record<string, unknown>,
  ) {
    if (!(REPORT_NAMES as readonly string[]).includes(report)) {
      throw new BadRequestException([`report must be one of: ${REPORT_NAMES.join(', ')}`]);
    }
    const name = report as ReportName;
    const query = validateQuery(QUERY_DTO[name], raw) as Record<string, unknown>;
    return this.reports.run(name, { organizationId: actor.organizationId! }, query);
  }
}
