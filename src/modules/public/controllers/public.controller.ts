import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { OptionalAuth, Public } from '../../../common/decorators/public.decorator';
import { THROTTLE } from '../../../common/guards/throttler.config';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { CreatePledgeDto } from '../../campaigns/dto/campaign.dto';
import { AvailabilityQueryDto } from '../../halls/dto/hall.dto';
import {
  EventRegistrationDto,
  PublicCampaignsQueryDto,
  PublicEventsQueryDto,
  PublicTemplesQueryDto,
} from '../dto/public.dto';
import { PublicService } from '../services/public.service';

/** Public website (§10.15). The organisation is identified by its slug. */
@ApiTags('public')
@Public()
@Controller('public/:orgSlug')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get()
  @ApiOperation({ summary: 'Organisation name, logo and city' })
  organization(@Param('orgSlug') orgSlug: string) {
    return this.publicService.organization(orgSlug);
  }

  @Get('temples')
  @ApiOperation({ summary: 'Published temples (filters: city, sect, q)' })
  temples(@Param('orgSlug') orgSlug: string, @Query() query: PublicTemplesQueryDto) {
    return this.publicService.temples(orgSlug, query);
  }

  @Get('temples/:templeSlug')
  @ApiOperation({ summary: 'Temple profile: images, timings, map, live campaigns, upcoming events, halls' })
  temple(@Param('orgSlug') orgSlug: string, @Param('templeSlug') templeSlug: string) {
    return this.publicService.templeProfile(orgSlug, templeSlug);
  }

  @Get('temples/:templeSlug/campaigns')
  @ApiOperation({ summary: 'Campaigns (?status=LIVE|SCHEDULED|CLOSED, ?type)' })
  campaigns(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Query() query: PublicCampaignsQueryDto,
  ) {
    return this.publicService.campaignList(orgSlug, templeSlug, query);
  }

  @Get('temples/:templeSlug/campaigns/:campaignSlug')
  @ApiOperation({ summary: 'Campaign page: story, totals, progress, days left, donor wall, share links' })
  campaign(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Param('campaignSlug') campaignSlug: string,
  ) {
    return this.publicService.campaignDetail(orgSlug, templeSlug, campaignSlug);
  }

  @Post('temples/:templeSlug/campaigns/:campaignSlug/pledges')
  @OptionalAuth()
  @ApiBearerAuth('access-token')
  @Throttle(THROTTLE.pledge)
  @ApiOperation({ summary: 'Pledge support (no payment yet); optional login links it to the account' })
  pledge(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Param('campaignSlug') campaignSlug: string,
    @Body() dto: CreatePledgeDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.publicService.pledge(orgSlug, templeSlug, campaignSlug, dto, user);
  }

  @Get('temples/:templeSlug/events')
  @ApiOperation({ summary: 'Published events (?when=upcoming|past)' })
  events(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Query() query: PublicEventsQueryDto,
  ) {
    return this.publicService.eventList(orgSlug, templeSlug, query);
  }

  @Get('temples/:templeSlug/events/:eventSlug')
  @ApiOperation({ summary: 'Event page with spots left' })
  event(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Param('eventSlug') eventSlug: string,
  ) {
    return this.publicService.eventDetail(orgSlug, templeSlug, eventSlug);
  }

  @Post('temples/:templeSlug/events/:eventSlug/registrations')
  @OptionalAuth()
  @ApiBearerAuth('access-token')
  @Throttle(THROTTLE.publicWrite)
  @ApiOperation({ summary: 'Register for an event (409 EVENT_FULL, 409 for a phone already registered)' })
  register(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Param('eventSlug') eventSlug: string,
    @Body() dto: EventRegistrationDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.publicService.registerForEvent(orgSlug, templeSlug, eventSlug, dto, user);
  }

  @Get('temples/:templeSlug/halls')
  @ApiOperation({ summary: 'Bookable halls with slots and suggested donation' })
  halls(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.publicService.halls(orgSlug, templeSlug, query);
  }

  @Get('temples/:templeSlug/halls/:hallId/availability')
  @ApiOperation({ summary: '?month=YYYY-MM → AVAILABLE / BOOKED per date and slot' })
  availability(
    @Param('orgSlug') orgSlug: string,
    @Param('templeSlug') templeSlug: string,
    @Param('hallId', ParseUUIDPipe) hallId: string,
    @Query() query: AvailabilityQueryDto,
  ) {
    return this.publicService.hallAvailability(orgSlug, templeSlug, hallId, query);
  }
}
