import { Injectable, StreamableFile } from '@nestjs/common';
import { AttendanceMethod, AttendanceStatus, Prisma, TempleMemberType } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as QRCode from 'qrcode';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser, TempleContext } from '../../../common/decorators/current-user.decorator';
import { AppException } from '../../../common/errors/app.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { PermissionService } from '../../../common/permissions/permission.service';
import { currentMonth, monthRange, toDateOnly, todayStr } from '../../../common/utils/dates';
import { xlsxFile } from '../../../common/utils/excel';
import { haversineMetres } from '../../../common/utils/geo';
import { paginate } from '../../../common/utils/pagination';
import { dateOnlyRange } from '../../../common/utils/query';
import { displayName } from '../../../common/utils/user-summary';
import { AuditService } from '../../audit/services/audit.service';
import { buildQrPayload, checkInStatus, checkOutStatus, parseQrPayload, STATUS_CODE } from '../attendance-rules';
import {
  CheckInDto,
  ListAttendanceQueryDto,
  ManualAttendanceDto,
  MonthlySheetQueryDto,
  MyAttendanceQueryDto,
  UpdateAttendanceSettingsDto,
} from '../dto/attendance.dto';

const SETTINGS_SELECT = {
  templeId: true,
  geoFenceEnabled: true,
  geoFenceRadiusM: true,
  lateAfterMinutes: true,
  halfDayAfterHours: true,
  qrRotatedAt: true,
  updatedAt: true,
} satisfies Prisma.AttendanceSettingSelect;

const RECORD_SELECT = {
  id: true,
  templeId: true,
  templeMemberId: true,
  date: true,
  checkInAt: true,
  checkOutAt: true,
  method: true,
  status: true,
  note: true,
  markedById: true,
  createdAt: true,
  updatedAt: true,
  member: {
    select: {
      id: true,
      employeeCode: true,
      user: { select: { id: true, firstName: true, lastName: true } },
      designation: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.AttendanceRecordSelect;

/** Attendance (§10.6, §11.1). */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
  ) {}

  // ---- settings + QR --------------------------------------------------------

  private async settingsRow(templeId: string) {
    return this.prisma.attendanceSetting.upsert({ where: { templeId }, update: {}, create: { templeId } });
  }

  async getSettings(ctx: TempleContext) {
    await this.settingsRow(ctx.temple.id);
    return this.prisma.attendanceSetting.findUniqueOrThrow({
      where: { templeId: ctx.temple.id },
      select: SETTINGS_SELECT,
    });
  }

  async updateSettings(actor: AuthenticatedUser, ctx: TempleContext, dto: UpdateAttendanceSettingsDto) {
    const temple = ctx.temple;
    if (dto.geoFenceEnabled && (temple.latitude === null || temple.longitude === null)) {
      throw AppException.badRequest(
        ErrorCode.BAD_REQUEST,
        'Set the temple latitude and longitude before turning on the geo-fence',
      );
    }
    const before = await this.getSettings(ctx);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.attendanceSetting.update({
        where: { templeId: temple.id },
        data: dto,
        select: SETTINGS_SELECT,
      });
      await this.audit.log(
        {
          action: 'attendance.settings_updated',
          entityType: 'AttendanceSetting',
          entityId: temple.id,
          before,
          after,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return after;
    });
  }

  async rotateQr(actor: AuthenticatedUser, ctx: TempleContext) {
    await this.settingsRow(ctx.temple.id);
    const setting = await this.prisma.$transaction(async (tx) => {
      const row = await tx.attendanceSetting.update({
        where: { templeId: ctx.temple.id },
        data: { qrToken: randomUUID(), qrRotatedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'attendance.qr_rotated',
          entityType: 'AttendanceSetting',
          entityId: ctx.temple.id,
          actor,
          templeId: ctx.temple.id,
        },
        tx,
      );
      return row;
    });
    return { payload: buildQrPayload(ctx.temple.id, setting.qrToken), rotatedAt: setting.qrRotatedAt };
  }

  async qr(ctx: TempleContext, format: 'json' | 'png' = 'json') {
    const setting = await this.settingsRow(ctx.temple.id);
    const payload = buildQrPayload(ctx.temple.id, setting.qrToken);
    if (format === 'png') {
      const png = await QRCode.toBuffer(payload, { type: 'png', width: 600, margin: 2 });
      return new StreamableFile(png, {
        type: 'image/png',
        disposition: `inline; filename="attendance-qr-${ctx.temple.slug}.png"`,
      });
    }
    return { payload };
  }

  // ---- check-in / check-out -------------------------------------------------

  /** Validates the QR, the caller's attendance.mark_own there, membership and the geo-fence. */
  private async resolveScan(user: AuthenticatedUser, dto: CheckInDto) {
    const parsed = parseQrPayload(dto.qrPayload);
    const invalid = () =>
      AppException.badRequest(ErrorCode.INVALID_QR, 'This QR code is not valid; ask for the current one');
    if (!parsed) throw invalid();
    const temple = await this.prisma.temple.findUnique({
      where: { id: parsed.templeId },
      include: { attendanceSetting: true },
    });
    if (
      !temple ||
      temple.organizationId !== user.organizationId ||
      temple.attendanceSetting?.qrToken !== parsed.qrToken
    ) {
      throw invalid();
    }
    if (!(await this.permissions.has(user, temple.id, 'attendance.mark_own'))) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Missing permission: attendance.mark_own');
    }
    const member = await this.prisma.templeMember.findFirst({
      where: { templeId: temple.id, userId: user.userId, isActive: true },
      include: { defaultShift: true },
    });
    if (!member) throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'You are not a member of this temple');

    const setting = temple.attendanceSetting!;
    if (setting.geoFenceEnabled && temple.latitude !== null && temple.longitude !== null) {
      if (dto.latitude === undefined || dto.longitude === undefined) {
        throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, [
          'latitude and longitude are required at this temple',
        ]);
      }
      const distance = Math.round(haversineMetres(dto.latitude, dto.longitude, temple.latitude, temple.longitude));
      if (distance > setting.geoFenceRadiusM) {
        throw AppException.forbidden(
          ErrorCode.OUT_OF_RANGE,
          `You are ${distance} m from the temple; check-in is allowed within ${setting.geoFenceRadiusM} m`,
        );
      }
    }
    return { temple, member, setting };
  }

  async checkIn(user: AuthenticatedUser, dto: CheckInDto) {
    const { temple, member, setting } = await this.resolveScan(user, dto);
    const now = new Date();
    const date = todayStr(now);
    const shiftStart = member.defaultShift?.isActive ? member.defaultShift.startTime : null;
    const status = checkInStatus(now, date, shiftStart, setting.lateAfterMinutes);
    try {
      return await this.prisma.attendanceRecord.create({
        data: {
          organizationId: temple.organizationId,
          templeId: temple.id,
          templeMemberId: member.id,
          date: toDateOnly(date),
          checkInAt: now,
          checkInLat: dto.latitude,
          checkInLng: dto.longitude,
          method: AttendanceMethod.QR,
          status,
        },
        select: RECORD_SELECT,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw AppException.conflict(ErrorCode.ALREADY_CHECKED_IN, 'You already have attendance for today');
      }
      throw error;
    }
  }

  async checkOut(user: AuthenticatedUser, dto: CheckInDto) {
    const { member, setting } = await this.resolveScan(user, dto);
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { templeMemberId_date: { templeMemberId: member.id, date: toDateOnly(todayStr()) } },
    });
    if (!record?.checkInAt) throw AppException.conflict(ErrorCode.NOT_CHECKED_IN, 'You have not checked in today');
    if (record.checkOutAt) throw AppException.conflict(ErrorCode.CONFLICT, 'You have already checked out today');
    const now = new Date();
    return this.prisma.attendanceRecord.update({
      where: { id: record.id },
      data: {
        checkOutAt: now,
        status: checkOutStatus(record.status, record.checkInAt, now, setting.halfDayAfterHours),
      },
      select: RECORD_SELECT,
    });
  }

  // ---- reading --------------------------------------------------------------

  /** My records across all my temples for a month. */
  myAttendance(user: AuthenticatedUser, query: MyAttendanceQueryDto) {
    const { from, to } = monthRange(query.month ?? currentMonth());
    const where: Prisma.AttendanceRecordWhereInput = {
      member: { userId: user.userId },
      date: dateOnlyRange(from, to),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.attendanceRecord.findMany({
          where,
          select: { ...RECORD_SELECT, temple: { select: { id: true, name: true, slug: true } } },
          orderBy: [{ date: 'desc' }],
          ...args,
        }),
      () => this.prisma.attendanceRecord.count({ where }),
    );
  }

  list(ctx: TempleContext, query: ListAttendanceQueryDto) {
    const single = query.date ?? (query.from || query.to ? undefined : todayStr());
    const where: Prisma.AttendanceRecordWhereInput = {
      templeId: ctx.temple.id,
      date: single ? toDateOnly(single) : dateOnlyRange(query.from, query.to),
      ...(query.memberId ? { templeMemberId: query.memberId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    return paginate(
      query,
      (args) =>
        this.prisma.attendanceRecord.findMany({
          where,
          select: RECORD_SELECT,
          orderBy: [{ date: 'desc' }, { checkInAt: 'asc' }],
          ...args,
        }),
      () => this.prisma.attendanceRecord.count({ where }),
    );
  }

  /** Upserts a MANUAL record for a member and date; always audited (§11.1). */
  async manual(actor: AuthenticatedUser, ctx: TempleContext, dto: ManualAttendanceDto) {
    const temple = ctx.temple;
    const member = await this.prisma.templeMember.findFirst({ where: { id: dto.templeMemberId, templeId: temple.id } });
    if (!member) throw AppException.notFound('Member not found');
    const date = toDateOnly(dto.date);
    const before = await this.prisma.attendanceRecord.findUnique({
      where: { templeMemberId_date: { templeMemberId: member.id, date } },
    });
    const fields = {
      status: dto.status,
      checkInAt: dto.checkInAt ? new Date(dto.checkInAt) : null,
      checkOutAt: dto.checkOutAt ? new Date(dto.checkOutAt) : null,
      note: dto.note,
      method: AttendanceMethod.MANUAL,
      markedById: actor.userId,
    };
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.attendanceRecord.upsert({
        where: { templeMemberId_date: { templeMemberId: member.id, date } },
        update: fields,
        create: {
          ...fields,
          organizationId: temple.organizationId,
          templeId: temple.id,
          templeMemberId: member.id,
          date,
        },
        select: RECORD_SELECT,
      });
      await this.audit.log(
        {
          action: 'attendance.manual_entry',
          entityType: 'AttendanceRecord',
          entityId: after.id,
          before,
          after,
          actor,
          templeId: temple.id,
        },
        tx,
      );
      return after;
    });
  }

  /** Members × days with P / L / HD / A / OL / H and totals; `?format=xlsx` needs report.export. */
  async monthlySheet(ctx: TempleContext, query: MonthlySheetQueryDto) {
    const month = query.month ?? currentMonth();
    if (query.format === 'xlsx' && !ctx.permissions.has('report.export')) {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Missing permission: report.export');
    }
    const { from, to, days } = monthRange(month);
    const [members, records] = await Promise.all([
      this.prisma.templeMember.findMany({
        where: {
          templeId: ctx.temple.id,
          memberType: TempleMemberType.STAFF,
          OR: [{ isActive: true }, { attendanceRecords: { some: { date: dateOnlyRange(from, to) } } }],
        },
        select: {
          id: true,
          employeeCode: true,
          user: { select: { firstName: true, lastName: true } },
          designation: { select: { name: true } },
        },
        orderBy: { user: { firstName: 'asc' } },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { templeId: ctx.temple.id, date: dateOnlyRange(from, to) },
        select: { templeMemberId: true, date: true, status: true },
      }),
    ]);
    const byMember = new Map<string, Map<string, AttendanceStatus>>();
    for (const r of records) {
      const map = byMember.get(r.templeMemberId) ?? new Map<string, AttendanceStatus>();
      map.set(r.date.toISOString().slice(0, 10), r.status);
      byMember.set(r.templeMemberId, map);
    }
    const codes = Object.values(STATUS_CODE);
    const rows = members.map((m) => {
      const statuses = byMember.get(m.id) ?? new Map<string, AttendanceStatus>();
      const cells: Record<string, string | null> = {};
      const totals: Record<string, number> = Object.fromEntries(codes.map((c) => [c, 0]));
      for (const day of days) {
        const status = statuses.get(day);
        const code = status ? STATUS_CODE[status] : null;
        cells[day] = code;
        if (code) totals[code]++;
      }
      return {
        memberId: m.id,
        name: displayName(m.user),
        employeeCode: m.employeeCode,
        designation: m.designation?.name ?? null,
        days: cells,
        totals,
      };
    });

    if (query.format === 'xlsx') {
      return xlsxFile(`attendance-${ctx.temple.slug}-${month}.xlsx`, [
        {
          name: `Attendance ${month}`,
          columns: [
            { header: 'Name', key: 'name', width: 24 },
            { header: 'Code', key: 'employeeCode' },
            { header: 'Designation', key: 'designation', width: 18 },
            ...days.map((d) => ({ header: d.slice(8), key: d, width: 5 })),
            ...codes.map((c) => ({ header: c, key: `total_${c}`, width: 6 })),
          ],
          rows: rows.map((r) => ({
            name: r.name,
            employeeCode: r.employeeCode,
            designation: r.designation,
            ...r.days,
            ...Object.fromEntries(codes.map((c) => [`total_${c}`, r.totals[c]])),
          })),
        },
      ]);
    }
    return { month, temple: { id: ctx.temple.id, name: ctx.temple.name }, codes: STATUS_CODE, days, rows };
  }
}
