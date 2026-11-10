import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CampaignOccasion, CampaignStatus, CampaignType } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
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
import { DATE_REGEX } from '../../../common/utils/dates';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';
import { LowerCase, QueryBoolean } from '../../../common/utils/transforms';

/** 10,00,00,000 (ten crore) rupees (§11.4). */
export const MAX_GOAL = 100_000_000;
/** 1,00,00,000 (one crore) rupees (§11.5). */
export const MAX_PLEDGE = 10_000_000;

/** Campaign create body (§11.4), shared by temple and personal campaigns. */
export class CampaignBodyDto {
  @ApiProperty({ example: 'Jirnoddhar of Shikhar', minLength: 5, maxLength: 120 })
  @IsString()
  @Length(5, 120)
  title!: string;

  @ApiProperty({ example: 'Our 150-year-old shikhar needs restoration before the monsoon… (50–5000 characters)' })
  @IsString()
  @Length(50, 5000)
  story!: string;

  @ApiProperty({ enum: CampaignOccasion, example: CampaignOccasion.GENERAL })
  @IsEnum(CampaignOccasion)
  occasion!: CampaignOccasion;

  @ApiPropertyOptional({ format: 'uuid', description: 'Org-wide or this temple’s donation category' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 1100000, description: 'At most ₹10,00,00,000' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(MAX_GOAL)
  goalAmount?: number;

  @ApiPropertyOptional({ example: [501, 1100, 2100, 5100], type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsNumber({ maxDecimalPlaces: 2 }, { each: true })
  @Min(1, { each: true })
  @Max(MAX_PLEDGE, { each: true })
  suggestedAmounts?: number[];

  @ApiProperty({ example: '2026-11-15', description: 'Today or later (IST)' })
  @Matches(DATE_REGEX, { message: 'startDate must be YYYY-MM-DD' })
  startDate!: string;

  @ApiPropertyOptional({ example: '2027-02-15', description: 'On or after startDate, at most 365 days after it' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'endDate must be YYYY-MM-DD' })
  endDate?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded CAMPAIGN_IMAGE file' })
  @IsOptional()
  @IsUUID()
  coverImageFileId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  allowAnonymous?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  showDonorWall?: boolean;
}

export class UpdateTempleCampaignDto extends PartialType(CampaignBodyDto) {}

/** POST /me/campaigns: a devotee's personal campaign request. */
export class CreatePersonalCampaignDto extends CampaignBodyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  templeId!: string;

  @ApiProperty({
    example: true,
    description: 'No commercial promotion, no political content; the money goes to the temple trust',
  })
  @Equals(true, { message: 'acceptTerms must be true' })
  acceptTerms!: boolean;

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  imageFileIds?: string[];
}

/** PATCH a personal campaign (devotee via /me, or a reviewer while it is PENDING_APPROVAL). */
export class UpdatePersonalCampaignDto extends PartialType(CampaignBodyDto) {
  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'Replaces the gallery (CAMPAIGN_IMAGE files)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  imageFileIds?: string[];
}

export class ListCampaignsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CampaignType })
  @IsOptional()
  @IsEnum(CampaignType)
  type?: CampaignType;

  @ApiPropertyOptional({ enum: CampaignStatus })
  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;

  @ApiPropertyOptional({ enum: CampaignOccasion })
  @IsOptional()
  @IsEnum(CampaignOccasion)
  occasion?: CampaignOccasion;

  @ApiPropertyOptional({ example: 'shikhar' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class CampaignStatusActionDto {
  @ApiProperty({ enum: ['PUBLISH', 'PAUSE', 'RESUME', 'CLOSE'], example: 'PUBLISH' })
  @IsIn(['PUBLISH', 'PAUSE', 'RESUME', 'CLOSE'])
  action!: 'PUBLISH' | 'PAUSE' | 'RESUME' | 'CLOSE';

  @ApiPropertyOptional({ example: 'Goal reached' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ApproveCampaignDto {
  @ApiPropertyOptional({ example: 'Lovely cause' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectCampaignDto {
  @ApiProperty({ example: 'Please remove the shop advertisement from the story' })
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class AddCampaignImageDto {
  @ApiProperty({ format: 'uuid', description: 'An uploaded CAMPAIGN_IMAGE file' })
  @IsUUID()
  fileId!: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

// ---- donation categories ----------------------------------------------------

export class CreateDonationCategoryDto {
  @ApiProperty({ example: 'Jeev Daya' })
  @IsString()
  @Length(2, 80)
  name!: string;

  @ApiPropertyOptional({ example: 'Care for animals and birds' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ example: 4 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateDonationCategoryDto extends PartialType(CreateDonationCategoryDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListDonationCategoriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

// ---- pledges ------------------------------------------------------------------

export class CreatePledgeDto {
  @ApiProperty({ example: 'Sunita Shah' })
  @IsString()
  @Length(2, 80)
  name!: string;

  @ApiProperty({ example: '+919812345678' })
  @IsPhone()
  phone!: string;

  @ApiPropertyOptional({ example: 'sunita@example.com' })
  @IsOptional()
  @LowerCase()
  @IsEmail()
  email?: string;

  @ApiProperty({ example: 1100, description: '₹1 to ₹1,00,00,000' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(MAX_PLEDGE)
  amount!: number;

  @ApiPropertyOptional({ example: 'In memory of my grandmother' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  message?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;
}

export class UpdatePledgeStatusDto {
  @ApiProperty({ enum: ['REMINDED', 'CANCELLED'], example: 'REMINDED' })
  @IsIn(['REMINDED', 'CANCELLED'])
  status!: 'REMINDED' | 'CANCELLED';

  @ApiPropertyOptional({ example: 'Called on 10 Nov' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
