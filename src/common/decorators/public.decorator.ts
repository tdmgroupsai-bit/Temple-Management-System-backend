import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const OPTIONAL_AUTH_KEY = 'optionalAuth';

/** Route needs no access token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Public route that also reads the caller when a Bearer token is sent (pledges, event
 * registrations). A token that is sent must be valid.
 */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);
