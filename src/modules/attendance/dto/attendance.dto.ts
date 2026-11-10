import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttendanceStatus, LeaveStatus, LeaveType } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DATE_REGEX, MONTH_REGEX } from '../../../common/utils/dates';
import { DateRangeQueryDto, ExportFormatQueryDto } from '../../../common/utils/query';
import { PaginationQueryDto } from '../../../common/utils/pagination';

export class UpdateAttendanceSettingsDto {
  @ApiPropertyOptional({ example: true, description: 'Needs the temple latitude/longitude' })
  @IsOptional()
  @IsBoolean()
  geoFenceEnabled?: boolean;

  @ApiPropertyOptional({ example: 200 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(5000)
  geoFenceRadiusM?: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  lateAfterMinutes?: number;

  @ApiPropertyOptional({ example: 4 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(24)
  halfDayAfterHours?: number;
}

export class QrQueryDto {
  @ApiPropertyOptional({ enum: ['json', 'png'], default: 'json' })
  @IsOptional()
  @IsIn(['json', 'png'])
  format?: 'json' | 'png';
}

export class CheckInDto {
  @ApiProperty({ example: 'JTA:7f3c…:5b2e…', description: 'Text scanned from the temple QR' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  qrPayload!: string;

  @ApiPropertyOptional({ example: 22.7196 })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: 75.8577 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;
}

export class MyAttendanceQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'Defaults to the current month (IST)' })
  @IsOptional()
  @Matches(MONTH_REGEX, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class ListAttendanceQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ example: '2026-11-10', description: 'One day; defaults to today when no range is given' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'date must be YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  memberId?: string;

  @ApiPropertyOptional({ enum: AttendanceStatus })
  @IsOptional()
  @IsEnum(AttendanceStatus)
  status?: AttendanceStatus;
}

export class ManualAttendanceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  templeMemberId!: string;

  @ApiProperty({ example: '2026-11-09' })
  @Matches(DATE_REGEX, { message: 'date must be YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ enum: AttendanceStatus, example: AttendanceStatus.PRESENT })
  @IsEnum(AttendanceStatus)
  status!: AttendanceStatus;

  @ApiPropertyOptional({ example: '2026-11-09T01:05:00.000Z' })
  @IsOptional()
  @IsDateString()
  checkInAt?: string;

  @ApiPropertyOptional({ example: '2026-11-09T07:10:00.000Z' })
  @IsOptional()
  @IsDateString()
  checkOutAt?: string;

  @ApiProperty({ example: 'Phone battery died; confirmed by Mantri ji' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}

export class MonthlySheetQueryDto extends ExportFormatQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'Defaults to the current month (IST)' })
  @IsOptional()
  @Matches(MONTH_REGEX, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class CreateLeaveDto {
  @ApiProperty({ example: '2026-11-20' })
  @Matches(DATE_REGEX, { message: 'fromDate must be YYYY-MM-DD' })
  fromDate!: string;

  @ApiProperty({ example: '2026-11-21' })
  @Matches(DATE_REGEX, { message: 'toDate must be YYYY-MM-DD' })
  toDate!: string;

  @ApiProperty({ enum: LeaveType, example: LeaveType.CASUAL })
  @IsEnum(LeaveType)
  type!: LeaveType;

  @ApiPropertyOptional({ example: 'Family wedding' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ListLeavesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: LeaveStatus })
  @IsOptional()
  @IsEnum(LeaveStatus)
  status?: LeaveStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  memberId?: string;
}

export class ReviewLeaveDto {
  @ApiPropertyOptional({ example: 'Enjoy the wedding', description: 'Required to reject' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;
}
