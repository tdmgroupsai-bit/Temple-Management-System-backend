import { ApiPropertyOptional } from '@nestjs/swagger';
import { CampaignStatus, CampaignType, ExpenseStatus, StockMovementType } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, Matches } from 'class-validator';
import { DATE_REGEX, MONTH_REGEX } from '../../../common/utils/dates';
import { ExportFormatQueryDto } from '../../../common/utils/query';

export const REPORT_NAMES = [
  'attendance',
  'stock',
  'stock-movements',
  'expenses',
  'campaigns',
  'hall-bookings',
] as const;
export type ReportName = (typeof REPORT_NAMES)[number];

class DateRangeExportDto extends ExportFormatQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Defaults to the first day of the current month' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Defaults to today' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

export class AttendanceReportQueryDto extends ExportFormatQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'Defaults to the current month (IST)' })
  @IsOptional()
  @Matches(MONTH_REGEX, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class StockReportQueryDto extends ExportFormatQueryDto {}

export class StockMovementsReportQueryDto extends DateRangeExportDto {
  @ApiPropertyOptional({ enum: StockMovementType })
  @IsOptional()
  @IsEnum(StockMovementType)
  type?: StockMovementType;
}

export class ExpensesReportQueryDto extends DateRangeExportDto {
  @ApiPropertyOptional({ enum: ['category', 'month'], default: 'category' })
  @IsOptional()
  @IsIn(['category', 'month'])
  groupBy?: 'category' | 'month';

  @ApiPropertyOptional({ enum: [...Object.values(ExpenseStatus), 'ALL'], default: 'APPROVED' })
  @IsOptional()
  @IsIn([...Object.values(ExpenseStatus), 'ALL'])
  status?: ExpenseStatus | 'ALL';
}

export class CampaignsReportQueryDto extends ExportFormatQueryDto {
  @ApiPropertyOptional({ enum: CampaignStatus })
  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;

  @ApiPropertyOptional({ enum: CampaignType })
  @IsOptional()
  @IsEnum(CampaignType)
  type?: CampaignType;
}

export class HallBookingsReportQueryDto extends DateRangeExportDto {}
