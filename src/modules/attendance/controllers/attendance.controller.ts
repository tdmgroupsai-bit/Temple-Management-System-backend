import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequireAnyPermission, RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { ORG_ROLES, Roles } from '../../../common/decorators/roles.decorator';
import {
  CheckInDto,
  CreateLeaveDto,
  ListAttendanceQueryDto,
  ListLeavesQueryDto,
  ManualAttendanceDto,
  MonthlySheetQueryDto,
  MyAttendanceQueryDto,
  QrQueryDto,
  ReviewLeaveDto,
  UpdateAttendanceSettingsDto,
} from '../dto/attendance.dto';
import { AttendanceService } from '../services/attendance.service';
import { LeavesService } from '../services/leaves.service';

@ApiTags('attendance')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class TempleAttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly leaves: LeavesService,
  ) {}

  @Get('attendance/settings')
  @RequirePermission('attendance.manage')
  @ApiOperation({ summary: 'Attendance settings (the QR token is not included)' })
  getSettings(@CurrentTemple() ctx: TempleContext) {
    return this.attendance.getSettings(ctx);
  }

  @Patch('attendance/settings')
  @RequirePermission('attendance.manage')
  @ApiOperation({ summary: 'Geo-fence on/off and radius, late minutes, half-day hours' })
  updateSettings(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: UpdateAttendanceSettingsDto,
  ) {
    return this.attendance.updateSettings(actor, ctx, dto);
  }

  @Post('attendance/qr/rotate')
  @RequirePermission('attendance.manage')
  @ApiOperation({ summary: 'New QR token; the old printed QR stops working' })
  rotateQr(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext) {
    return this.attendance.rotateQr(actor, ctx);
  }

  @Get('attendance/qr')
  @RequirePermission('attendance.manage')
  @ApiOperation({ summary: '{ payload: "JTA:<templeId>:<qrToken>" }, or ?format=png for printing' })
  qr(@CurrentTemple() ctx: TempleContext, @Query() query: QrQueryDto) {
    return this.attendance.qr(ctx, query.format);
  }

  @Get('attendance')
  @RequirePermission('attendance.view')
  @ApiOperation({ summary: 'Records by ?date= (default today) or ?from=&to=, memberId, status' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListAttendanceQueryDto) {
    return this.attendance.list(ctx, query);
  }

  @Post('attendance/manual')
  @RequirePermission('attendance.manage')
  @ApiOperation({ summary: 'Mark or correct attendance (MANUAL, note required, audited)' })
  manual(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: ManualAttendanceDto,
  ) {
    return this.attendance.manual(actor, ctx, dto);
  }

  @Get('attendance/monthly-sheet')
  @RequirePermission('attendance.view')
  @ApiOperation({ summary: 'Members × days with P/L/HD/A/OL/H and totals; ?format=xlsx needs report.export' })
  monthlySheet(@CurrentTemple() ctx: TempleContext, @Query() query: MonthlySheetQueryDto) {
    return this.attendance.monthlySheet(ctx, query);
  }

  @Post('leaves')
  @RequirePermission('leave.request')
  @ApiOperation({ summary: 'Request leave for myself (409 LEAVE_OVERLAP)' })
  requestLeave(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateLeaveDto,
  ) {
    return this.leaves.create(actor, ctx, dto);
  }

  @Get('leaves')
  @RequireAnyPermission('leave.approve', 'leave.request')
  @ApiOperation({ summary: 'All leaves with leave.approve, else my own (filters: status, memberId)' })
  listLeaves(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Query() query: ListLeavesQueryDto,
  ) {
    return this.leaves.list(actor, ctx, query);
  }

  @Patch('leaves/:leaveId/approve')
  @RequirePermission('leave.approve')
  @ApiOperation({ summary: 'Approve a leave (never your own); writes ON_LEAVE records' })
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('leaveId', ParseUUIDPipe) leaveId: string,
    @Body() dto: ReviewLeaveDto,
  ) {
    return this.leaves.approve(actor, ctx, leaveId, dto);
  }

  @Patch('leaves/:leaveId/reject')
  @RequirePermission('leave.approve')
  @ApiOperation({ summary: 'Reject a leave with a reviewNote' })
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('leaveId', ParseUUIDPipe) leaveId: string,
    @Body() dto: ReviewLeaveDto,
  ) {
    return this.leaves.reject(actor, ctx, leaveId, dto);
  }

  @Patch('leaves/:leaveId/cancel')
  @RequireAnyPermission('leave.request', 'leave.approve')
  @ApiOperation({ summary: 'Cancel my own pending leave, or approved leave that has not started' })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('leaveId', ParseUUIDPipe) leaveId: string,
  ) {
    return this.leaves.cancel(actor, ctx, leaveId);
  }
}

@ApiTags('attendance')
@ApiBearerAuth('access-token')
@Controller('attendance')
export class MyAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post('check-in')
  @Roles(UserRole.STAFF, UserRole.TEMPLE_ADMIN)
  @ApiOperation({ summary: 'Check in by scanning the temple QR (attendance.mark_own at that temple)' })
  checkIn(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckInDto) {
    return this.attendance.checkIn(user, dto);
  }

  @Post('check-out')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.STAFF, UserRole.TEMPLE_ADMIN)
  @ApiOperation({ summary: 'Check out by scanning the temple QR' })
  checkOut(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckInDto) {
    return this.attendance.checkOut(user, dto);
  }

  @Get('me')
  @Roles(...ORG_ROLES)
  @ApiOperation({ summary: 'My attendance across my temples for ?month=YYYY-MM' })
  me(@CurrentUser() user: AuthenticatedUser, @Query() query: MyAttendanceQueryDto) {
    return this.attendance.myAttendance(user, query);
  }
}
