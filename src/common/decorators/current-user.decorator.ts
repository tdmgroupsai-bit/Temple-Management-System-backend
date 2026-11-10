import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Temple, UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
  /** null only for PLATFORM_OWNER. */
  organizationId: string | null;
}

/** Set by PermissionsGuard on temple routes: the temple and the caller's effective permissions there. */
export interface TempleContext {
  temple: Temple;
  permissions: Set<string>;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext): AuthenticatedUser | unknown => {
    const user: AuthenticatedUser = ctx.switchToHttp().getRequest().user;
    return data ? user?.[data] : user;
  },
);

/** The temple resolved by PermissionsGuard for `/temples/:templeId/...` routes. */
export const CurrentTemple = createParamDecorator((_data: unknown, ctx: ExecutionContext): TempleContext => {
  return ctx.switchToHttp().getRequest().templeContext;
});
