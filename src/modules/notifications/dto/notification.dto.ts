import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { NotificationChannel, NotificationStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/utils/pagination';

export class MyNotificationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Only unread notifications', example: true })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unread?: boolean;
}

export class NotificationResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: NotificationChannel, example: NotificationChannel.IN_APP }) channel!: NotificationChannel;
  @ApiProperty({ example: 'campaign.approved' }) templateKey!: string;
  @ApiProperty({ example: 'Campaign approved' }) title!: string | null;
  @ApiProperty({ example: 'Your campaign "Rahul\'s birthday for Jeev Daya" was approved.' }) body!: string | null;
  @ApiPropertyOptional({ type: Object }) payload!: unknown;
  @ApiProperty({ enum: NotificationStatus }) status!: NotificationStatus;
  @ApiPropertyOptional({ nullable: true }) readAt!: Date | null;
  @ApiProperty() createdAt!: Date;
}
