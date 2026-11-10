import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  CreateDonationCategoryDto,
  ListDonationCategoriesQueryDto,
  UpdateDonationCategoryDto,
} from '../../campaigns/dto/campaign.dto';
import { DonationCategoriesService } from '../../campaigns/services/donation-categories.service';

@ApiTags('organization')
@ApiBearerAuth('access-token')
@Roles(UserRole.SUPER_ADMIN)
@Controller('org/donation-categories')
export class OrgDonationCategoriesController {
  constructor(private readonly categories: DonationCategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'Organisation-wide donation categories' })
  list(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListDonationCategoriesQueryDto) {
    return this.categories.list(actor.organizationId!, null, query);
  }

  @Post()
  @ApiOperation({ summary: 'Add an organisation-wide donation category' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateDonationCategoryDto) {
    return this.categories.create(actor, actor.organizationId!, null, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit an organisation-wide donation category' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDonationCategoryDto,
  ) {
    return this.categories.update(actor, actor.organizationId!, null, id, dto);
  }
}
