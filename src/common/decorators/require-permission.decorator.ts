import { SetMetadata } from '@nestjs/common';
import { PermissionKey } from '../permissions/permission-catalog';

export const REQUIRE_PERMISSIONS_KEY = 'requirePermissions';

export interface PermissionRequirement {
  mode: 'all' | 'any';
  keys: PermissionKey[];
}

/** Every listed permission is required on the temple in the route (`:templeId`). */
export const RequirePermission = (...keys: PermissionKey[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, { mode: 'all', keys } satisfies PermissionRequirement);

/** At least one of the listed permissions is required on the temple in the route. */
export const RequireAnyPermission = (...keys: PermissionKey[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, { mode: 'any', keys } satisfies PermissionRequirement);
