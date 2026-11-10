import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { NotificationStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { runExclusive } from '../../../common/utils/jobs';
import { MAX_ATTEMPTS, NotificationsService } from './notifications.service';

const BATCH_SIZE = 100;

/** Every minute: sends up to 100 PENDING rows; 3 attempts, then FAILED with lastError (§11.10). */
@Injectable()
export class NotificationWorkerService {
  private readonly logger = new Logger(NotificationWorkerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'notification-worker' })
  async run(): Promise<void> {
    await runExclusive('notification-worker', this.logger, () => this.processPending());
  }

  /** Idempotent: only PENDING rows are picked, and each row's outcome is written right after sending. */
  async processPending(): Promise<{ sent: number; failed: number }> {
    const rows = await this.prisma.notification.findMany({
      where: { status: NotificationStatus.PENDING },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
    });
    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      const attempts = row.attempts + 1;
      try {
        await this.notifications.deliver(row);
        await this.prisma.notification.update({
          where: { id: row.id },
          data: { status: NotificationStatus.SENT, attempts, sentAt: new Date(), lastError: null },
        });
        sent++;
      } catch (error) {
        const giveUp = attempts >= MAX_ATTEMPTS;
        await this.prisma.notification.update({
          where: { id: row.id },
          data: {
            attempts,
            lastError: (error as Error).message.slice(0, 1000),
            status: giveUp ? NotificationStatus.FAILED : NotificationStatus.PENDING,
          },
        });
        if (giveUp) failed++;
      }
    }
    return { sent, failed };
  }
}
