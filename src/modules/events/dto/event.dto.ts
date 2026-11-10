import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { EventRegistrationStatus, EventType } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { QueryBoolean } from '../../../common/utils/transforms';

export class CreateEventDto {
  @ApiProperty({ example: 'Paryushan Mahaparva' })
  @IsString()
  @Length(3, 150)
  title!: string;

  @ApiPropertyOptional({ example: 'Eight days of pratikraman, pravachan and tapasya.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: EventType, default: EventType.FESTIVAL })
  @IsOptional()
  @IsEnum(EventType)
  type?: EventType;

  @ApiProperty({ example: '2027-08-28T00:30:00.000Z' })
  @IsDateString()
  startsAt!: string;

  @ApiPropertyOptional({ example: '2027-09-04T14:30:00.000Z' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional({ example: 'Main mandap' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  venue?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded EVENT_IMAGE file' })
  @IsOptional()
  @IsUUID()
  coverImageFileId?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  registrationEnabled?: boolean;

  @ApiPropertyOptional({ example: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxRegistrations?: number;
}

export class UpdateEventDto extends PartialType(CreateEventDto) {}

export class ListEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EventType })
  @IsOptional()
  @IsEnum(EventType)
  type?: EventType;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional({ enum: ['upcoming', 'past'] })
  @IsOptional()
  @IsIn(['upcoming', 'past'])
  when?: 'upcoming' | 'past';
}

export class ListRegistrationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EventRegistrationStatus })
  @IsOptional()
  @IsEnum(EventRegistrationStatus)
  status?: EventRegistrationStatus;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  asVolunteer?: boolean;
}

export class UpdateRegistrationDto {
  @ApiProperty({ enum: EventRegistrationStatus, example: EventRegistrationStatus.ATTENDED })
  @IsEnum(EventRegistrationStatus)
  status!: EventRegistrationStatus;
}
