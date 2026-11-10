import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
  /** null only for PLATFORM_OWNER. */
  organizationId: string | null;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext): AuthenticatedUser | unknown => {
    const user: AuthenticatedUser = ctx.switchToHttp().getRequest().user;
    return data ? user?.[data] : user;
  },
);
