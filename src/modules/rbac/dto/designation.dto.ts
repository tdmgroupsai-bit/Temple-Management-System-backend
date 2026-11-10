import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';

const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export class CreateDesignationDto {
  @ApiProperty({ example: 'Sevak' })
  @IsString()
  @IsNotEmpty()
  @Length(2, 60)
  name!: string;

  @ApiPropertyOptional({ example: 'Helps with daily seva' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ example: ['attendance.mark_own', 'leave.request'], type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionKeys?: string[];
}

export class UpdateDesignationDto {
  @ApiPropertyOptional({ example: 'Sevak' })
  @IsOptional()
  @IsString()
  @Length(2, 60)
  name?: string;

  @ApiPropertyOptional({ example: 'Helps with daily seva' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class SetDesignationPermissionsDto {
  @ApiProperty({ example: ['attendance.mark_own', 'leave.request', 'inventory.view'], type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionKeys!: string[];
}

export class DeactivateDesignationQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Move active staff holding it to this designation' })
  @IsOptional()
  @IsUUID()
  reassignTo?: string;
}

export class ListDesignationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'pujari' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class DesignationResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Pujari' }) name!: string;
  @ApiProperty({ example: 'pujari' }) slug!: string;
  @ApiPropertyOptional({ example: 'Priest', nullable: true }) description!: string | null;
  @ApiProperty({ example: true }) isSystem!: boolean;
  @ApiProperty({ example: true }) isActive!: boolean;
  @ApiProperty({ example: 4 }) sortOrder!: number;
  @ApiProperty({ example: ['attendance.mark_own', 'inventory.view', 'leave.request', 'stock.out'], type: [String] })
  permissionKeys!: string[];
  @ApiProperty({ example: 1, description: 'Active staff holding it' }) memberCount!: number;
  @ApiProperty({ example: 2, description: 'Temples that enabled it' }) templeCount!: number;
}
