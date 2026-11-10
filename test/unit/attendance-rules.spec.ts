import { AttendanceStatus } from '@prisma/client';
import {
  buildQrPayload,
  checkInStatus,
  checkOutStatus,
  parseQrPayload,
} from '../../src/modules/attendance/attendance-rules';

// 2026-11-10 06:00 IST = 00:30 UTC
const IST = (hhmm: string) => new Date(`2026-11-10T${hhmm}:00+05:30`);

describe('check-in status (§11.1)', () => {
  it('is PRESENT up to shift start + lateAfterMinutes', () => {
    expect(checkInStatus(IST('05:30'), '2026-11-10', '05:30', 15)).toBe(AttendanceStatus.PRESENT);
    expect(checkInStatus(IST('05:45'), '2026-11-10', '05:30', 15)).toBe(AttendanceStatus.PRESENT);
  });

  it('is LATE after the grace period', () => {
    expect(checkInStatus(IST('05:46'), '2026-11-10', '05:30', 15)).toBe(AttendanceStatus.LATE);
    expect(checkInStatus(IST('09:00'), '2026-11-10', '05:30', 0)).toBe(AttendanceStatus.LATE);
  });

  it('is PRESENT without a shift', () => {
    expect(checkInStatus(IST('11:00'), '2026-11-10', null, 15)).toBe(AttendanceStatus.PRESENT);
  });
});

describe('check-out status (§11.1)', () => {
  it('is HALF_DAY under halfDayAfterHours', () => {
    expect(checkOutStatus(AttendanceStatus.PRESENT, IST('06:00'), IST('09:59'), 4)).toBe(AttendanceStatus.HALF_DAY);
    expect(checkOutStatus(AttendanceStatus.LATE, IST('06:00'), IST('07:00'), 4)).toBe(AttendanceStatus.HALF_DAY);
  });

  it('keeps the check-in status otherwise', () => {
    expect(checkOutStatus(AttendanceStatus.PRESENT, IST('06:00'), IST('10:00'), 4)).toBe(AttendanceStatus.PRESENT);
    expect(checkOutStatus(AttendanceStatus.LATE, IST('06:00'), IST('13:00'), 4)).toBe(AttendanceStatus.LATE);
  });
});

describe('QR payload', () => {
  const temple = '7f3c2a10-1111-4222-8333-944455556666';
  const token = '5b2e9c00-aaaa-4bbb-8ccc-ddddeeeeffff';

  it('round-trips', () => {
    expect(parseQrPayload(buildQrPayload(temple, token))).toEqual({ templeId: temple, qrToken: token });
  });

  it('rejects anything else', () => {
    expect(parseQrPayload('hello')).toBeNull();
    expect(parseQrPayload(`XYZ:${temple}:${token}`)).toBeNull();
    expect(parseQrPayload(`JTA:${temple}`)).toBeNull();
  });
});
