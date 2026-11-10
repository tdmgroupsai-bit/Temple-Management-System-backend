import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@prisma/client';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

/** Everyone except the hidden PLATFORM_OWNER: the `/me/*` devotee features (§5.1, §10.14). */
export const ORG_ROLES: UserRole[] = [UserRole.SUPER_ADMIN, UserRole.TEMPLE_ADMIN, UserRole.STAFF, UserRole.DEVOTEE];
