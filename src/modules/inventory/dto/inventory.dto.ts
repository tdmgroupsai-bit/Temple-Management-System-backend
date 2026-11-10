import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ItemUnit, PaymentMode, StockMovementType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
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
  ValidateNested,
} from 'class-validator';
import { DATE_REGEX } from '../../../common/utils/dates';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';
import { DateRangeQueryDto } from '../../../common/utils/query';
import { LowerCase, QueryBoolean } from '../../../common/utils/transforms';

const MAX_QTY = 99_999_999_999;
const MAX_MONEY = 999_999_999_999;

export class CreateCategoryDto {
  @ApiProperty({ example: 'Pooja Samagri' })
  @IsString()
  @Length(2, 80)
  name!: string;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional({ example: 'Pooja Samagri' })
  @IsOptional()
  @IsString()
  @Length(2, 80)
  name?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListCategoriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ example: 'Kesar' })
  @IsString()
  @Length(1, 100)
  name!: string;

  @ApiPropertyOptional({ example: 'KSR-01' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sku?: string;

  @ApiProperty({ enum: ItemUnit, example: ItemUnit.GRAM })
  @IsEnum(ItemUnit)
  unit!: ItemUnit;

  @ApiPropertyOptional({ example: 50, description: 'Low-stock threshold' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(MAX_QTY)
  reorderLevel?: number;

  @ApiPropertyOptional({ example: 200, description: 'Recorded as an IN_ADJUSTMENT movement "Opening stock"' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(MAX_QTY)
  openingStock?: number;
}

export class UpdateItemDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'Kesar (Kashmiri)' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @ApiPropertyOptional({ example: 'KSR-01' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sku?: string;

  @ApiPropertyOptional({ enum: ItemUnit })
  @IsOptional()
  @IsEnum(ItemUnit)
  unit?: ItemUnit;

  @ApiPropertyOptional({ example: 50, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(MAX_QTY)
  reorderLevel?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListItemsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: true, description: 'Only items at or below their reorder level' })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  lowStock?: boolean;

  @ApiPropertyOptional({ example: 'kesar' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateMovementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({
    enum: StockMovementType,
    example: StockMovementType.OUT_USAGE,
    description: 'OUT_USAGE / OUT_BHOJANSHALA / OUT_DAMAGED need stock.out; *_ADJUSTMENT need stock.adjust and a note',
  })
  @IsEnum(StockMovementType)
  type!: StockMovementType;

  @ApiProperty({ example: 10, description: 'Always positive; the type gives the direction' })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(MAX_QTY)
  quantity!: number;

  @ApiPropertyOptional({ example: 'Daily pooja' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListMovementsQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: StockMovementType })
  @IsOptional()
  @IsEnum(StockMovementType)
  type?: StockMovementType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;
}

export class CreateVendorDto {
  @ApiProperty({ example: 'Indore Pooja Bhandar' })
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiPropertyOptional({ example: 'Suresh Jain' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  contactPerson?: string;

  @ApiPropertyOptional({ example: '+919826000000' })
  @IsOptional()
  @IsPhone()
  phone?: string;

  @ApiPropertyOptional({ example: 'orders@poojabhandar.in' })
  @IsOptional()
  @LowerCase()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '23ABCDE1234F1Z5' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  gstNumber?: string;

  @ApiPropertyOptional({ example: 'Sarafa Bazar, Indore' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;
}

export class UpdateVendorDto extends PartialType(CreateVendorDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListVendorsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'pooja' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class PurchaseLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;

  @ApiProperty({ example: 2.5 })
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(MAX_QTY)
  quantity!: number;

  @ApiProperty({ example: 640, description: 'Rupees per unit' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY)
  unitPrice!: number;
}

export class CreatePurchaseDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  vendorId?: string;

  @ApiProperty({ example: '2026-11-08' })
  @Matches(DATE_REGEX, { message: 'purchaseDate must be YYYY-MM-DD' })
  purchaseDate!: string;

  @ApiPropertyOptional({ example: 'INV-2291' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  billNumber?: string;

  @ApiProperty({ enum: PaymentMode, example: PaymentMode.UPI })
  @IsEnum(PaymentMode)
  paymentMode!: PaymentMode;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded PURCHASE_BILL file' })
  @IsOptional()
  @IsUUID()
  billFileId?: string;

  @ApiPropertyOptional({ example: 'Monthly samagri' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiProperty({ type: [PurchaseLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineDto)
  items!: PurchaseLineDto[];
}

export class ListPurchasesQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  vendorId?: string;
}
