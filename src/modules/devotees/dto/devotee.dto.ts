import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { DATE_REGEX } from '../../../common/utils/dates';

export class UpdateMyProfileDto {
  @ApiPropertyOptional({ example: 'Rahul' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  firstName?: string;

  @ApiPropertyOptional({ example: 'Jain' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded AVATAR file' })
  @IsOptional()
  @IsUUID()
  avatarFileId?: string;

  @ApiPropertyOptional({ example: 'Indore' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: '14, Sneh Nagar' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  addressLine?: string;

  @ApiPropertyOptional({ example: '1992-08-14' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'dateOfBirth must be YYYY-MM-DD' })
  dateOfBirth?: string;

  @ApiPropertyOptional({ example: '2018-02-05' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'anniversaryDate must be YYYY-MM-DD' })
  anniversaryDate?: string;

  @ApiPropertyOptional({ enum: ['en', 'hi'], example: 'hi' })
  @IsOptional()
  @IsIn(['en', 'hi'])
  preferredLanguage?: 'en' | 'hi';

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  emailOptIn?: boolean;
}
