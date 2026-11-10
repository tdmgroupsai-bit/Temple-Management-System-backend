import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { HallBookingStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { APP_TIMEZONE, toDateOnly, todayStr } from '../../../common/utils/dates';
import { runExclusive } from '../../../common/utils/jobs';

/** 00:10 IST: APPROVED bookings dated before today become COMPLETED (§11.6). Idempotent. */
@Injectable()
export class HallJobsService {
  private readonly logger = new Logger(HallJobsService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('10 0 * * *', { name: 'hall-bookings-complete', timeZone: APP_TIMEZONE })
  async run(): Promise<void> {
    await runExclusive('hall-bookings-complete', this.logger, () => this.completePast());
  }

  async completePast(date: string = todayStr()): Promise<number> {
    const result = await this.prisma.hallBooking.updateMany({
      where: { status: HallBookingStatus.APPROVED, bookingDate: { lt: toDateOnly(date) } },
      data: { status: HallBookingStatus.COMPLETED },
    });
    if (result.count) this.logger.log(`Marked ${result.count} hall bookings completed`);
    return result.count;
  }
}
