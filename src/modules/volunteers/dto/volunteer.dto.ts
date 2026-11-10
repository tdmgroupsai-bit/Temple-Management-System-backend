import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FollowSource, VolunteerStatus } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsEnum, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';

export class AddVolunteerDto {
  @ApiProperty({ example: '+919999900002' })
  @IsPhone()
  phone!: string;

  @ApiProperty({ example: 'Neha' })
  @IsString()
  @Length(1, 60)
  firstName!: string;

  @ApiPropertyOptional({ example: 'Jain' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  lastName?: string;

  @ApiPropertyOptional({ example: ['Crowd management', 'Cooking'], type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  skills?: string[];

  @ApiPropertyOptional({ example: 'Weekends' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  availability?: string;
}

export class UpdateVolunteerStatusDto {
  @ApiProperty({ enum: [VolunteerStatus.ACTIVE, VolunteerStatus.INACTIVE, VolunteerStatus.REJECTED] })
  @IsIn([VolunteerStatus.ACTIVE, VolunteerStatus.INACTIVE, VolunteerStatus.REJECTED])
  status!: VolunteerStatus;
}

export class ListVolunteersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: VolunteerStatus })
  @IsOptional()
  @IsEnum(VolunteerStatus)
  status?: VolunteerStatus;

  @ApiPropertyOptional({ example: 'Cooking' })
  @IsOptional()
  @IsString()
  skill?: string;

  @ApiPropertyOptional({ description: 'Name or phone', example: 'neha' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class ReviewApplicationDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsIn(['APPROVED', 'REJECTED'])
  status!: 'APPROVED' | 'REJECTED';
}

export class ListDevoteesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Name or phone', example: 'rahul' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ enum: FollowSource })
  @IsOptional()
  @IsEnum(FollowSource)
  source?: FollowSource;
}

export class MyVolunteerProfileDto {
  @ApiProperty({ example: ['Photography', 'Crowd management'], type: [String] })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  skills!: string[];

  @ApiPropertyOptional({ example: 'Evenings and weekends' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  availability?: string;
}

export class CampaignApplicationDto {
  @ApiPropertyOptional({ example: 'Can help with registrations desk' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  roleNote?: string;
}
