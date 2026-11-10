import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PaginationQueryDto, paginateArray } from '../../../common/utils/pagination';
import { PrismaService } from '../../../prisma/prisma.service';
import { DEPRECATED_DESCRIPTION } from '../../../common/permissions/permission-sync.service';
import {
  CreateDesignationDto,
  DeactivateDesignationQueryDto,
  DesignationResponseDto,
  ListDesignationsQueryDto,
  SetDesignationPermissionsDto,
  UpdateDesignationDto,
} from '../dto/designation.dto';
import { DesignationsService } from '../services/designations.service';

@ApiTags('rbac')
@ApiBearerAuth('access-token')
@Controller()
export class RbacController {
  constructor(
    private readonly designations: DesignationsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('permissions')
  @Roles(UserRole.SUPER_ADMIN, UserRole.TEMPLE_ADMIN)
  @ApiOperation({ summary: 'Permission catalog grouped by group (read-only; deprecated keys excluded)' })
  async permissions(@Query() query: PaginationQueryDto) {
    const rows = await this.prisma.permission.findMany({
      where: { OR: [{ description: null }, { description: { not: DEPRECATED_DESCRIPTION } }] },
      orderBy: [{ group: 'asc' }, { key: 'asc' }],
      select: { key: true, label: true, group: true, description: true, scope: true },
    });
    const groups = new Map<string, typeof rows>();
    for (const row of rows) groups.set(row.group, [...(groups.get(row.group) ?? []), row]);
    return paginateArray(
      query,
      [...groups.entries()].map(([group, permissions]) => ({ group, permissions })),
    );
  }

  @Get('designations')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Designations with memberCount and templeCount' })
  list(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListDesignationsQueryDto) {
    return this.designations.list(actor, query);
  }

  @Post('designations')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create a designation' })
  @ApiOkResponse({ type: DesignationResponseDto })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateDesignationDto) {
    return this.designations.create(actor, dto);
  }

  @Get('designations/:id')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOkResponse({ type: DesignationResponseDto })
  @ApiOperation({ summary: 'Get one designation with its permission keys' })
  get(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.designations.get(actor, id);
  }

  @Patch('designations/:id')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Rename, describe or reorder a designation' })
  @ApiOkResponse({ type: DesignationResponseDto })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDesignationDto,
  ) {
    return this.designations.update(actor, id, dto);
  }

  @Put('designations/:id/permissions')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Replace the permission set; applies immediately to everyone holding it' })
  @ApiOkResponse({ type: DesignationResponseDto })
  setPermissions(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetDesignationPermissionsDto,
  ) {
    return this.designations.setPermissions(actor, id, dto);
  }

  @Patch('designations/:id/deactivate')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Deactivate; 409 DESIGNATION_IN_USE while held unless ?reassignTo=' })
  @ApiOkResponse({ type: DesignationResponseDto })
  deactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DeactivateDesignationQueryDto,
  ) {
    return this.designations.deactivate(actor, id, query.reassignTo);
  }

  @Patch('designations/:id/reactivate')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOkResponse({ type: DesignationResponseDto })
  @ApiOperation({ summary: 'Reactivate a designation' })
  reactivate(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.designations.reactivate(actor, id);
  }
}
