import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class UpdateOrgProfileDto {
  @ApiPropertyOptional({ example: 'Shri Jain Shwetambar Trust' })
  @IsOptional()
  @IsString()
  @Length(2, 150)
  name?: string;

  @ApiPropertyOptional({ example: 'Shri Jain Shwetambar Murtipujak Trust' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  legalName?: string;

  @ApiPropertyOptional({ example: 'E/1234/Indore' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  registrationNumber?: string;

  @ApiPropertyOptional({ example: 'AAATS1234K' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  panNumber?: string;

  @ApiPropertyOptional({ example: 'AAATS1234KF20214' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  eightyGNumber?: string;

  @ApiPropertyOptional({ example: 'AAATS1234KE20214' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  twelveANumber?: string;

  @ApiPropertyOptional({ example: 'office@demojaintrust.org' })
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  contactEmail?: string;

  @ApiPropertyOptional({ example: '+917312345678' })
  @IsOptional()
  @IsPhone()
  contactPhone?: string;

  @ApiPropertyOptional({ example: '12, Jawahar Marg' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  addressLine?: string;

  @ApiPropertyOptional({ example: 'Indore' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: 'Madhya Pradesh' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @ApiPropertyOptional({ example: '452002' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  pincode?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded ORG_LOGO file' })
  @IsOptional()
  @IsUUID()
  logoFileId?: string;
}

export class ListOrgUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Search name, email or phone', example: 'jain' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class CreateSuperAdminDto {
  @ApiProperty({ example: 'trustee2@demojaintrust.org' })
  @Transform(lower)
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Trustee@2026', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiProperty({ example: 'Sanjay' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  firstName!: string;

  @ApiPropertyOptional({ example: 'Shah' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ example: '+919800000010' })
  @IsOptional()
  @IsPhone()
  phone?: string;
}

export class ResetPasswordResponseDto {
  @ApiProperty({ example: 'Kx7p-Qm4t-Za9w', description: 'Shown once; hand it to the user' })
  temporaryPassword!: string;
}
