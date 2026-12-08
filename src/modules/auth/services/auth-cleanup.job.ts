import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import { APP_TIMEZONE } from '../../../common/utils/dates';
import { runExclusive } from '../../../common/utils/jobs';

const THIRTY_DAYS_MS = 30 * 86_400_000;

/** 03:00 IST: delete expired OTP codes and refresh tokens older than 30 days (§12.4). Idempotent. */
@Injectable()
export class AuthCleanupJob {
  private readonly logger = new Logger(AuthCleanupJob.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('0 3 * * *', { name: 'auth-cleanup', timeZone: APP_TIMEZONE })
  async run(): Promise<void> {
    await runExclusive('auth-cleanup', this.logger, () => this.cleanup());
  }

  async cleanup(
    now: Date = new Date(),
  ): Promise<{ otpCodes: number; refreshTokens: number; passwordResets: number }> {
    const otp = await this.prisma.otpCode.deleteMany({ where: { expiresAt: { lt: now } } });
    const tokens = await this.prisma.refreshToken.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - THIRTY_DAYS_MS) } },
    });
    const resets = await this.prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: now } } });
    this.logger.log(
      `Deleted ${otp.count} expired OTP codes, ${tokens.count} old refresh tokens and ${resets.count} expired reset links`,
    );
    return { otpCodes: otp.count, refreshTokens: tokens.count, passwordResets: resets.count };
  }
}
