import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

/**
 * Date rules (§3.6): timestamps are stored in UTC; every date-only decision
 * ("today", attendance day, booking date, campaign start/end) uses APP_TIMEZONE.
 * Date-only values are "YYYY-MM-DD" strings in code and UTC-midnight Date objects
 * in Prisma (@db.Date columns).
 */
export const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

export const DATE_FORMAT = 'YYYY-MM-DD';
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
export const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function appTimezone(): string {
  return process.env.APP_TIMEZONE || APP_TIMEZONE;
}

/** Today's date in the app time zone, "YYYY-MM-DD". */
export function todayStr(now: Date = new Date()): string {
  return dayjs(now).tz(appTimezone()).format(DATE_FORMAT);
}

/** "YYYY-MM-DD" → Date at UTC midnight (what Prisma stores in a @db.Date column). */
export function toDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Date from a @db.Date column → "YYYY-MM-DD". */
export function fromDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function todayDate(now: Date = new Date()): Date {
  return toDateOnly(todayStr(now));
}

export function addDays(date: string, days: number): string {
  return dayjs.utc(date).add(days, 'day').format(DATE_FORMAT);
}

export function diffDays(from: string, to: string): number {
  return dayjs.utc(to).diff(dayjs.utc(from), 'day');
}

export function isValidDateStr(value: string): boolean {
  return DATE_REGEX.test(value) && dayjs.utc(value, DATE_FORMAT, true).isValid();
}

/** Every date from `from` to `to` inclusive. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "YYYY-MM" → first and last day. */
export function monthRange(month: string): { from: string; to: string; days: string[] } {
  const start = dayjs.utc(`${month}-01`);
  const from = start.format(DATE_FORMAT);
  const to = start.endOf('month').format(DATE_FORMAT);
  return { from, to, days: eachDate(from, to) };
}

export function currentMonth(now: Date = new Date()): string {
  return dayjs(now).tz(appTimezone()).format('YYYY-MM');
}

/** The instant for a wall-clock "HH:mm" on a date in the app time zone. */
export function zonedInstant(date: string, time: string): Date {
  return dayjs.tz(`${date} ${time}`, 'YYYY-MM-DD HH:mm', appTimezone()).toDate();
}

/** Start of a date (00:00 in the app time zone) as an instant, for createdAt range filters. */
export function startOfDayInstant(date: string): Date {
  return zonedInstant(date, '00:00');
}

/** Exclusive end of a date (00:00 next day in the app time zone). */
export function endOfDayInstant(date: string): Date {
  return zonedInstant(addDays(date, 1), '00:00');
}

/** Rough "3 hours ago" text for donor walls. */
export function relativeTime(instant: Date, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - instant.getTime()) / 1000));
  const units: [number, string][] = [
    [365 * 86400, 'year'],
    [30 * 86400, 'month'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, name] of units) {
    const n = Math.floor(seconds / size);
    if (n >= 1) return `${n} ${name}${n > 1 ? 's' : ''} ago`;
  }
  return 'just now';
}
