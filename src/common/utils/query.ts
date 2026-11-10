import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { DATE_REGEX, endOfDayInstant, startOfDayInstant, toDateOnly } from './dates';
import { PaginationQueryDto } from './pagination';

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, IST dates) on top of pagination. */
export class DateRangeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

/** `?format=xlsx` on endpoints that can export. */
export class ExportFormatQueryDto {
  @ApiPropertyOptional({ enum: ['json', 'xlsx'], default: 'json' })
  @IsOptional()
  @IsIn(['json', 'xlsx'])
  format?: 'json' | 'xlsx';
}

/** Filter for a @db.Date column. */
export function dateOnlyRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: toDateOnly(from) } : {}), ...(to ? { lte: toDateOnly(to) } : {}) };
}

/** Filter for a timestamp column by IST calendar dates. */
export function instantRange(from?: string, to?: string): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: startOfDayInstant(from) } : {}), ...(to ? { lt: endOfDayInstant(to) } : {}) };
}
