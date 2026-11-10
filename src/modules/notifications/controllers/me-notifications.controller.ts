import { Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../../common/decorators/current-user.decorator';
import { ORG_ROLES, Roles } from '../../../common/decorators/roles.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { paginate } from '../../../common/utils/pagination';
import { PrismaService } from '../../../prisma/prisma.service';
import { MyNotificationsQueryDto, NotificationResponseDto } from '../dto/notification.dto';

const INBOX_SELECT = {
  id: true,
  channel: true,
  templateKey: true,
  title: true,
  body: true,
  payload: true,
  status: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

@ApiTags('me')
@ApiBearerAuth('access-token')
@Roles(...ORG_ROLES)
@Controller('me/notifications')
export class MeNotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'My in-app notifications (newest first)' })
  @ApiOkResponse({ type: NotificationResponseDto, isArray: true })
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: MyNotificationsQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      userId: user.userId,
      channel: NotificationChannel.IN_APP,
      ...(query.unread ? { readAt: null } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.notification.findMany({ where, select: INBOX_SELECT, orderBy: { createdAt: 'desc' }, ...args }),
      () => this.prisma.notification.count({ where }),
    );
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all my notifications read' })
  async readAll(@CurrentUser() user: AuthenticatedUser) {
    const result = await this.prisma.notification.updateMany({
      where: { userId: user.userId, channel: NotificationChannel.IN_APP, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one notification read' })
  @ApiOkResponse({ type: NotificationResponseDto })
  async read(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    const found = await this.prisma.notification.findFirst({
      where: { id, userId: user.userId, channel: NotificationChannel.IN_APP },
      select: { id: true, readAt: true },
    });
    if (!found) throw AppException.notFound('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: found.readAt ?? new Date() },
      select: INBOX_SELECT,
    });
  }
}
