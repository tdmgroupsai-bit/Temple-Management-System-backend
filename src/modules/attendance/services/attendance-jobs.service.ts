import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AttendanceMethod, AttendanceStatus, LeaveStatus, OrganizationStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { APP_TIMEZONE, toDateOnly, todayStr } from '../../../common/utils/dates';
import { runExclusive } from '../../../common/utils/jobs';

/**
 * 23:55 IST: every active member with a default shift and no record and no approved leave today
 * gets an ABSENT record (§11.1). Idempotent: the (member, date) unique key skips existing rows.
 */
@Injectable()
export class AttendanceJobsService {
  private readonly logger = new Logger(AttendanceJobsService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('55 23 * * *', { name: 'attendance-mark-absent', timeZone: APP_TIMEZONE })
  async run(): Promise<void> {
    await runExclusive('attendance-mark-absent', this.logger, () => this.markAbsent());
  }

  async markAbsent(date: string = todayStr()): Promise<number> {
    const day = toDateOnly(date);
    const members = await this.prisma.templeMember.findMany({
      where: {
        isActive: true,
        defaultShiftId: { not: null },
        user: { isActive: true, isDeleted: false },
        temple: { isActive: true, organization: { status: OrganizationStatus.ACTIVE } },
        attendanceRecords: { none: { date: day } },
        leaveRequests: { none: { status: LeaveStatus.APPROVED, fromDate: { lte: day }, toDate: { gte: day } } },
      },
      select: { id: true, templeId: true, organizationId: true },
    });
    if (members.length === 0) return 0;
    const result = await this.prisma.attendanceRecord.createMany({
      data: members.map((m) => ({
        organizationId: m.organizationId,
        templeId: m.templeId,
        templeMemberId: m.id,
        date: day,
        status: AttendanceStatus.ABSENT,
        method: AttendanceMethod.MANUAL,
        note: 'Marked absent automatically (no check-in)',
      })),
      skipDuplicates: true,
    });
    this.logger.log(`Marked ${result.count} members absent for ${date}`);
    return result.count;
  }
}
