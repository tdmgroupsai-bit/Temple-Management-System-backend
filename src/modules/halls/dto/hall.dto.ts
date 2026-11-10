import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CampaignOccasion, HallBookingStatus, HallType } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DATE_REGEX, MONTH_REGEX, TIME_REGEX } from '../../../common/utils/dates';
import { IsPhone } from '../../../common/utils/phone';
import { DateRangeQueryDto } from '../../../common/utils/query';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { QueryBoolean } from '../../../common/utils/transforms';

export class CreateHallDto {
  @ApiProperty({ example: 'Community Hall' })
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiPropertyOptional({ enum: HallType, default: HallType.HALL })
  @IsOptional()
  @IsEnum(HallType)
  type?: HallType;

  @ApiPropertyOptional({ example: 200 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  capacity?: number;

  @ApiPropertyOptional({ example: 'Air-conditioned hall next to the bhojanshala' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: ['Sound system', 'Stage', 'Parking'], type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  amenities?: string[];

  @ApiPropertyOptional({ example: 5100, description: 'Shown to devotees; no payment in Phase 1' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  suggestedDonation?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded HALL_IMAGE file' })
  @IsOptional()
  @IsUUID()
  coverImageFileId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isBookable?: boolean;
}

export class UpdateHallDto extends PartialType(CreateHallDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListHallsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateSlotDto {
  @ApiProperty({ example: 'Evening' })
  @IsString()
  @Length(1, 40)
  name!: string;

  @ApiProperty({ example: '16:00' })
  @Matches(TIME_REGEX, { message: 'startTime must be HH:mm' })
  startTime!: string;

  @ApiProperty({ example: '21:00' })
  @Matches(TIME_REGEX, { message: 'endTime must be HH:mm' })
  endTime!: string;
}

export class UpdateSlotDto extends PartialType(CreateSlotDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AvailabilityQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Defaults to the current month (IST)' })
  @IsOptional()
  @Matches(MONTH_REGEX, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class ListHallBookingsQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: HallBookingStatus })
  @IsOptional()
  @IsEnum(HallBookingStatus)
  status?: HallBookingStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  hallId?: string;
}

/** Devotee request (§11.6); contact fields default from the profile. */
export class HallBookingRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  hallId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  slotId!: string;

  @ApiProperty({ example: '2026-12-10', description: 'Tomorrow to 365 days ahead (IST)' })
  @Matches(DATE_REGEX, { message: 'bookingDate must be YYYY-MM-DD' })
  bookingDate!: string;

  @ApiProperty({ enum: CampaignOccasion, example: CampaignOccasion.BIRTHDAY })
  @IsEnum(CampaignOccasion)
  occasion!: CampaignOccasion;

  @ApiPropertyOptional({ example: 'Swamivatsalya for 150 guests' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  purpose?: string;

  @ApiPropertyOptional({ example: 150 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  guestCount?: number;

  @ApiPropertyOptional({ example: 'Rahul Jain' })
  @IsOptional()
  @IsString()
  @Length(2, 80)
  contactName?: string;

  @ApiPropertyOptional({ example: '+919999900001' })
  @IsOptional()
  @IsPhone()
  contactPhone?: string;

  @ApiPropertyOptional({ example: 5100 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  offeredDonationAmount?: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'My own personal campaign at the same temple' })
  @IsOptional()
  @IsUUID()
  linkedCampaignId?: string;
}

/** Walk-in booking created by the temple (APPROVED at once). */
export class DirectHallBookingDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  hallId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  slotId!: string;

  @ApiProperty({ example: '2026-11-20', description: 'Today to 365 days ahead (IST)' })
  @Matches(DATE_REGEX, { message: 'bookingDate must be YYYY-MM-DD' })
  bookingDate!: string;

  @ApiProperty({ enum: CampaignOccasion, example: CampaignOccasion.ANNIVERSARY })
  @IsEnum(CampaignOccasion)
  occasion!: CampaignOccasion;

  @ApiPropertyOptional({ example: '25th anniversary lunch' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  purpose?: string;

  @ApiPropertyOptional({ example: 80 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  guestCount?: number;

  @ApiProperty({ example: 'Mahesh Shah' })
  @IsString()
  @Length(2, 80)
  contactName!: string;

  @ApiProperty({ example: '+919812300000' })
  @IsPhone()
  contactPhone!: string;

  @ApiPropertyOptional({ example: 5100 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  offeredDonationAmount?: number;
}

export class BookingReasonDto {
  @ApiProperty({ example: 'The hall is under renovation that week' })
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class OptionalNoteDto {
  @ApiPropertyOptional({ example: 'Confirmed on phone' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
