import { AttendanceStatus } from '@prisma/client';
import { zonedInstant } from '../../common/utils/dates';

const QR_PREFIX = 'JTA';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const QR_REGEX = new RegExp(`^${QR_PREFIX}:(${UUID}):(${UUID})$`, 'i');

/** The text printed in a temple's attendance QR: `JTA:<templeId>:<qrToken>` (§10.6). */
export function buildQrPayload(templeId: string, qrToken: string): string {
  return `${QR_PREFIX}:${templeId}:${qrToken}`;
}

export function parseQrPayload(payload: string): { templeId: string; qrToken: string } | null {
  const match = QR_REGEX.exec(payload.trim());
  return match ? { templeId: match[1].toLowerCase(), qrToken: match[2].toLowerCase() } : null;
}

/** LATE when checking in after shift start + lateAfterMinutes (temple local time); no shift → PRESENT (§11.1). */
export function checkInStatus(
  checkInAt: Date,
  date: string,
  shiftStartTime: string | null | undefined,
  lateAfterMinutes: number,
): AttendanceStatus {
  if (!shiftStartTime) return AttendanceStatus.PRESENT;
  const deadline = zonedInstant(date, shiftStartTime).getTime() + lateAfterMinutes * 60_000;
  return checkInAt.getTime() > deadline ? AttendanceStatus.LATE : AttendanceStatus.PRESENT;
}

/** HALF_DAY when the hours worked are under halfDayAfterHours; otherwise the check-in status stays. */
export function checkOutStatus(
  current: AttendanceStatus,
  checkInAt: Date,
  checkOutAt: Date,
  halfDayAfterHours: number,
): AttendanceStatus {
  const hoursWorked = (checkOutAt.getTime() - checkInAt.getTime()) / 3_600_000;
  return hoursWorked < halfDayAfterHours ? AttendanceStatus.HALF_DAY : current;
}

/** Monthly sheet codes (§10.6). */
export const STATUS_CODE: Record<AttendanceStatus, string> = {
  PRESENT: 'P',
  LATE: 'L',
  HALF_DAY: 'HD',
  ABSENT: 'A',
  ON_LEAVE: 'OL',
  HOLIDAY: 'H',
};
