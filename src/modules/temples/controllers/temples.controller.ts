import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { ORG_ROLES, Roles } from '../../../common/decorators/roles.decorator';
import { TempleAccessService } from '../../../common/permissions/temple-access.service';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import {
  AddTempleAdminDto,
  AddTempleImageDto,
  CreateTempleDto,
  ListTemplesQueryDto,
  SetTempleDesignationsDto,
  UpdateTempleDto,
} from '../dto/temple.dto';
import { TemplesService } from '../services/temples.service';

@ApiTags('temples')
@ApiBearerAuth('access-token')
@Controller('temples')
export class TemplesController {
  constructor(
    private readonly temples: TemplesService,
    private readonly access: TempleAccessService,
  ) {}

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create a temple (plan limit; adds attendance settings, designations, default categories)' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateTempleDto) {
    return this.temples.create(actor, dto);
  }

  @Get()
  @Roles(...ORG_ROLES)
  @ApiOperation({ summary: 'Super Admin: all temples; others: temples where they are members' })
  list(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListTemplesQueryDto) {
    return this.temples.list(actor, query);
  }

  @Get(':templeId')
  @RequirePermission('temple.view')
  @ApiOperation({ summary: 'Temple profile and settings' })
  get(@CurrentTemple() ctx: TempleContext) {
    return this.temples.get(ctx);
  }

  @Patch(':templeId')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Edit the temple profile (slug only by Super Admin)' })
  update(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext, @Body() dto: UpdateTempleDto) {
    return this.temples.update(actor, ctx, dto);
  }

  @Patch(':templeId/publish')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Show the temple on the public website' })
  publish(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext) {
    return this.temples.setPublished(actor, ctx, true);
  }

  @Patch(':templeId/unpublish')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Hide the temple from the public website' })
  unpublish(@CurrentUser() actor: AuthenticatedUser, @CurrentTemple() ctx: TempleContext) {
    return this.temples.setPublished(actor, ctx, false);
  }

  @Patch(':templeId/deactivate')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Deactivate a temple (its staff lose access)' })
  async deactivate(@CurrentUser() actor: AuthenticatedUser, @Param('templeId') templeId: string) {
    return this.temples.setActive(actor, await this.access.resolve(actor, templeId, { requireAccess: false }), false);
  }

  @Patch(':templeId/reactivate')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Reactivate a temple (plan limit applies)' })
  async reactivate(@CurrentUser() actor: AuthenticatedUser, @Param('templeId') templeId: string) {
    return this.temples.setActive(actor, await this.access.resolve(actor, templeId, { requireAccess: false }), true);
  }

  @Post(':templeId/images')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Add a gallery image (an uploaded TEMPLE_IMAGE file)' })
  addImage(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Body() dto: AddTempleImageDto,
  ) {
    return this.temples.addImage(actor, ctx, dto);
  }

  @Delete(':templeId/images/:imageId')
  @RequirePermission('temple.update')
  @ApiOperation({ summary: 'Remove a gallery image' })
  removeImage(
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTemple() ctx: TempleContext,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.temples.removeImage(actor, ctx, imageId);
  }

  @Get(':templeId/admins')
  @RequirePermission('temple.view')
  @ApiOperation({ summary: 'Active admins of the temple' })
  listAdmins(@CurrentTemple() ctx: TempleContext, @Query() query: PaginationQueryDto) {
    return this.temples.listAdmins(ctx, query);
  }

  @Post(':templeId/admins')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create a TEMPLE_ADMIN (email, firstName, password…) or attach one ({ userId })' })
  async addAdmin(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('templeId') templeId: string,
    @Body() dto: AddTempleAdminDto,
  ) {
    return this.temples.addAdmin(actor, await this.access.resolve(actor, templeId, { requireAccess: false }), dto);
  }

  @Delete(':templeId/admins/:userId')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Deactivate an admin membership (409 LAST_TEMPLE_ADMIN for the last one)' })
  async removeAdmin(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('templeId') templeId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.temples.removeAdmin(
      actor,
      await this.access.resolve(actor, templeId, { requireAccess: false }),
      userId,
    );
  }

  @Get(':templeId/designations')
  @RequirePermission('staff.manage')
  @ApiOperation({ summary: 'Designations enabled for this temple (Super Admin, or staff.manage)' })
  listDesignations(@CurrentTemple() ctx: TempleContext, @Query() query: PaginationQueryDto) {
    return this.temples.listDesignations(ctx, query);
  }

  @Put(':templeId/designations')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Replace the enabled set (409 DESIGNATION_IN_USE when dropping a held one)' })
  async setDesignations(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('templeId') templeId: string,
    @Body() dto: SetTempleDesignationsDto,
  ) {
    return this.temples.setDesignations(
      actor,
      await this.access.resolve(actor, templeId, { requireAccess: false }),
      dto,
    );
  }
}
