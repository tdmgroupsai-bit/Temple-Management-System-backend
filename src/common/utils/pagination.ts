import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const MAX_PAGE_SIZE = 100;

/** `?page=1&pageSize=25` (max 100) on every list endpoint (§3.10). */
export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: MAX_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number = 25;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function pageArgs(query: PaginationQueryDto): { skip: number; take: number; page: number; pageSize: number } {
  const page = query.page ?? 1;
  const pageSize = Math.min(query.pageSize ?? 25, MAX_PAGE_SIZE);
  return { skip: (page - 1) * pageSize, take: pageSize, page, pageSize };
}

/** Runs a count + page query pair and returns the standard shape. */
export async function paginate<T, R = T>(
  query: PaginationQueryDto,
  fetch: (args: { skip: number; take: number }) => Promise<T[]>,
  count: () => Promise<number>,
  map?: (item: T) => R,
): Promise<Paginated<R>> {
  const { skip, take, page, pageSize } = pageArgs(query);
  const [rows, total] = await Promise.all([fetch({ skip, take }), count()]);
  return { items: map ? rows.map(map) : (rows as unknown as R[]), total, page, pageSize };
}

/** Paginates an in-memory array (used where rows are computed, not queried). */
export function paginateArray<T>(query: PaginationQueryDto, all: T[]): Paginated<T> {
  const { skip, take, page, pageSize } = pageArgs(query);
  return { items: all.slice(skip, skip + take), total: all.length, page, pageSize };
}
