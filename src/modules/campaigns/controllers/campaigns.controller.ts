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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequireAnyPermission, RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import {
  AddCampaignImageDto,
  ApproveCampaignDto,
  CampaignBodyDto,
  CampaignStatusActionDto,
  CreateDonationCategoryDto,
  ListCampaignsQueryDto,
  ListDonationCategoriesQueryDto,
  RejectCampaignDto,
  UpdateDonationCategoryDto,
  UpdatePersonalCampaignDto,
  UpdatePledgeStatusDto,
} from '../dto/campaign.dto';
import { CampaignsService } from '../services/campaigns.service';
import { DonationCategoriesService } from '../services/donation-categories.service';
import { PledgesService } from '../services/pledges.service';

@ApiTags('campaigns')
@ApiBearerAuth('access-token')
@Controller('temples/:templeId')
export class CampaignsController {
  constructor(
    private readonly campaigns: CampaignsService,
    private readonly categories: DonationCategoriesService,
    private readonly pledges: PledgesService,
  ) {}

  @Get('donation-categories')
  @RequirePermission('campaign.view')
  @ApiOperation({ summary: 'Org-wide and temple-specific donation categories' })
  listCategories(@CurrentTemple() ctx: TempleContext, @Query() query: ListDonationCategoriesQueryDto) {
    return this.categories.list(ctx.temple.organizationId, ctx.temple.id, query, true);
  }

  @Post('donation-categories')
  @RequirePermission('campaign.manage')
  @ApiOperation({ summary: 'Add a temple-specific donation category' })
  createCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: CreateDonationCategoryDto,
  ) {
    return this.categories.create(actor, ctx.temple.organizationId, ctx.temple.id, dto);
  }

  @Patch('donation-categories/:id')
  @RequirePermission('campaign.manage')
  @ApiOperation({ summary: 'Edit a temple-specific donation category' })
  updateCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDonationCategoryDto,
  ) {
    return this.categories.update(actor, ctx.temple.organizationId, ctx.temple.id, id, dto);
  }

  @Get('campaigns')
  @RequirePermission('campaign.view')
  @ApiOperation({ summary: 'Campaigns with goal, pledged totals and creator (filters: type, status, occasion, q)' })
  list(@CurrentTemple() ctx: TempleContext, @Query() query: ListCampaignsQueryDto) {
    return this.campaigns.list(ctx, query);
  }

  @Get('campaign-requests')
  @RequirePermission('campaign.review')
  @ApiOperation({ summary: 'Personal campaigns waiting for approval, oldest first' })
  requests(@CurrentTemple() ctx: TempleContext, @Query() query: PaginationQueryDto) {
    return this.campaigns.requests(ctx, query);
  }

  @Post('campaigns')
  @RequirePermission('campaign.manage')
  @ApiOperation({ summary: 'Create a temple campaign (DRAFT)' })
  create(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: CampaignBodyDto) {
    return this.campaigns.createTemple(actor, ctx, dto);
  }

  @Get('campaigns/:campaignId')
  @RequirePermission('campaign.view')
  @ApiOperation({ summary: 'Campaign with images, status history and volunteer count' })
  get(@CurrentTemple() ctx: TempleContext, @Param('campaignId', ParseUUIDPipe) campaignId: string) {
    return this.campaigns.get(ctx, campaignId);
  }

  @Patch('campaigns/:campaignId')
  @RequireAnyPermission('campaign.manage', 'campaign.review')
  @ApiOperation({ summary: 'Edit: temple campaigns need campaign.manage; personal ones campaign.review while pending' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: UpdatePersonalCampaignDto,
  ) {
    return this.campaigns.updateFromTemple(actor, ctx, campaignId, dto);
  }

  @Patch('campaigns/:campaignId/status')
  @RequireAnyPermission('campaign.manage', 'campaign.review')
  @ApiOperation({ summary: 'PUBLISH (temple, campaign.manage) / PAUSE / RESUME / CLOSE' })
  changeStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: CampaignStatusActionDto,
  ) {
    return this.campaigns.changeStatus(actor, ctx, campaignId, dto);
  }

  @Post('campaigns/:campaignId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('campaign.review')
  @ApiOperation({ summary: 'Approve a PENDING_APPROVAL personal campaign' })
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: ApproveCampaignDto,
  ) {
    return this.campaigns.approve(actor, ctx, campaignId, dto);
  }

  @Post('campaigns/:campaignId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('campaign.review')
  @ApiOperation({ summary: 'Reject a personal campaign with a reason' })
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: RejectCampaignDto,
  ) {
    return this.campaigns.reject(actor, ctx, campaignId, dto);
  }

  @Post('campaigns/:campaignId/images')
  @RequirePermission('campaign.manage')
  @ApiOperation({ summary: 'Add a gallery image to a campaign (an uploaded CAMPAIGN_IMAGE file)' })
  addImage(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() dto: AddCampaignImageDto,
  ) {
    return this.campaigns.addImage(actor, ctx, campaignId, dto);
  }

  @Delete('campaigns/:campaignId/images/:imageId')
  @RequirePermission('campaign.manage')
  @ApiOperation({ summary: 'Remove a campaign gallery image' })
  removeImage(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.campaigns.removeImage(actor, ctx, campaignId, imageId);
  }

  @Get('campaigns/:campaignId/pledges')
  @RequirePermission('pledge.view')
  @ApiOperation({ summary: 'Pledges with full contact details' })
  campaignPledges(
    @CurrentTemple() ctx: TempleContext,
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.campaigns.pledges(ctx, campaignId, query);
  }

  @Patch('pledges/:pledgeId')
  @RequirePermission('pledge.manage')
  @ApiOperation({ summary: 'Mark a pledge REMINDED or CANCELLED (cancelling updates campaign totals)' })
  updatePledge(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('pledgeId', ParseUUIDPipe) pledgeId: string,
    @Body() dto: UpdatePledgeStatusDto,
  ) {
    return this.pledges.updateStatus(actor, ctx, pledgeId, dto);
  }
}
