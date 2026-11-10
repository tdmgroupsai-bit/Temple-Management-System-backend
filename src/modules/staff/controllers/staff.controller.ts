import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { CreateShiftDto, CreateStaffDto, ListStaffQueryDto, UpdateShiftDto, UpdateStaffDto } from '../dto/staff.dto';
import { ShiftsService } from '../services/shifts.service';
import { StaffService } from '../services/staff.service';

@ApiTags('staff')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly shifts: ShiftsService,
  ) {}

  @Get('staff')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'Staff of the temple (filters: designationId, isActive, q); salary only with staff.manage' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListStaffQueryDto) {
    return this.staff.list(ctx, query);
  }

  @Post('staff')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Add staff (designation must be enabled here; plan limit; notifies them)' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateStaffDto) {
    return this.staff.create(actor, ctx, dto);
  }

  @Get('staff/:memberId')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'One staff member (salary only with staff.manage)' })
  get(@CurrentTemple() ctx: TempleContext, @Param('memberId', ParseUUIDPipe) memberId: string) {
    return this.staff.get(ctx, memberId);
  }

  @Patch('staff/:memberId')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Edit staff; a designation change applies immediately' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: UpdateStaffDto,
  ) {
    return this.staff.update(actor, ctx, memberId, dto);
  }

  @Patch('staff/:memberId/deactivate')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Deactivate the membership (and the user when it was their last one)' })
  deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.staff.deactivate(actor, ctx, memberId);
  }

  @Patch('staff/:memberId/reactivate')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Reactivate a staff membership and its user' })
  reactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.staff.reactivate(actor, ctx, memberId);
  }

  @Get('shifts')
  @RequirePermission('staff.view')
  @ApiOperation({ summary: 'Shifts of the temple' })
  listShifts(@CurrentTemple() ctx: TempleContext, @Query() query: PaginationQueryDto) {
    return this.shifts.list(ctx, query);
  }

  @Post('shifts')
  @RequirePermission('shift.manage')
  @ApiOperation({ summary: 'Create a shift (name unique per temple, HH:mm times)' })
  createShift(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateShiftDto,
  ) {
    return this.shifts.create(actor, ctx, dto);
  }

  @Patch('shifts/:shiftId')
  @RequirePermission('shift.manage')
  @ApiOperation({ summary: 'Edit or deactivate a shift' })
  updateShift(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
    @Body() dto: UpdateShiftDto,
  ) {
    return this.shifts.update(actor, ctx, shiftId, dto);
  }
}
