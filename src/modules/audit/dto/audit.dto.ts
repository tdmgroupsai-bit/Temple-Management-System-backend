import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/utils/query';

export class TempleAuditLogsQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional({ example: 'Designation' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @ApiPropertyOptional({ example: 'designation.permissions_updated' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  action?: string;
}

export class AuditLogsQueryDto extends TempleAuditLogsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  templeId?: string;
}
