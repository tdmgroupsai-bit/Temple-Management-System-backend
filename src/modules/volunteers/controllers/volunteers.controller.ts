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
  AddVolunteerDto,
  ListDevoteesQueryDto,
  ListVolunteersQueryDto,
  ReviewApplicationDto,
  UpdateVolunteerStatusDto,
} from '../dto/volunteer.dto';
import { VolunteersService } from '../services/volunteers.service';

@ApiTags('volunteers')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class VolunteersController {
  constructor(private readonly volunteers: VolunteersService) {}

  @Get('volunteers')
  @RequirePermission('volunteer.view')
  @ApiOperation({ summary: 'Volunteers (filters: status, skill, q)' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListVolunteersQueryDto) {
    return this.volunteers.list(ctx, query);
  }

  @Post('volunteers')
  @RequirePermission('volunteer.manage')
  @ApiOperation({ summary: 'Add a volunteer by phone (creates the devotee account if needed; ACTIVE)' })
  add(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: AddVolunteerDto) {
    return this.volunteers.add(actor, ctx, dto);
  }

  @Patch('volunteers/:id')
  @RequirePermission('volunteer.manage')
  @ApiOperation({ summary: 'Approve a pending application, deactivate or reject' })
  setStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVolunteerStatusDto,
  ) {
    return this.volunteers.setStatus(actor, ctx, id, dto);
  }

  @Get('campaigns/:campaignId/volunteers')
  @RequirePermission('volunteer.view')
  @ApiOperation({ summary: 'Volunteer applications for a campaign' })
  campaignVolunteers(
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Query() query: ListVolunteersQueryDto,
  ) {
    return this.volunteers.campaignVolunteers(ctx, campaignId, query);
  }

  @Patch('campaigns/:campaignId/volunteers/:applicationId')
  @RequirePermission('volunteer.manage')
  @ApiOperation({ summary: 'Approve or reject a campaign volunteer application' })
  reviewApplication(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: ReviewApplicationDto,
  ) {
    return this.volunteers.reviewApplication(actor, ctx, campaignId, applicationId, dto);
  }

  @Get('devotees')
  @RequirePermission('devotee.view')
  @ApiOperation({
    summary: 'Followers with source, follow date, pledge count/total here and phone (filters: q, source)',
  })
  devotees(@CurrentTemple() ctx: TempleContext, @Query() query: ListDevoteesQueryDto) {
    return this.volunteers.devotees(ctx, query);
  }
}
