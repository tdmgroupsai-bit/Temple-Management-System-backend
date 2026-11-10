import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { ORG_ROLES, Roles } from '../../../common/decorators/roles.decorator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import {
  CreatePersonalCampaignDto,
  ListCampaignsQueryDto,
  UpdatePersonalCampaignDto,
} from '../../campaigns/dto/campaign.dto';
import { CampaignsService } from '../../campaigns/services/campaigns.service';
import { PledgesService } from '../../campaigns/services/pledges.service';
import { HallBookingRequestDto } from '../../halls/dto/hall.dto';
import { HallBookingsService } from '../../halls/services/hall-bookings.service';
import { CampaignApplicationDto, MyVolunteerProfileDto } from '../../volunteers/dto/volunteer.dto';
import { VolunteersService } from '../../volunteers/services/volunteers.service';
import { UpdateMyProfileDto } from '../dto/devotee.dto';
import { DevoteesService } from '../services/devotees.service';

/** Devotee self-service (§10.14): any role except PLATFORM_OWNER. */
@ApiTags('me')
@ApiBearerAuth('access-token')
@Roles(...ORG_ROLES)
@Controller('me')
export class MeController {
  constructor(
    private readonly devotees: DevoteesService,
    private readonly campaigns: CampaignsService,
    private readonly pledges: PledgesService,
    private readonly bookings: HallBookingsService,
    private readonly volunteers: VolunteersService,
  ) {}

  // ---- profile + temples ----------------------------------------------------

  @Get('profile')
  @ApiOperation({ summary: 'My user and devotee profile (created on first use)' })
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.devotees.getProfile(user);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Name, avatar, city, address, DOB, anniversary, language, opt-ins' })
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateMyProfileDto) {
    return this.devotees.updateProfile(user, dto);
  }

  @Get('temples')
  @ApiOperation({ summary: 'My Temples: followed temples, my live campaigns and pending bookings there' })
  myTemples(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.devotees.myTemples(user, query);
  }

  @Post('temples/:templeId/follow')
  @ApiOperation({ summary: 'Follow a published temple of my organisation' })
  follow(@CurrentUser() user: AuthenticatedUser, @Param('templeId', ParseUUIDPipe) templeId: string) {
    return this.devotees.follow(user, templeId);
  }

  @Delete('temples/:templeId/follow')
  @ApiOperation({ summary: 'Unfollow a temple' })
  unfollow(@CurrentUser() user: AuthenticatedUser, @Param('templeId', ParseUUIDPipe) templeId: string) {
    return this.devotees.unfollow(user, templeId);
  }

  // ---- personal campaigns ---------------------------------------------------

  @Post('campaigns')
  @ApiOperation({ summary: 'Request a personal campaign (PENDING_APPROVAL; acceptTerms required)' })
  createCampaign(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreatePersonalCampaignDto) {
    return this.campaigns.createPersonal(user, dto);
  }

  @Get('campaigns')
  @ApiOperation({ summary: 'My personal campaigns, any status' })
  myCampaigns(@CurrentUser() user: AuthenticatedUser, @Query() query: ListCampaignsQueryDto) {
    return this.campaigns.myList(user, query);
  }

  @Get('campaigns/:id')
  @ApiOperation({ summary: 'My campaign: totals, history, pledges without contact details, approved volunteers' })
  myCampaign(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.myGet(user, id);
  }

  @Patch('campaigns/:id')
  @ApiOperation({ summary: 'Edit (resubmits a rejected one; after approval only story and images: FIELD_LOCKED)' })
  updateCampaign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePersonalCampaignDto,
  ) {
    return this.campaigns.myUpdate(user, id, dto);
  }

  @Post('campaigns/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel while PENDING_APPROVAL or REJECTED' })
  cancelCampaign(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.myCancel(user, id);
  }

  // ---- pledges --------------------------------------------------------------

  @Get('pledges')
  @ApiOperation({ summary: 'My pledges' })
  myPledges(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.pledges.myList(user, query);
  }

  @Post('pledges/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a PLEDGED or REMINDED pledge (updates the campaign totals)' })
  cancelPledge(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pledges.myCancel(user, id);
  }

  // ---- hall bookings --------------------------------------------------------

  @Post('hall-bookings')
  @ApiOperation({ summary: 'Request a hall slot (tomorrow to 365 days; 409 HALL_SLOT_TAKEN if already booked)' })
  requestBooking(@CurrentUser() user: AuthenticatedUser, @Body() dto: HallBookingRequestDto) {
    return this.bookings.request(user, dto);
  }

  @Get('hall-bookings')
  @ApiOperation({ summary: 'My hall booking requests' })
  myBookings(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.bookings.myList(user, query);
  }

  @Post('hall-bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a PENDING booking, or an APPROVED one dated in the future' })
  cancelBooking(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.myCancel(user, id);
  }

  // ---- volunteering ---------------------------------------------------------

  @Get('volunteer')
  @ApiOperation({ summary: 'My volunteer profile, temples and campaign applications' })
  myVolunteer(@CurrentUser() user: AuthenticatedUser) {
    return this.volunteers.myProfile(user);
  }

  @Put('volunteer')
  @ApiOperation({ summary: 'Create or update my volunteer profile' })
  upsertVolunteer(@CurrentUser() user: AuthenticatedUser, @Body() dto: MyVolunteerProfileDto) {
    return this.volunteers.upsertMyProfile(user, dto);
  }

  @Post('volunteer/temples/:templeId')
  @ApiOperation({ summary: 'Apply to volunteer at a temple (PENDING)' })
  applyTemple(@CurrentUser() user: AuthenticatedUser, @Param('templeId', ParseUUIDPipe) templeId: string) {
    return this.volunteers.applyToTemple(user, templeId);
  }

  @Post('volunteer/campaigns/:campaignId')
  @ApiOperation({ summary: 'Apply to help a LIVE or SCHEDULED campaign (APPLIED)' })
  applyCampaign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: CampaignApplicationDto,
  ) {
    return this.volunteers.applyToCampaign(user, campaignId, dto);
  }

  @Post('volunteer/campaigns/:campaignId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw my campaign volunteer application' })
  withdraw(@CurrentUser() user: AuthenticatedUser, @Param('campaignId', ParseUUIDPipe) campaignId: string) {
    return this.volunteers.withdrawFromCampaign(user, campaignId);
  }

  @Get('event-registrations')
  @ApiOperation({ summary: 'My event registrations' })
  myEventRegistrations(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.devotees.myEventRegistrations(user, query);
  }
}
