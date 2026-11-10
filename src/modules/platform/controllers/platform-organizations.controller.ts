import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  CreateOrganizationDto,
  ListOrganizationsQueryDto,
  ReactivateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from '../dto/organization.dto';
import { PlatformOrganizationsService } from '../services/platform-organizations.service';

@ApiTags('platform')
@ApiBearerAuth('access-token')
@Roles(UserRole.PLATFORM_OWNER)
@Controller('platform/organizations')
export class PlatformOrganizationsController {
  constructor(private readonly service: PlatformOrganizationsService) {}

  @Post()
  @ApiOperation({ summary: 'Create an organisation and its first Super Admin (slug auto-generated)' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateOrganizationDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List organisations (filters: status, plan, search)' })
  findAll(@Query() query: ListOrganizationsQueryDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one organisation' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an organisation' })
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.service.update(actor, id, dto);
  }

  @Patch(':id/suspend')
  @ApiOperation({ summary: 'Suspend: ends every session in the organisation' })
  suspend(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendOrganizationDto,
  ) {
    return this.service.suspend(actor, id, dto);
  }

  @Patch(':id/reactivate')
  @ApiOperation({ summary: 'Reactivate a suspended organisation (individually deactivated users stay deactivated)' })
  reactivate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReactivateOrganizationDto,
  ) {
    return this.service.reactivate(actor, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive an organisation (the demo organisation cannot be archived)' })
  archive(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.archive(actor, id);
  }
}
