import { Injectable, StreamableFile } from '@nestjs/common';
import { AttendanceStatus, ExpenseStatus, HallBookingStatus, Prisma, TempleMemberType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { currentMonth, fromDateOnly, monthRange, todayStr } from '../../../common/utils/dates';
import { SheetSpec, xlsxFile } from '../../../common/utils/excel';
import { ZERO } from '../../../common/utils/money';
import { dateOnlyRange, instantRange } from '../../../common/utils/query';
import { displayName } from '../../../common/utils/user-summary';
import { STATUS_CODE } from '../../attendance/attendance-rules';
import {
  AttendanceReportQueryDto,
  CampaignsReportQueryDto,
  ExpensesReportQueryDto,
  HallBookingsReportQueryDto,
  ReportName,
  StockMovementsReportQueryDto,
  StockReportQueryDto,
} from '../dto/report.dto';

/** A temple, or every temple of an organisation (org reports add a templeId column). */
export interface ReportScope {
  organizationId: string;
  templeId?: string;
}

type Row = Record<string, unknown>;
type Column = SheetSpec['columns'][number];

interface ReportResult {
  report: ReportName;
  filters: Record<string, unknown>;
  sheets: { name: string; columns: Column[]; rows: Row[] }[];
  summary?: Record<string, unknown>;
}

const TEMPLE_COLUMNS: Column[] = [
  { header: 'Temple ID', key: 'templeId', width: 38 },
  { header: 'Temple', key: 'templeName', width: 28 },
];

/** Excel cells: Decimals as numbers; @db.Date values (UTC midnight) as "YYYY-MM-DD", other dates as ISO. */
function excelValue(value: unknown): unknown {
  if (Prisma.Decimal.isDecimal(value)) return Number(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  return value;
}

function defaultRange(from?: string, to?: string) {
  return { from: from ?? `${currentMonth()}-01`, to: to ?? todayStr() };
}

/** Reports (§10.16) for one temple or a whole organisation; JSON or `?format=xlsx`. */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private templeWhere(scope: ReportScope) {
    return scope.templeId ? { templeId: scope.templeId } : { temple: { organizationId: scope.organizationId } };
  }

  private async templeNames(scope: ReportScope): Promise<Map<string, string>> {
    const temples = await this.prisma.temple.findMany({
      where: scope.templeId ? { id: scope.templeId } : { organizationId: scope.organizationId },
      select: { id: true, name: true },
    });
    return new Map(temples.map((t) => [t.id, t.name]));
  }

  /** Runs a report and returns JSON, or an .xlsx download when `format=xlsx`. */
  async run(name: ReportName, scope: ReportScope, query: Record<string, unknown>): Promise<unknown> {
    const result = await this.build(name, scope, query);
    if (query.format === 'xlsx') return this.toXlsx(result, scope);
    const [main, ...extra] = result.sheets;
    return {
      report: result.report,
      filters: result.filters,
      ...(result.summary ? { summary: result.summary } : {}),
      rows: main.rows,
      ...Object.fromEntries(extra.map((s) => [s.name, s.rows])),
    };
  }

  private build(name: ReportName, scope: ReportScope, query: Record<string, unknown>): Promise<ReportResult> {
    switch (name) {
      case 'attendance':
        return this.attendance(scope, query as AttendanceReportQueryDto);
      case 'stock':
        return this.stock(scope, query as StockReportQueryDto);
      case 'stock-movements':
        return this.stockMovements(scope, query as StockMovementsReportQueryDto);
      case 'expenses':
        return this.expenses(scope, query as ExpensesReportQueryDto);
      case 'campaigns':
        return this.campaigns(scope, query as CampaignsReportQueryDto);
      case 'hall-bookings':
        return this.hallBookings(scope, query as HallBookingsReportQueryDto);
    }
  }

  private async toXlsx(result: ReportResult, scope: ReportScope): Promise<StreamableFile> {
    const suffix = scope.templeId ?? 'org';
    return xlsxFile(
      `${result.report}-${suffix}-${todayStr()}.xlsx`,
      result.sheets.map((sheet) => ({
        name: sheet.name,
        columns: sheet.columns,
        rows: sheet.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, excelValue(v)]))),
      })),
    );
  }

  // ---- attendance -----------------------------------------------------------

  private async attendance(scope: ReportScope, query: AttendanceReportQueryDto): Promise<ReportResult> {
    const month = query.month ?? currentMonth();
    const { from, to } = monthRange(month);
    const names = await this.templeNames(scope);
    const [members, counts] = await Promise.all([
      this.prisma.templeMember.findMany({
        where: {
          ...this.templeWhere(scope),
          memberType: TempleMemberType.STAFF,
          OR: [{ isActive: true }, { attendanceRecords: { some: { date: dateOnlyRange(from, to) } } }],
        },
        select: {
          id: true,
          templeId: true,
          employeeCode: true,
          user: { select: { firstName: true, lastName: true } },
          designation: { select: { name: true } },
        },
        orderBy: [{ templeId: 'asc' }, { user: { firstName: 'asc' } }],
      }),
      this.prisma.attendanceRecord.groupBy({
        by: ['templeMemberId', 'status'],
        where: { ...this.templeWhere(scope), date: dateOnlyRange(from, to) },
        _count: { _all: true },
      }),
    ]);
    const byMember = new Map<string, Partial<Record<AttendanceStatus, number>>>();
    for (const c of counts) {
      byMember.set(c.templeMemberId, { ...(byMember.get(c.templeMemberId) ?? {}), [c.status]: c._count._all });
    }
    const rows = members.map((m) => {
      const totals = byMember.get(m.id) ?? {};
      const codes = Object.fromEntries(
        (Object.keys(STATUS_CODE) as AttendanceStatus[]).map((s) => [STATUS_CODE[s], totals[s] ?? 0]),
      );
      return {
        templeId: m.templeId,
        templeName: names.get(m.templeId),
        memberId: m.id,
        name: displayName(m.user),
        employeeCode: m.employeeCode,
        designation: m.designation?.name ?? null,
        ...codes,
        presentDays: (totals.PRESENT ?? 0) + (totals.LATE ?? 0) + (totals.HALF_DAY ?? 0),
      };
    });
    return {
      report: 'attendance',
      filters: { month },
      sheets: [
        {
          name: 'attendance',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Name', key: 'name', width: 24 },
            { header: 'Code', key: 'employeeCode' },
            { header: 'Designation', key: 'designation', width: 18 },
            ...Object.values(STATUS_CODE).map((c) => ({ header: c, key: c, width: 6 })),
            { header: 'Present days', key: 'presentDays' },
          ],
          rows,
        },
      ],
    };
  }

  // ---- stock ----------------------------------------------------------------

  private async stock(scope: ReportScope, _query: StockReportQueryDto): Promise<ReportResult> {
    const names = await this.templeNames(scope);
    const items = await this.prisma.inventoryItem.findMany({
      where: { ...this.templeWhere(scope), isActive: true },
      include: { category: { select: { name: true } } },
      orderBy: [{ templeId: 'asc' }, { name: 'asc' }],
    });
    const lastPrices = await this.prisma.purchaseItem.findMany({
      where: { itemId: { in: items.map((i) => i.id) } },
      orderBy: [{ purchase: { purchaseDate: 'desc' } }, { purchase: { createdAt: 'desc' } }],
      distinct: ['itemId'],
      select: { itemId: true, unitPrice: true },
    });
    const priceByItem = new Map(lastPrices.map((p) => [p.itemId, p.unitPrice]));
    let totalValue = ZERO;
    const rows = items.map((item) => {
      const lastPurchasePrice = priceByItem.get(item.id) ?? null;
      const stockValue = lastPurchasePrice ? item.currentQuantity.times(lastPurchasePrice).toDecimalPlaces(2) : null;
      if (stockValue) totalValue = totalValue.plus(stockValue);
      return {
        templeId: item.templeId,
        templeName: names.get(item.templeId),
        itemId: item.id,
        name: item.name,
        category: item.category.name,
        unit: item.unit,
        currentQuantity: item.currentQuantity,
        reorderLevel: item.reorderLevel,
        lowStock: item.reorderLevel !== null && item.currentQuantity.lte(item.reorderLevel),
        lastPurchasePrice,
        stockValue,
      };
    });
    return {
      report: 'stock',
      filters: {},
      summary: { itemCount: rows.length, totalValue },
      sheets: [
        {
          name: 'stock',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Item', key: 'name', width: 24 },
            { header: 'Category', key: 'category', width: 20 },
            { header: 'Unit', key: 'unit' },
            { header: 'Quantity', key: 'currentQuantity' },
            { header: 'Reorder level', key: 'reorderLevel' },
            { header: 'Low stock', key: 'lowStock' },
            { header: 'Last purchase price', key: 'lastPurchasePrice', width: 20 },
            { header: 'Stock value', key: 'stockValue', width: 16 },
          ],
          rows,
        },
      ],
    };
  }

  // ---- stock movements ------------------------------------------------------

  private async stockMovements(scope: ReportScope, query: StockMovementsReportQueryDto): Promise<ReportResult> {
    const { from, to } = defaultRange(query.from, query.to);
    const names = await this.templeNames(scope);
    const movements = await this.prisma.stockMovement.findMany({
      where: {
        ...this.templeWhere(scope),
        createdAt: instantRange(from, to),
        ...(query.type ? { type: query.type } : {}),
      },
      include: {
        item: { select: { name: true, unit: true } },
        performedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const rows = movements.map((m) => ({
      templeId: m.templeId,
      templeName: names.get(m.templeId),
      at: m.createdAt,
      item: m.item.name,
      unit: m.item.unit,
      type: m.type,
      quantity: m.quantity,
      balanceAfter: m.balanceAfter,
      note: m.note,
      performedBy: displayName(m.performedBy),
    }));
    const countByType: Record<string, number> = {};
    for (const m of movements) countByType[m.type] = (countByType[m.type] ?? 0) + 1;
    return {
      report: 'stock-movements',
      filters: { from, to, type: query.type ?? null },
      summary: { movementCount: rows.length, countByType },
      sheets: [
        {
          name: 'movements',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'When (UTC)', key: 'at', width: 24 },
            { header: 'Item', key: 'item', width: 22 },
            { header: 'Unit', key: 'unit' },
            { header: 'Type', key: 'type', width: 18 },
            { header: 'Quantity', key: 'quantity' },
            { header: 'Balance after', key: 'balanceAfter' },
            { header: 'Note', key: 'note', width: 30 },
            { header: 'By', key: 'performedBy', width: 20 },
          ],
          rows,
        },
      ],
    };
  }

  // ---- expenses -------------------------------------------------------------

  private async expenses(scope: ReportScope, query: ExpensesReportQueryDto): Promise<ReportResult> {
    const { from, to } = defaultRange(query.from, query.to);
    const status = query.status ?? ExpenseStatus.APPROVED;
    const groupBy = query.groupBy ?? 'category';
    const names = await this.templeNames(scope);
    const expenses = await this.prisma.expense.findMany({
      where: {
        ...this.templeWhere(scope),
        expenseDate: dateOnlyRange(from, to),
        ...(status === 'ALL' ? {} : { status }),
      },
      include: { category: { select: { name: true } }, createdBy: { select: { firstName: true, lastName: true } } },
      orderBy: [{ expenseDate: 'asc' }],
    });
    const groups = new Map<
      string,
      { templeId: string; templeName?: string; group: string; count: number; total: Prisma.Decimal }
    >();
    let grandTotal = ZERO;
    for (const e of expenses) {
      const group = groupBy === 'month' ? fromDateOnly(e.expenseDate).slice(0, 7) : e.category.name;
      const key = `${e.templeId}|${group}`;
      const g = groups.get(key) ?? {
        templeId: e.templeId,
        templeName: names.get(e.templeId),
        group,
        count: 0,
        total: ZERO,
      };
      g.count++;
      g.total = g.total.plus(e.amount);
      groups.set(key, g);
      grandTotal = grandTotal.plus(e.amount);
    }
    const rows = [...groups.values()].sort(
      (a, b) => a.templeId.localeCompare(b.templeId) || a.group.localeCompare(b.group),
    );
    const detail = expenses.map((e) => ({
      templeId: e.templeId,
      templeName: names.get(e.templeId),
      expenseDate: e.expenseDate,
      category: e.category.name,
      amount: e.amount,
      paidTo: e.paidTo,
      paymentMode: e.paymentMode,
      status: e.status,
      description: e.description,
      createdBy: displayName(e.createdBy),
    }));
    return {
      report: 'expenses',
      filters: { from, to, groupBy, status },
      summary: { count: expenses.length, total: grandTotal },
      sheets: [
        {
          name: 'groups',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: groupBy === 'month' ? 'Month' : 'Category', key: 'group', width: 22 },
            { header: 'Count', key: 'count' },
            { header: 'Total', key: 'total', width: 16 },
          ],
          rows,
        },
        {
          name: 'expenses',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Date', key: 'expenseDate' },
            { header: 'Category', key: 'category', width: 20 },
            { header: 'Amount', key: 'amount', width: 14 },
            { header: 'Paid to', key: 'paidTo', width: 20 },
            { header: 'Mode', key: 'paymentMode' },
            { header: 'Status', key: 'status' },
            { header: 'Description', key: 'description', width: 30 },
            { header: 'Submitted by', key: 'createdBy', width: 20 },
          ],
          rows: detail,
        },
      ],
    };
  }

  // ---- campaigns ------------------------------------------------------------

  private async campaigns(scope: ReportScope, query: CampaignsReportQueryDto): Promise<ReportResult> {
    const names = await this.templeNames(scope);
    const campaigns = await this.prisma.campaign.findMany({
      where: {
        ...this.templeWhere(scope),
        ...(query.status ? { status: query.status } : {}),
        ...(query.type ? { type: query.type } : {}),
      },
      include: { createdBy: { select: { firstName: true, lastName: true } }, category: { select: { name: true } } },
      orderBy: [{ templeId: 'asc' }, { createdAt: 'desc' }],
    });
    let totalPledged = ZERO;
    const rows = campaigns.map((c) => {
      totalPledged = totalPledged.plus(c.pledgedAmount);
      return {
        templeId: c.templeId,
        templeName: names.get(c.templeId),
        campaignId: c.id,
        title: c.title,
        type: c.type,
        status: c.status,
        occasion: c.occasion,
        category: c.category?.name ?? null,
        goalAmount: c.goalAmount,
        pledgedAmount: c.pledgedAmount,
        pledgeCount: c.pledgeCount,
        progressPercent: c.goalAmount ? Math.round(Number(c.pledgedAmount.div(c.goalAmount).times(1000))) / 10 : null,
        startDate: c.startDate,
        endDate: c.endDate,
        createdBy: displayName(c.createdBy),
      };
    });
    return {
      report: 'campaigns',
      filters: { status: query.status ?? null, type: query.type ?? null },
      summary: { campaignCount: rows.length, totalPledged },
      sheets: [
        {
          name: 'campaigns',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Title', key: 'title', width: 30 },
            { header: 'Type', key: 'type' },
            { header: 'Status', key: 'status' },
            { header: 'Occasion', key: 'occasion' },
            { header: 'Category', key: 'category', width: 18 },
            { header: 'Goal', key: 'goalAmount', width: 14 },
            { header: 'Pledged', key: 'pledgedAmount', width: 14 },
            { header: 'Pledges', key: 'pledgeCount' },
            { header: 'Progress %', key: 'progressPercent' },
            { header: 'Start', key: 'startDate' },
            { header: 'End', key: 'endDate' },
            { header: 'Created by', key: 'createdBy', width: 20 },
          ],
          rows,
        },
      ],
    };
  }

  // ---- hall bookings --------------------------------------------------------

  private async hallBookings(scope: ReportScope, query: HallBookingsReportQueryDto): Promise<ReportResult> {
    const { from, to } = defaultRange(query.from, query.to);
    const names = await this.templeNames(scope);
    const bookings = await this.prisma.hallBooking.findMany({
      where: { ...this.templeWhere(scope), bookingDate: dateOnlyRange(from, to) },
      include: { hall: { select: { name: true } }, slot: { select: { name: true } } },
      orderBy: [{ bookingDate: 'asc' }],
    });
    const statuses = Object.values(HallBookingStatus);
    const byHall = new Map<string, Row>();
    for (const b of bookings) {
      const row =
        byHall.get(b.hallId) ??
        ({
          templeId: b.templeId,
          templeName: names.get(b.templeId),
          hallId: b.hallId,
          hall: b.hall.name,
          ...Object.fromEntries(statuses.map((s) => [s, 0])),
          total: 0,
        } as Row);
      row[b.status] = (row[b.status] as number) + 1;
      row.total = (row.total as number) + 1;
      byHall.set(b.hallId, row);
    }
    const detail = bookings.map((b) => ({
      templeId: b.templeId,
      templeName: names.get(b.templeId),
      bookingDate: b.bookingDate,
      hall: b.hall.name,
      slot: b.slot.name,
      status: b.status,
      occasion: b.occasion,
      guestCount: b.guestCount,
      contactName: b.contactName,
      offeredDonationAmount: b.offeredDonationAmount,
    }));
    return {
      report: 'hall-bookings',
      filters: { from, to },
      summary: { bookingCount: bookings.length },
      sheets: [
        {
          name: 'byHall',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Hall', key: 'hall', width: 22 },
            ...statuses.map((s) => ({ header: s, key: s })),
            { header: 'Total', key: 'total' },
          ],
          rows: [...byHall.values()],
        },
        {
          name: 'bookings',
          columns: [
            ...TEMPLE_COLUMNS,
            { header: 'Date', key: 'bookingDate' },
            { header: 'Hall', key: 'hall', width: 22 },
            { header: 'Slot', key: 'slot' },
            { header: 'Status', key: 'status' },
            { header: 'Occasion', key: 'occasion' },
            { header: 'Guests', key: 'guestCount' },
            { header: 'Contact', key: 'contactName', width: 20 },
            { header: 'Offered donation', key: 'offeredDonationAmount', width: 16 },
          ],
          rows: detail,
        },
      ],
    };
  }
}
