import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, UserRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentTemple,
  CurrentUser,
  TempleContext,
} from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AuditLogsQueryDto, TempleAuditLogsQueryDto } from '../dto/audit.dto';
import { AuditService } from '../services/audit.service';

@ApiTags('audit')
@ApiBearerAuth('access-token')
@Controller()
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('audit-logs')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Organisation audit log (filters: templeId, actorId, entityType, action, from, to)' })
  orgLogs(@CurrentUser() actor: AuthenticatedUser, @Query() query: AuditLogsQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      organizationId: actor.organizationId!,
      ...(query.templeId ? { templeId: query.templeId } : {}),
    };
    return this.audit.list(where, query);
  }

  @Get('temples/:templeId/audit-logs')
  @RequirePermission('audit.view')
  @ApiOperation({ summary: 'Temple audit log (filters: actorId, entityType, action, from, to)' })
  templeLogs(@CurrentTemple() ctx: TempleContext, @Query() query: TempleAuditLogsQueryDto) {
    return this.audit.list({ templeId: ctx.temple.id }, query, ctx.permissions);
  }
}
