import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { PermissionRequirement, REQUIRE_PERMISSIONS_KEY } from '../decorators/require-permission.decorator';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-codes';
import { TempleAccessService } from '../permissions/temple-access.service';

/**
 * For routes under `/temples/:templeId/...` that declare @RequirePermission / @RequireAnyPermission:
 * the temple must belong to the caller's organisation (404 otherwise, so other tenants' IDs are never
 * confirmed), then the caller's effective permissions there must satisfy the requirement
 * (403 PERMISSION_DENIED listing the missing keys). The temple and permissions are put on the request.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly templeAccess: TempleAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride<PermissionRequirement>(REQUIRE_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requirement) return true;

    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedUser = request.user;
    const templeId: string | undefined = request.params?.templeId;
    if (!templeId) throw new Error('@RequirePermission used on a route without :templeId');

    const templeContext = await this.templeAccess.resolve(user, templeId);

    // PLATFORM_OWNER only gets read access for support (§5.1).
    if (user.role === UserRole.PLATFORM_OWNER && request.method !== 'GET') {
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, 'Platform owners have read-only access here');
    }

    const missing = requirement.keys.filter((key) => !templeContext.permissions.has(key));
    const allowed = requirement.mode === 'all' ? missing.length === 0 : missing.length < requirement.keys.length;
    if (!allowed) {
      const wording = requirement.mode === 'all' ? 'Missing permission' : 'Requires one of';
      throw AppException.forbidden(ErrorCode.PERMISSION_DENIED, `${wording}: ${missing.join(', ')}`);
    }
    request.templeContext = templeContext;
    return true;
  }
}
