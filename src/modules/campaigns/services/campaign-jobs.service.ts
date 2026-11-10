import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CampaignStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { APP_TIMEZONE, toDateOnly, todayStr } from '../../../common/utils/dates';
import { runExclusive } from '../../../common/utils/jobs';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CampaignsService } from './campaigns.service';

/**
 * 00:05 IST (§11.4, §12.4): SCHEDULED campaigns whose startDate ≤ today go LIVE; LIVE/PAUSED ones
 * whose endDate < today close. Idempotent: each run only touches campaigns still in the old status.
 */
@Injectable()
export class CampaignJobsService {
  private readonly logger = new Logger(CampaignJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly campaigns: CampaignsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron('5 0 * * *', { name: 'campaign-status', timeZone: APP_TIMEZONE })
  async run(): Promise<void> {
    await runExclusive('campaign-status', this.logger, () => this.updateStatuses());
  }

  async updateStatuses(date: string = todayStr()): Promise<{ started: number; closed: number }> {
    const today = toDateOnly(date);
    const toStart = await this.prisma.campaign.findMany({
      where: { status: CampaignStatus.SCHEDULED, startDate: { lte: today } },
    });
    for (const campaign of toStart) {
      await this.prisma.$transaction((tx) =>
        this.campaigns.transition(tx, campaign, 'START', null, 'Start date reached'),
      );
    }
    // After the starts, so a campaign that started and ended while nobody looked closes in the same run.
    const toClose = await this.prisma.campaign.findMany({
      where: { status: { in: [CampaignStatus.LIVE, CampaignStatus.PAUSED] }, endDate: { lt: today } },
    });
    for (const campaign of toClose) {
      await this.prisma.$transaction(async (tx) => {
        await this.campaigns.transition(tx, campaign, 'EXPIRE', null, 'End date passed');
        await this.notifications.notifyUsers(
          'campaign.closed',
          campaign.organizationId,
          [campaign.createdById],
          { title: campaign.title, pledgedAmount: campaign.pledgedAmount.toFixed(2) },
          tx,
        );
      });
    }
    if (toStart.length || toClose.length)
      this.logger.log(`Campaigns started: ${toStart.length}, closed: ${toClose.length}`);
    return { started: toStart.length, closed: toClose.length };
  }
}
