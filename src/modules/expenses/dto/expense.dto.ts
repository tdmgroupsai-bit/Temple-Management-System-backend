import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ExpenseStatus, PaymentMode } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DATE_REGEX } from '../../../common/utils/dates';
import { PaginationQueryDto } from '../../../common/utils/pagination';
import { DateRangeQueryDto } from '../../../common/utils/query';
import { QueryBoolean } from '../../../common/utils/transforms';

export class CreateExpenseCategoryDto {
  @ApiProperty({ example: 'Electricity' })
  @IsString()
  @Length(2, 80)
  name!: string;
}

export class UpdateExpenseCategoryDto extends PartialType(CreateExpenseCategoryDto) {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListExpenseCategoriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateExpenseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ example: 4820.5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999_999_999_999)
  amount!: number;

  @ApiProperty({ example: '2026-11-05' })
  @Matches(DATE_REGEX, { message: 'expenseDate must be YYYY-MM-DD' })
  expenseDate!: string;

  @ApiPropertyOptional({ example: 'MPEB' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  paidTo?: string;

  @ApiPropertyOptional({ enum: PaymentMode, default: PaymentMode.CASH })
  @IsOptional()
  @IsEnum(PaymentMode)
  paymentMode?: PaymentMode;

  @ApiPropertyOptional({ example: 'October electricity bill' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'An uploaded EXPENSE_BILL file' })
  @IsOptional()
  @IsUUID()
  billFileId?: string;
}

export class UpdateExpenseDto extends PartialType(CreateExpenseDto) {}

export class ListExpensesQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: ExpenseStatus })
  @IsOptional()
  @IsEnum(ExpenseStatus)
  status?: ExpenseStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class ReviewExpenseDto {
  @ApiPropertyOptional({ example: 'Bill amount does not match', description: 'Required to reject' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;

  @ApiPropertyOptional({
    example: 2500,
    description: 'The amount the reviewer was shown. If the expense was changed since, the review is refused with 409.',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedAmount?: number;
}
