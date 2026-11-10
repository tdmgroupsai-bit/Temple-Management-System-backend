import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FilePurpose } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

export class UploadFileDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'JPEG, PNG, WebP or PDF, max 5 MB' })
  file?: unknown;

  @ApiProperty({ enum: FilePurpose, example: FilePurpose.CAMPAIGN_IMAGE })
  @IsEnum(FilePurpose)
  purpose!: FilePurpose;

  @ApiPropertyOptional({ format: 'uuid', description: 'Temple the file belongs to' })
  @IsOptional()
  @IsUUID()
  templeId?: string;
}

export class FileResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: FilePurpose }) purpose!: FilePurpose;
  @ApiProperty({ example: '/uploads/org/7f3c…/campaign_image/2026/11/5b2e….jpg' }) url!: string;
  @ApiProperty({ example: 'image/jpeg' }) mimeType!: string;
  @ApiProperty({ example: 182044 }) sizeBytes!: number;
  @ApiProperty({ example: true }) isPublic!: boolean;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) templeId!: string | null;
  @ApiProperty() createdAt!: Date;
}
