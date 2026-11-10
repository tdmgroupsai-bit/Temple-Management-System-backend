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
import {
  AvailabilityQueryDto,
  BookingReasonDto,
  CreateHallDto,
  CreateSlotDto,
  DirectHallBookingDto,
  ListHallBookingsQueryDto,
  ListHallsQueryDto,
  OptionalNoteDto,
  UpdateHallDto,
  UpdateSlotDto,
} from '../dto/hall.dto';
import { HallBookingsService } from '../services/hall-bookings.service';
import { HallsService } from '../services/halls.service';

@ApiTags('halls')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class HallsController {
  constructor(
    private readonly halls: HallsService,
    private readonly bookings: HallBookingsService,
  ) {}

  @Get('halls')
  @RequirePermission('hall.booking.view')
  @ApiOperation({ summary: 'Halls with their slots' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListHallsQueryDto) {
    return this.halls.list(ctx, query);
  }

  @Get('halls/:hallId')
  @RequirePermission('hall.booking.view')
  @ApiOperation({ summary: 'One hall with its slots' })
  get(@CurrentTemple() ctx: TempleContext, @Param('hallId', ParseUUIDPipe) hallId: string) {
    return this.halls.getHall(ctx.temple.id, hallId);
  }

  @Post('halls')
  @RequirePermission('hall.manage')
  @ApiOperation({ summary: 'Create a hall' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateHallDto) {
    return this.halls.create(actor, ctx, dto);
  }

  @Patch('halls/:hallId')
  @RequirePermission('hall.manage')
  @ApiOperation({ summary: 'Edit, deactivate or stop bookings for a hall' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Body() dto: UpdateHallDto,
  ) {
    return this.halls.update(actor, ctx, hallId, dto);
  }

  @Get('halls/:hallId/slots')
  @RequirePermission('hall.booking.view')
  @ApiOperation({ summary: 'Slots of a hall' })
  listSlots(
    @CurrentTemple() ctx: TempleContext,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.halls.listSlots(ctx, hallId, query);
  }

  @Post('halls/:hallId/slots')
  @RequirePermission('hall.manage')
  @ApiOperation({ summary: 'Add a bookable slot (HH:mm times)' })
  createSlot(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Body() dto: CreateSlotDto,
  ) {
    return this.halls.createSlot(actor, ctx, hallId, dto);
  }

  @Patch('halls/:hallId/slots/:slotId')
  @RequirePermission('hall.manage')
  @ApiOperation({ summary: 'Edit or deactivate a slot' })
  updateSlot(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @Body() dto: UpdateSlotDto,
  ) {
    return this.halls.updateSlot(actor, ctx, hallId, slotId, dto);
  }

  @Get('halls/:hallId/availability')
  @RequirePermission('hall.booking.view')
  @ApiOperation({ summary: '?month=YYYY-MM → per date per slot: AVAILABLE / BOOKED, plus pendingCount' })
  async availability(
    @CurrentTemple() ctx: TempleContext,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Query() query: AvailabilityQueryDto,
  ) {
    await this.halls.getHall(ctx.temple.id, hallId);
    return this.bookings.availability(hallId, query.month, true);
  }

  @Get('hall-bookings')
  @RequirePermission('hall.booking.view')
  @ApiOperation({ summary: 'Booking requests (filters: status, hallId, from, to); PENDING rows carry hasConflict' })
  listBookings(@CurrentTemple() ctx: TempleContext, @Query() query: ListHallBookingsQueryDto) {
    return this.bookings.list(ctx, query);
  }

  @Post('hall-bookings')
  @RequirePermission('hall.booking.review')
  @ApiOperation({ summary: 'Walk-in booking by the temple (APPROVED at once)' })
  createDirect(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: DirectHallBookingDto,
  ) {
    return this.bookings.createDirect(actor, ctx, dto);
  }

  @Patch('hall-bookings/:bookingId/approve')
  @RequirePermission('hall.booking.review')
  @ApiOperation({
    summary: 'Approve; other PENDING requests for the slot are rejected (409 HALL_SLOT_TAKEN if booked)',
  })
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.bookings.approve(actor, ctx, bookingId, dto);
  }

  @Patch('hall-bookings/:bookingId/reject')
  @RequirePermission('hall.booking.review')
  @ApiOperation({ summary: 'Reject a pending booking request with a reason' })
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: BookingReasonDto,
  ) {
    return this.bookings.reject(actor, ctx, bookingId, dto);
  }

  @Patch('hall-bookings/:bookingId/cancel')
  @RequirePermission('hall.booking.review')
  @ApiOperation({ summary: 'Cancel a pending or approved booking with a reason' })
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: BookingReasonDto,
  ) {
    return this.bookings.cancelByTemple(actor, ctx, bookingId, dto);
  }
}
