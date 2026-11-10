import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { OrganizationStatus, SubscriptionPlan } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class FirstSuperAdminDto {
  @ApiProperty({ example: 'superadmin@demojaintrust.org' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'SuperAdmin@123', minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty({ example: 'Mahendra' })
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @ApiPropertyOptional({ example: 'Jain' })
  @IsOptional()
  @IsString()
  lastName?: string;

  @ApiPropertyOptional({ example: '+919800000000' })
  @IsOptional()
  @IsPhone()
  phone?: string;
}

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Shri Jain Shwetambar Trust' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'office@jaintrust.org' })
  @IsEmail()
  contactEmail!: string;

  @ApiPropertyOptional({ example: '+919800000000' })
  @IsOptional()
  @IsString()
  contactPhone?: string;

  @ApiPropertyOptional({ enum: SubscriptionPlan, default: SubscriptionPlan.TRIAL })
  @IsOptional()
  @IsEnum(SubscriptionPlan)
  plan?: SubscriptionPlan;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxTemples?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxStaff?: number;

  @ApiProperty({ type: FirstSuperAdminDto })
  @ValidateNested()
  @Type(() => FirstSuperAdminDto)
  superAdmin!: FirstSuperAdminDto;
}

class OrganizationEditableFields {
  @ApiProperty({ example: 'Shri Jain Shwetambar Trust' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'office@jaintrust.org' })
  @IsEmail()
  contactEmail!: string;

  @ApiProperty({ example: '+919800000000' })
  @IsString()
  contactPhone!: string;

  @ApiProperty({ enum: SubscriptionPlan })
  @IsEnum(SubscriptionPlan)
  plan!: SubscriptionPlan;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  maxTemples!: number;

  @ApiProperty({ example: 200 })
  @IsInt()
  @Min(1)
  maxStaff!: number;
}

export class UpdateOrganizationDto extends PartialType(OrganizationEditableFields) {}

export class SuspendOrganizationDto {
  @ApiProperty({ example: 'Subscription unpaid for 30 days' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason!: string;
}

export class ReactivateOrganizationDto {
  @ApiPropertyOptional({ example: 'Payment received' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class ListOrganizationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrganizationStatus })
  @IsOptional()
  @IsEnum(OrganizationStatus)
  status?: OrganizationStatus;

  @ApiPropertyOptional({ enum: SubscriptionPlan })
  @IsOptional()
  @IsEnum(SubscriptionPlan)
  plan?: SubscriptionPlan;

  @ApiPropertyOptional({ example: 'jain' })
  @IsOptional()
  @IsString()
  search?: string;
}
