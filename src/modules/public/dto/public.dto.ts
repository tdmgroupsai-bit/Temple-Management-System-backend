import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CampaignType, JainSect } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { IsPhone } from '../../../common/utils/phone';

export class PublicTemplesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'Indore' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ enum: JainSect })
  @IsOptional()
  @IsEnum(JainSect)
  sect?: JainSect;

  @ApiPropertyOptional({ example: 'parshwanath' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class PublicCampaignsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['LIVE', 'SCHEDULED', 'CLOSED'], description: 'Default: all three' })
  @IsOptional()
  @IsIn(['LIVE', 'SCHEDULED', 'CLOSED'])
  status?: 'LIVE' | 'SCHEDULED' | 'CLOSED';

  @ApiPropertyOptional({ enum: CampaignType })
  @IsOptional()
  @IsEnum(CampaignType)
  type?: CampaignType;
}

export class PublicEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['upcoming', 'past'], default: 'upcoming' })
  @IsOptional()
  @IsIn(['upcoming', 'past'])
  when?: 'upcoming' | 'past';
}

export class EventRegistrationDto {
  @ApiProperty({ example: 'Sunita Shah' })
  @IsString()
  @Length(2, 80)
  name!: string;

  @ApiProperty({ example: '+919812345678' })
  @IsPhone()
  phone!: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(20)
  attendees!: number;

  @ApiPropertyOptional({ example: false, description: 'Logged-in callers need a volunteer profile' })
  @IsOptional()
  @IsBoolean()
  asVolunteer?: boolean;
}
