import { Injectable } from '@nestjs/common';
import {
  AttendanceStatus,
  CampaignStatus,
  CampaignType,
  ExpenseStatus,
  HallBookingStatus,
  LeaveStatus,
  TempleMemberType,
  VolunteerApplicationStatus,
  VolunteerStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { TempleContext } from '../../../common/decorators/current-user.decorator';
import { toDateOnly, todayStr } from '../../../common/utils/dates';
import { ZERO } from '../../../common/utils/money';
import { InventoryService } from '../../inventory/services/inventory.service';

const UPCOMING_DAYS = 7;

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

/** Temple and organisation dashboards (§10.16). */
@Injectable()
export class DashboardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
  ) {}

  /** Only the sections the caller has permission for. */
  async temple(ctx: TempleContext) {
    const p = ctx.permissions;
    const templeId = ctx.temple.id;
    const date = todayStr();
    const out: Record<string, unknown> = { temple: { id: templeId, name: ctx.temple.name }, date };

    if (p.has('attendance.view')) {
      const [totalStaff, records] = await Promise.all([
        this.prisma.templeMember.count({ where: { templeId, memberType: TempleMemberType.STAFF, isActive: true } }),
        this.prisma.attendanceRecord.groupBy({
          by: ['status'],
          where: { templeId, date: toDateOnly(date) },
          _count: { _all: true },
        }),
      ]);
      const n = (s: AttendanceStatus) => records.find((r) => r.status === s)?._count._all ?? 0;
      const marked = records.reduce((sum, r) => sum + r._count._all, 0);
      out.attendance = {
        totalStaff,
        present: n(AttendanceStatus.PRESENT),
        late: n(AttendanceStatus.LATE),
        halfDay: n(AttendanceStatus.HALF_DAY),
        absent: n(AttendanceStatus.ABSENT),
        onLeave: n(AttendanceStatus.ON_LEAVE),
        notMarked: Math.max(0, totalStaff - marked),
      };
    }

    const pending: Record<string, number> = {};
    if (p.has('leave.approve')) {
      pending.leaves = await this.prisma.leaveRequest.count({ where: { templeId, status: LeaveStatus.PENDING } });
    }
    if (p.has('expense.approve')) {
      pending.expenses = await this.prisma.expense.count({ where: { templeId, status: ExpenseStatus.PENDING } });
    }
    if (p.has('campaign.review')) {
      pending.campaignRequests = await this.prisma.campaign.count({
        where: { templeId, type: CampaignType.PERSONAL, status: CampaignStatus.PENDING_APPROVAL },
      });
    }
    if (p.has('hall.booking.view')) {
      pending.hallBookings = await this.prisma.hallBooking.count({
        where: { templeId, status: HallBookingStatus.PENDING },
      });
    }
    if (p.has('volunteer.view')) {
      const [templeApps, campaignApps] = await Promise.all([
        this.prisma.templeVolunteer.count({ where: { templeId, status: VolunteerStatus.PENDING } }),
        this.prisma.campaignVolunteer.count({
          where: { campaign: { templeId }, status: VolunteerApplicationStatus.APPLIED },
        }),
      ]);
      pending.volunteerApplications = templeApps + campaignApps;
    }
    if (Object.keys(pending).length) out.pending = pending;

    if (p.has('inventory.view')) {
      out.lowStockCount = await this.prisma.inventoryItem.count({ where: this.inventory.lowStockWhere(templeId) });
    }
    if (p.has('campaign.view')) {
      out.liveCampaigns = await this.prisma.campaign.findMany({
        where: { templeId, status: CampaignStatus.LIVE },
        select: {
          id: true,
          title: true,
          slug: true,
          type: true,
          goalAmount: true,
          pledgedAmount: true,
          pledgeCount: true,
        },
        orderBy: { pledgedAmount: 'desc' },
      });
    }
    if (p.has('event.view')) {
      const now = new Date();
      out.upcomingEvents = await this.prisma.event.findMany({
        where: { templeId, startsAt: { gte: now, lte: new Date(now.getTime() + UPCOMING_DAYS * 86_400_000) } },
        select: {
          id: true,
          title: true,
          slug: true,
          type: true,
          startsAt: true,
          endsAt: true,
          venue: true,
          isPublished: true,
        },
        orderBy: { startsAt: 'asc' },
      });
    }
    return out;
  }

  /** Per temple: staff, today's attendance %, pending approvals, low stock, live campaigns, pledged total; plus totals. */
  async organization(organizationId: string) {
    const today = toDateOnly(todayStr());
    const temples = await this.prisma.temple.findMany({
      where: { organizationId },
      select: { id: true, name: true, slug: true, isActive: true, isPublished: true },
      orderBy: { name: 'asc' },
    });
    const ids = temples.map((t) => t.id);
    const inTemples = { templeId: { in: ids } };
    const [staff, present, leaves, expenses, requests, bookings, live, pledged, lowStock] = await Promise.all([
      this.prisma.templeMember.groupBy({
        by: ['templeId'],
        where: { ...inTemples, memberType: TempleMemberType.STAFF, isActive: true },
        _count: { _all: true },
      }),
      this.prisma.attendanceRecord.groupBy({
        by: ['templeId'],
        where: {
          ...inTemples,
          date: today,
          status: { in: [AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.HALF_DAY] },
        },
        _count: { _all: true },
      }),
      this.prisma.leaveRequest.groupBy({
        by: ['templeId'],
        where: { ...inTemples, status: LeaveStatus.PENDING },
        _count: { _all: true },
      }),
      this.prisma.expense.groupBy({
        by: ['templeId'],
        where: { ...inTemples, status: ExpenseStatus.PENDING },
        _count: { _all: true },
      }),
      this.prisma.campaign.groupBy({
        by: ['templeId'],
        where: { ...inTemples, type: CampaignType.PERSONAL, status: CampaignStatus.PENDING_APPROVAL },
        _count: { _all: true },
      }),
      this.prisma.hallBooking.groupBy({
        by: ['templeId'],
        where: { ...inTemples, status: HallBookingStatus.PENDING },
        _count: { _all: true },
      }),
      this.prisma.campaign.groupBy({
        by: ['templeId'],
        where: { ...inTemples, status: CampaignStatus.LIVE },
        _count: { _all: true },
      }),
      this.prisma.campaign.groupBy({ by: ['templeId'], where: inTemples, _sum: { pledgedAmount: true } }),
      Promise.all(
        ids.map(
          async (id) =>
            [id, await this.prisma.inventoryItem.count({ where: this.inventory.lowStockWhere(id) })] as const,
        ),
      ),
    ]);
    const count = (rows: { templeId: string; _count: { _all: number } }[], id: string) =>
      rows.find((r) => r.templeId === id)?._count._all ?? 0;
    const lowByTemple = new Map(lowStock);

    const rows = temples.map((t) => {
      const staffCount = count(staff, t.id);
      const presentCount = count(present, t.id);
      return {
        templeId: t.id,
        name: t.name,
        slug: t.slug,
        isActive: t.isActive,
        isPublished: t.isPublished,
        staffCount,
        presentToday: presentCount,
        todayAttendancePercent: percent(presentCount, staffCount),
        pendingApprovals: count(leaves, t.id) + count(expenses, t.id) + count(requests, t.id) + count(bookings, t.id),
        lowStockCount: lowByTemple.get(t.id) ?? 0,
        liveCampaigns: count(live, t.id),
        pledgedTotal: pledged.find((r) => r.templeId === t.id)?._sum.pledgedAmount ?? ZERO,
      };
    });
    const sum = (key: 'staffCount' | 'presentToday' | 'pendingApprovals' | 'lowStockCount' | 'liveCampaigns') =>
      rows.reduce((total, r) => total + r[key], 0);
    return {
      date: todayStr(),
      temples: rows,
      totals: {
        temples: rows.length,
        staffCount: sum('staffCount'),
        presentToday: sum('presentToday'),
        todayAttendancePercent: percent(sum('presentToday'), sum('staffCount')),
        pendingApprovals: sum('pendingApprovals'),
        lowStockCount: sum('lowStockCount'),
        liveCampaigns: sum('liveCampaigns'),
        pledgedTotal: rows.reduce((total, r) => total.plus(r.pledgedTotal), ZERO),
      },
    };
  }
}
