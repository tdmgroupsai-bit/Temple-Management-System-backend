import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { OrganizationStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionService } from '../../../common/permissions/permission.service';
import { APP_TIMEZONE, startOfDayInstant, todayStr } from '../../../common/utils/dates';
import { runExclusive } from '../../../common/utils/jobs';
import { formatQuantity } from '../../../common/utils/money';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { InventoryService } from './inventory.service';

const DIGEST_KEY = 'stock.low_digest';

/**
 * 08:00 IST: one low-stock digest per temple to users with inventory.manage (§11.2). Idempotent:
 * a temple that already got today's digest is skipped, so a re-run or restart sends nothing twice.
 */
@Injectable()
export class LowStockJob {
  private readonly logger = new Logger(LowStockJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron('0 8 * * *', { name: 'low-stock-digest', timeZone: APP_TIMEZONE })
  async run(): Promise<void> {
    await runExclusive('low-stock-digest', this.logger, () => this.sendDigests());
  }

  async sendDigests(date: string = todayStr()): Promise<number> {
    const temples = await this.prisma.temple.findMany({
      where: { isActive: true, organization: { status: OrganizationStatus.ACTIVE } },
      select: { id: true, name: true, organizationId: true },
    });
    let sent = 0;
    for (const temple of temples) {
      const items = await this.prisma.inventoryItem.findMany({
        where: this.inventory.lowStockWhere(temple.id),
        select: { name: true, unit: true, currentQuantity: true },
        orderBy: { name: 'asc' },
      });
      if (items.length === 0) continue;
      const already = await this.prisma.notification.findFirst({
        where: {
          templateKey: DIGEST_KEY,
          organizationId: temple.organizationId,
          createdAt: { gte: startOfDayInstant(date) },
          payload: { path: ['templeId'], equals: temple.id },
        },
        select: { id: true },
      });
      if (already) continue;
      const recipients = await this.permissions.usersWithPermission(temple.id, 'inventory.manage');
      await this.notifications.notifyUsers(DIGEST_KEY, temple.organizationId, recipients, {
        templeId: temple.id,
        templeName: temple.name,
        date,
        count: items.length,
        items: items.map((i) => `${i.name} (${formatQuantity(i.currentQuantity)} ${i.unit})`).join(', '),
      });
      sent++;
    }
    if (sent) this.logger.log(`Sent ${sent} low-stock digests`);
    return sent;
  }
}
