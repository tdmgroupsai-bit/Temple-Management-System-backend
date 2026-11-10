import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { PlatformOrganizationsService } from '../services/platform-organizations.service';
import {
  CreateOrganizationDto,
  ListOrganizationsQueryDto,
  ReactivateOrganizationDto,
  SuspendOrganizationDto,
  UpdateOrganizationDto,
} from '../dto/organization.dto';

@ApiTags('platform')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.PLATFORM_OWNER)
@Controller('platform/organizations')
export class PlatformOrganizationsController {
  constructor(private readonly service: PlatformOrganizationsService) {}

  @Post()
  @ApiOperation({ summary: 'Create an organisation and its first Super Admin' })
  create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateOrganizationDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List organisations' })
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
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOrganizationDto) {
    return this.service.update(id, dto);
  }

  @Patch(':id/suspend')
  @ApiOperation({ summary: 'Suspend an organisation and end every session in it' })
  suspend(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SuspendOrganizationDto) {
    return this.service.suspend(id, dto);
  }

  @Patch(':id/reactivate')
  @ApiOperation({ summary: 'Reactivate a suspended organisation' })
  reactivate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReactivateOrganizationDto) {
    return this.service.reactivate(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive an organisation (the demo organisation cannot be archived)' })
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.archive(id);
  }
}
