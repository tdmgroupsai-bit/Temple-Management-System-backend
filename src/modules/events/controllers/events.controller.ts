import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import {
  CreateEventDto,
  ListEventsQueryDto,
  ListRegistrationsQueryDto,
  UpdateEventDto,
  UpdateRegistrationDto,
} from '../dto/event.dto';
import { EventsService } from '../services/events.service';

@ApiTags('events')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId/events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @RequirePermission('event.view')
  @ApiOperation({ summary: 'Events (filters: type, isPublished, when=upcoming|past)' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListEventsQueryDto) {
    return this.events.list(ctx, query);
  }

  @Get(':eventId')
  @RequirePermission('event.view')
  @ApiOperation({ summary: 'One event with its registration count' })
  get(@CurrentTemple() ctx: TempleContext, @Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.events.get(ctx, eventId);
  }

  @Post()
  @RequirePermission('event.manage')
  @ApiOperation({ summary: 'Create an event (slug from title, unique per temple)' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CreateEventDto) {
    return this.events.create(actor, ctx, dto);
  }

  @Patch(':eventId')
  @RequirePermission('event.manage')
  @ApiOperation({ summary: 'Edit an event (the slug stays fixed)' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    return this.events.update(actor, ctx, eventId, dto);
  }

  @Patch(':eventId/publish')
  @RequirePermission('event.manage')
  @ApiOperation({ summary: 'Show the event on the public website' })
  publish(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.setPublished(actor, ctx, eventId, true);
  }

  @Patch(':eventId/unpublish')
  @RequirePermission('event.manage')
  @ApiOperation({ summary: 'Hide the event from the public website' })
  unpublish(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    return this.events.setPublished(actor, ctx, eventId, false);
  }

  @Get(':eventId/registrations')
  @RequirePermission('event.registrations.manage')
  @ApiOperation({ summary: 'Registrations, including asVolunteer' })
  registrations(
    @CurrentTemple() ctx: TempleContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: ListRegistrationsQueryDto,
  ) {
    return this.events.registrations(ctx, eventId, query);
  }

  @Patch(':eventId/registrations/:regId')
  @RequirePermission('event.registrations.manage')
  @ApiOperation({ summary: 'Set a registration to REGISTERED, CANCELLED or ATTENDED' })
  updateRegistration(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('regId', ParseUUIDPipe) regId: string,
    @Body() dto: UpdateRegistrationDto,
  ) {
    return this.events.updateRegistration(actor, ctx, eventId, regId, dto);
  }
}
