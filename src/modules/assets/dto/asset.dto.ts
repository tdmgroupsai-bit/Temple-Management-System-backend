import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { AssetCategory, AssetStatus, VerificationResult } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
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

export class CreateAssetDto {
  @ApiPropertyOptional({ example: 'AST-0007', description: 'Printed tag; AST-0001 style is generated when omitted' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{2,30}$/, { message: 'assetCode may contain letters, digits and hyphens' })
  assetCode?: string;

  @ApiProperty({ example: 'Silver chhatra' })
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiProperty({ enum: AssetCategory, example: AssetCategory.SILVER })
  @IsEnum(AssetCategory)
  category!: AssetCategory;

  @ApiPropertyOptional({ example: 'Above the mulnayak' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ example: 1250.5 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(999_999_999)
  weightGrams?: number;

  @ApiPropertyOptional({ example: 125000 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999)
  estimatedValue?: number;

  @ApiPropertyOptional({ example: '2019-08-15' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'acquiredOn must be YYYY-MM-DD' })
  acquiredOn?: string;

  @ApiPropertyOptional({ example: 'Donated by the Mehta family' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  acquiredFrom?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A member of this temple' })
  @IsOptional()
  @IsUUID()
  custodianMemberId?: string;

  @ApiPropertyOptional({ example: 'Garbhagriha' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @ApiPropertyOptional({ enum: AssetStatus, example: AssetStatus.IN_USE })
  @IsOptional()
  @IsEnum(AssetStatus)
  status?: AssetStatus;
}

export class UpdateAssetDto extends PartialType(CreateAssetDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListAssetsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: AssetCategory })
  @IsOptional()
  @IsEnum(AssetCategory)
  category?: AssetCategory;

  @ApiPropertyOptional({ enum: AssetStatus })
  @IsOptional()
  @IsEnum(AssetStatus)
  status?: AssetStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  custodianMemberId?: string;

  @ApiPropertyOptional({ example: 'chhatra' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class AddAssetPhotoDto {
  @ApiProperty({ format: 'uuid', description: 'An uploaded ASSET_PHOTO file' })
  @IsUUID()
  fileId!: string;
}

export class CreateVerificationDto {
  @ApiProperty({ enum: VerificationResult, example: VerificationResult.FOUND })
  @IsEnum(VerificationResult)
  result!: VerificationResult;

  @ApiPropertyOptional({ example: 'Annual verification, weight matches' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
