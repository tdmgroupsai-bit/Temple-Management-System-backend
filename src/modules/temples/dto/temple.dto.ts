import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { JainSect } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { TIME_REGEX } from '../../../common/utils/dates';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';

const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class DarshanTimingDto {
  @ApiProperty({ example: 'Morning darshan' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label!: string;

  @ApiProperty({ example: '05:30' })
  @Matches(TIME_REGEX, { message: 'from must be HH:mm' })
  from!: string;

  @ApiProperty({ example: '12:00' })
  @Matches(TIME_REGEX, { message: 'to must be HH:mm' })
  to!: string;
}

export class CreateTempleDto {
  @ApiProperty({ example: 'Shri Parshwanath Jain Mandir' })
  @IsString()
  @Length(2, 150)
  name!: string;

  @ApiPropertyOptional({
    example: 'parshwanath-indore',
    description: 'Super Admin only; generated from the name if omitted',
  })
  @IsOptional()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug may contain lower-case letters, digits and hyphens' })
  @MaxLength(80)
  slug?: string;

  @ApiPropertyOptional({ enum: JainSect, example: JainSect.SHWETAMBAR })
  @IsOptional()
  @IsEnum(JainSect)
  sect?: JainSect;

  @ApiPropertyOptional({ example: 'Bhagwan Parshwanath' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  mulnayakBhagwan?: string;

  @ApiPropertyOptional({ example: 'A 150-year-old Shwetambar temple in the heart of Indore.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ example: 'Shri Parshwanath Jain Shwetambar Trust' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  trustName?: string;

  @ApiPropertyOptional({ example: 'Itwaria Bazar' })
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

  @ApiPropertyOptional({ example: 22.7196 })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: 75.8577 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ example: 'https://maps.google.com/?q=22.7196,75.8577' })
  @IsOptional()
  @IsUrl()
  mapUrl?: string;

  @ApiPropertyOptional({ example: '+917312345678' })
  @IsOptional()
  @IsPhone()
  phone?: string;

  @ApiPropertyOptional({ example: 'parshwanath@demojaintrust.org' })
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ type: [DarshanTimingDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => DarshanTimingDto)
  darshanTimings?: DarshanTimingDto[];

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded TEMPLE_IMAGE file' })
  @IsOptional()
  @IsUUID()
  coverImageFileId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  allowPersonalCampaigns?: boolean;
}

export class UpdateTempleDto extends PartialType(CreateTempleDto) {}

export class ListTemplesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'Indore' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ enum: JainSect })
  @IsOptional()
  @IsEnum(JainSect)
  sect?: JainSect;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'parshwanath' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class AddTempleImageDto {
  @ApiProperty({ format: 'uuid', description: 'An uploaded TEMPLE_IMAGE file' })
  @IsUUID()
  fileId!: string;

  @ApiPropertyOptional({ example: 'Main shikhar at sunrise' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  caption?: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/** Either `userId` (attach an existing TEMPLE_ADMIN) or the fields of a new TEMPLE_ADMIN account. */
export class AddTempleAdminDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'An existing TEMPLE_ADMIN of the organisation' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ example: 'admin.parshwanath@demojaintrust.org' })
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'Ashok' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Mehta' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ example: '+919800000020' })
  @IsOptional()
  @IsPhone()
  phone?: string;

  @ApiPropertyOptional({ example: 'TempleAdmin@123', minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;
}

export class SetTempleDesignationsDto {
  @ApiProperty({ type: [String], format: 'uuid', example: ['5f0c…', '8a12…'] })
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  designationIds!: string[];
}
