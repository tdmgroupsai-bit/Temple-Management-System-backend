import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  CreateSuperAdminDto,
  ListOrgUsersQueryDto,
  ResetPasswordResponseDto,
  UpdateOrgProfileDto,
} from '../dto/organization.dto';
import { OrganizationService } from '../services/organization.service';

@ApiTags('organization')
@ApiBearerAuth('access-token')
@Roles(UserRole.SUPER_ADMIN)
@Controller('org')
export class OrganizationController {
  constructor(private readonly service: OrganizationService) {}

  @Get()
  @ApiOperation({ summary: 'My organisation profile' })
  getProfile(@CurrentUser() actor: AuthenticatedUser) {
    return this.service.getProfile(actor);
  }

  @Patch()
  @ApiOperation({ summary: 'Update the profile: legal name, registration, PAN, 80G, 12A, address, logo' })
  updateProfile(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpdateOrgProfileDto) {
    return this.service.updateProfile(actor, dto);
  }

  @Get('users')
  @ApiOperation({ summary: 'Users of my organisation (filters: role, isActive, q)' })
  listUsers(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListOrgUsersQueryDto) {
    return this.service.listUsers(actor, query);
  }

  @Post('super-admins')
  @ApiOperation({ summary: 'Add another Super Admin' })
  createSuperAdmin(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateSuperAdminDto) {
    return this.service.createSuperAdmin(actor, dto);
  }

  @Patch('users/:id/deactivate')
  @ApiOperation({ summary: 'Deactivate a user (not yourself); ends their sessions' })
  deactivate(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.setActive(actor, id, false);
  }

  @Patch('users/:id/reactivate')
  @ApiOperation({ summary: 'Reactivate a user' })
  reactivate(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.setActive(actor, id, true);
  }

  @Post('users/:id/reset-password')
  @ApiOperation({ summary: 'Set a temporary password (returned once), end sessions, notify the user' })
  @ApiOkResponse({ type: ResetPasswordResponseDto })
  resetPassword(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.resetPassword(actor, id);
  }
}
