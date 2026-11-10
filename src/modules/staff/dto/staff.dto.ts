import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SalaryType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { DATE_REGEX, TIME_REGEX } from '../../../common/utils/dates';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

class StaffMembershipFields {
  @ApiPropertyOptional({ example: 'EMP-014' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  employeeCode?: string;

  @ApiPropertyOptional({ example: '2026-04-01' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'joinedOn must be YYYY-MM-DD' })
  joinedOn?: string;

  @ApiPropertyOptional({ enum: SalaryType, example: SalaryType.MONTHLY })
  @IsOptional()
  @IsEnum(SalaryType)
  salaryType?: SalaryType;

  @ApiPropertyOptional({ example: 12000, description: 'Rupees, up to 2 decimals' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999_999)
  salaryAmount?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  defaultShiftId?: string;

  @ApiPropertyOptional({ example: 'Sunita Jain, +919800000099' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  emergencyContact?: string;

  @ApiPropertyOptional({ example: 'AADHAAR', description: 'Label only; never the ID number' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  idProofType?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded ID_PROOF file' })
  @IsOptional()
  @IsUUID()
  idProofFileId?: string;
}

export class CreateStaffDto extends StaffMembershipFields {
  @ApiProperty({ example: 'Mahesh' })
  @IsString()
  @Length(1, 60)
  firstName!: string;

  @ApiPropertyOptional({ example: 'Sharma' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ example: 'munim@demojaintrust.org', description: 'Email and/or phone is required' })
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+919900000003' })
  @IsOptional()
  @IsPhone()
  phone?: string;

  @ApiPropertyOptional({ example: 'Staff@1234', description: 'Required when email is given without phone' })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;

  @ApiProperty({ format: 'uuid', description: 'Must be active and enabled for this temple' })
  @IsUUID()
  designationId!: string;
}

export class UpdateStaffDto extends StaffMembershipFields {
  @ApiPropertyOptional({ example: 'Mahesh' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Sharma' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Changing it applies new permissions immediately' })
  @IsOptional()
  @IsUUID()
  designationId?: string;
}

export class ListStaffQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  designationId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Name, email, phone or employee code', example: 'mahesh' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class CreateShiftDto {
  @ApiProperty({ example: 'Morning' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name!: string;

  @ApiProperty({ example: '05:30' })
  @Matches(TIME_REGEX, { message: 'startTime must be HH:mm' })
  startTime!: string;

  @ApiProperty({ example: '12:30' })
  @Matches(TIME_REGEX, { message: 'endTime must be HH:mm' })
  endTime!: string;
}

export class UpdateShiftDto {
  @ApiPropertyOptional({ example: 'Morning' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name?: string;

  @ApiPropertyOptional({ example: '05:30' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'startTime must be HH:mm' })
  startTime?: string;

  @ApiPropertyOptional({ example: '12:30' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'endTime must be HH:mm' })
  endTime?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
